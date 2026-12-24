'use strict';
/* V6.4: the day total's arithmetic (day-money.js). The screen around it is tested with the walk (walk.test.cjs). It fails its purpose if
 * it adds up something nobody confirmed, or shows an amount in another currency from a rate that is wrong or old. */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const CODE = H.read('transit_data/day-money.js').replace(/\r\n/g, '\n'), D = H.json('walks.json').money;
const plain = v => JSON.parse(JSON.stringify(v));
const P = (() => { const c = {}; vm.createContext(c); const a = CODE.indexOf('/* ==DAY-PURE-START== */'), b = CODE.indexOf('/* ==DAY-PURE-END== */'); assert.ok(a > 0 && b > a);
  vm.runInContext(CODE.slice(a, b) + '\nthis.f = { dmTotal, dmFood, dmSaved, dmRead, dmRate };', c); return c.f; })();

test('day total: tickets, rides and food; kuruş do not drift; an unknown price is named and not added', () => {
  const t = plain(P.dmTotal({ tickets: [{ name: 'A', tl: 2250 }, { name: 'B', tl: null }], ride: 46.2, rides: 3, food: 100 }));
  assert.deepStrictEqual(t, { tickets: 2250, rides: 138.6, food: 100, eur: 0, tl: 2488.6, without: ['B'] });
  assert.strictEqual(P.dmTotal({ tickets: [], ride: 46.2, rides: 0, food: null }).tl, 0);
});

test('day total: what they type for food is read as whole lira, however they write it', () => {
  for (const [v, n] of [['250', 250], ['1.250', 1250], ['1,250', 1250], ['250,50', 250], ['250.5', 250], ['٢٥٠', 250], [' 80 ₺', 80], ['0', 0], ['', null], ['abc', null], ['-5', 5], ['9999999', null], ['1e5', 15]]) assert.strictEqual(P.dmFood(v), n, JSON.stringify(v));
});

test('day total: only a usable rate is read, and only for 30 days', () => {
  const ok = { date: '2027-02-01', base: 'TRY', quote: 'EUR', rate: 0.018 }, list = ['EUR', 'USD'];
  assert.deepStrictEqual(plain(P.dmRead([ok], list)), { EUR: [0.018, '2027-02-01'] });
  for (const bad of [null, {}, [], 'x', [null], [{ ...ok, base: 'EUR' }], [{ ...ok, quote: 'XXX' }], [{ ...ok, quote: '__proto__' }], [{ ...ok, rate: 0 }], [{ ...ok, rate: -1 }], [{ ...ok, rate: '0.018' }], [{ ...ok, date: 'today' }]]) assert.strictEqual(P.dmRead(bad, list), null, JSON.stringify(bad));
  const s = { r: { EUR: [0.018, '2027-02-01'] } };
  assert.deepStrictEqual(['2027-02-01', '2027-03-03', '2027-03-04', '2027-01-20'].map(d => !!P.dmRate(s, 'EUR', d)), [true, true, false, false]);
  for (const bad of [null, 7, {}, { r: {} }, { r: { EUR: null } }, { r: { EUR: ['x', '2027-02-01'] } }]) assert.strictEqual(P.dmRate(bad, 'EUR', '2027-02-01'), null);
  assert.strictEqual(P.dmRate(s, 'toString', '2027-02-01'), null);
});

test('day total: broken saved values fall back to two rides, no food, no currency', () => {
  for (const raw of [null, '', '{', '7', 'null', '[]', '{"rides":-1,"food":-2,"cur":"XXX"}', '{"rides":2.5,"food":"9","cur":7}', '{"rides":99}']) assert.deepStrictEqual(plain(P.dmSaved(raw, ['EUR'])), { rides: 2, food: null, cur: '' }, String(raw));
  assert.deepStrictEqual(plain(P.dmSaved('{"rides":0,"food":0,"cur":"EUR"}', ['EUR'])), { rides: 0, food: 0, cur: 'EUR' });
});

test('day total: the card price has an official page and runs out; the currencies are real, and two are left out on purpose', () => {
  assert.match(D.card.src, /^https:\/\/www\.istanbulkart\.istanbul\//); assert.strictEqual((new Date(D.card.by) - new Date(D.card.on)) / 864e5, 90);
  assert.ok(Number.isInteger(D.card.tl) && D.card.tl > 0);
  assert.strictEqual(new Set(D.currencies).size, 40);
  const names = new Intl.DisplayNames('en', { type: 'currency' }); for (const c of D.currencies) assert.notStrictEqual(names.of(c), c, c);
  for (const c of ['TRY', 'IRR', 'DZD']) assert.ok(!D.currencies.includes(c), c);
});

test('day total: it does not know about walks, so another screen can show it', () => {
  assert.doesNotMatch(CODE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, ''), /tourWalk|twPaint|walkPanel|wk-/);
});

/* V6.5: some museums ask euros. The euro part has no lira price, so it is never turned into one */
test('day total: a ticket priced in euros is kept apart, and joins another currency only with a fresh euro rate', () => {
  const t = plain(P.dmTotal({ tickets: [{ name: 'A', tl: 2000 }, { name: 'B', tl: null, eur: 30 }, { name: 'C', tl: null, eur: 6 }, { name: 'D', tl: null }], ride: 46.2, rides: 0, food: null }));
  assert.deepStrictEqual([t.tickets, t.eur, t.tl, t.without], [2000, 36, 2000, ['D']]);
  const src = /const euro = [\s\S]*?: null;/.exec(CODE)[0], all = (rates, day) => new Function('sum', 'm', 'x', 'dmRate', src + ' return all;')({ tl: 2000, eur: 36 }, { rates }, { day }, P.dmRate);
  assert.ok(Math.abs(all({ r: { EUR: [0.02, '2027-02-01'], USD: [0.024, '2027-02-01'] } }, '2027-02-02') - 3800) < 1e-6);
  assert.strictEqual(all({ r: { USD: [0.024, '2027-02-01'] } }, '2027-02-02'), null); assert.strictEqual(all({ r: { EUR: [0.02, '2027-02-01'] } }, '2027-06-02'), null, 'an old euro rate was used');
});
