'use strict';
/* V6.8: the boats of Tourist mode (boats.json, copied from Şehir Hatları by boat-times.cjs, and the rules in boat-trips.js). It fails a visitor
 * if it sends them to a boat that does not run, or leaves them on an island for the night. The screens: tourist.test.cjs. */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const B = H.json('boats.json'), W = H.json('walks.json'), D = H.json('tourist.json'), LANGS = ['en', 'tr', 'ar', 'fr'], plain = v => JSON.parse(JSON.stringify(v));
const { readTables, readPrice, readFare } = (() => { const m = { exports: {} }; new Function('module', 'require', '__dirname', H.read('transit_data/boat-times.cjs'))(m, require, __dirname); return m.exports; })();      // read like the app's own files, so the break checks can change it
const R = (() => { const s = H.read('transit_data/boat-trips.js'), c = { Date }; vm.createContext(c); vm.runInContext(s.slice(s.indexOf('/* ==BOAT-PURE-START== */'), s.indexOf('/* ==BOAT-PURE-END== */')) + '\nthis.f = { btMin, btHM, btKind, btBoats, btPlan };', c); return c.f; })();
const FAITH = W.holidays.days.filter(x => /^(ramazan|kurban)/.test(x.k)), hm = l => plain(l).map(x => R.btHM(x.d) + '-' + R.btHM(x.a));
const SH = /^https:\/\/sehirhatlari\.istanbul\/tr\//;

test('boats data: every time and price names the page of the operator, the day it was read, and runs out 90 days later', () => {
  for (const f of [...B.lines, ...B.tours, ...B.tours.map(t => t.price), B.fare, B.ferry, B.ferry.fare]) { assert.match(f.src, SH); assert.ok(f.on >= '2027-01-02' && f.on <= new Date(Date.now() + 108e5).toISOString().slice(0, 10), f.src); assert.strictEqual((Date.parse(f.by) - Date.parse(f.on)) / 864e5, 90, f.src); }
  assert.match(B.cancelled, SH); assert.match(B.tariff.src, SH);
  for (const i of Object.values(B.islands)) assert.match(i.about, /^https:\/\/adalar\.bel\.tr\//);
  const fare = H.json('city-istanbul.json').city; assert.ok(JSON.stringify(H.appScript()).includes('151.23') || JSON.stringify(fare).includes('151.23'), 'the planner has another island fare');
});

test('boats data: a table has a time or nothing in each column, and no boat goes back in time', () => {
  for (const l of [...B.lines, ...B.tours, B.ferry]) for (const t of l.t) { assert.ok(['week', 'sun', 'all'].includes(t.d)); t.s.forEach(s => assert.ok(B.piers[s] || s === 'Büyükdere', s));      // Büyükdere: not on our map, and not on offer
    assert.ok(t.r.length);
    for (const r of t.r) { assert.strictEqual(r.length, t.s.length); let last = -1; for (const x of r.filter(Boolean)) { assert.match(x, /^([01]\d|2[0-3]):[0-5]\d$/); let m = R.btMin(x); if (m < last) m += 1440; assert.ok(m > last && (last < 0 || m - last <= 90), l.id + ' ' + r.join(' ')); last = m; } } }
});

test('boats data: every pier and island that can be picked has boats there and back, every kind of day', () => {
  for (const from of Object.keys(B.from)) for (const to of Object.keys(B.islands)) for (const k of ['week', 'sun']) { const p = R.btPlan(B.lines, from, to, k, 0); assert.ok(p.there.length && p.back.length && p.last, from + ' ' + to + ' ' + k); assert.ok(B.routes[B.from[from]].s.includes(from) && B.routes[B.from[from]].s.includes(to)); }
  for (const from of B.ferry.from) for (const to of B.ferry.to) { const p = R.btPlan([B.ferry], from, to, 'week', 0); assert.ok(p.there.length && p.last, from + ' ' + to); assert.ok(B.routes.ferry.s.includes(from) && B.routes.ferry.s.includes(to)); }
});

test('boats data: the words are there in four languages', () => {
  const keys = Object.keys(B.ui.en); for (const l of LANGS) { assert.deepStrictEqual(Object.keys(B.ui[l]), keys); for (const k of keys) { assert.ok(B.ui[l][k].trim(), l + ' ' + k); assert.deepStrictEqual((B.ui[l][k].match(/\{\w\}/g) || []).sort(), (B.ui.en[k].match(/\{\w\}/g) || []).sort(), l + ' ' + k); } }
  for (const o of [...Object.values(B.islands).map(i => i.text), ...B.tours.concat(B.ferry).flatMap(t => [t.name, t.text])]) { for (const l of LANGS) assert.ok(o[l].trim()); assert.match(o.ar, /[\u0600-\u06ff]/); }
  for (const t of B.tours.concat(B.ferry)) for (const s of [...t.eu, ...t.as]) assert.ok(D.places[s], s);
});

test('boats data: the lines on the map start and end at their piers and keep to the water', () => {
  const { loadMask, landMetres } = require('../ferry-water.cjs'), sea = loadMask().istanbul, near = (a, b) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 84000);
  for (const [id, r] of Object.entries(B.routes)) { assert.ok(near(r.p[0], B.piers[r.s[0]]) < 30 && near(r.p[r.p.length - 1], B.piers[r.s[r.s.length - 1]]) < 30, id); const l = landMetres(sea, r.p, r.s.map(n => ({ lat: B.piers[n][0], lng: B.piers[n][1] })), 250); assert.ok(l.land < 60, id + ': ' + Math.round(l.land) + ' m on land'); }
});

test('boats rules: Sundays, public holidays and the two religious feasts use the holiday timetable', () => {
  const k = d => R.btKind(d, B.holidays.fixed, FAITH);
  for (const d of ['2027-01-03', '2027-01-01', '2027-04-23', '2027-05-01', '2027-05-19', '2027-07-15', '2027-08-30', '2027-10-29', '2027-03-09', '2027-05-17']) assert.strictEqual(k(d), 'sun', d);
  for (const d of ['2027-01-02', '2027-01-04', '2027-03-08', '2027-04-22']) assert.strictEqual(k(d), 'week', d);
});

test('boats rules: only boats that stop at both, in that order, and a boat that lands after midnight is not early', () => {
  const t = [{ t: [{ d: 'week', s: ['A', 'B', 'C', 'A'], r: [['08:00', null, '09:00', '09:30'], ['23:30', '23:50', '00:20', '00:50'], ['02:00', '02:20', '02:40', '03:00'], [null, '10:00', '10:20', '10:40']] }, { d: 'sun', s: ['A', 'B'], r: [['12:00', '12:30']] }] }];
  assert.deepStrictEqual(hm(R.btBoats(t, 'A', 'B', 'week')), ['23:30-23:50']); assert.deepStrictEqual(hm(R.btBoats(t, 'A', 'C', 'week')), ['08:00-09:00', '23:30-00:20']); assert.strictEqual(R.btBoats(t, 'A', 'C', 'week')[1].a, 1460);
  assert.deepStrictEqual(hm(R.btBoats(t, 'C', 'A', 'week')), ['09:00-09:30', '10:20-10:40']); assert.deepStrictEqual(hm(R.btBoats(t, 'B', 'A', 'sun')), []); assert.deepStrictEqual(hm(R.btBoats([t[0], t[0]], 'A', 'B', 'sun')), ['12:00-12:30'], 'the same boat on two pages');
});

test('boats rules: nobody is sent out on a boat that lands after the last one home', () => {
  for (const from of Object.keys(B.from)) for (const to of Object.keys(B.islands)) for (const k of ['week', 'sun']) for (const min of [0, 700, 1150, 1300]) { const p = R.btPlan(B.lines, from, to, k, min); for (const x of p.there) { assert.ok(x.d >= min); assert.ok(x.a < p.last.d, from + ' ' + to); } assert.ok(p.back.every(x => x.d >= min && x.d <= p.last.d)); }
  const none = R.btPlan(B.lines, 'Kabataş', 'Büyükada', 'week', 1439); assert.ok(!none.there.length && !none.back.length && none.last);
});

test('boats script: it reads the operator’s tables, skips the old ones in comments and stops at a page it does not understand', () => {
  const tr = (...c) => '<tr>' + c.map(x => '<td>' + x + '</td>').join('') + '</tr>', head = tr('Hafta İçi ve Cumartesi') + tr('Kabataş', 'B&uuml;y&uuml;kada');
  assert.deepStrictEqual(readTables('<!-- ' + head + tr('01:00', '02:00') + ' -->' + head + tr('Kalkış', 'Varış') + tr('06:45', '-') + tr('Pazar ve Tatil') + tr('Kabataş', 'Büyükada') + tr('07:30', '09:15')), [{ d: 'week', s: ['Kabataş', 'Büyükada'], r: [['06:45', null]] }, { d: 'sun', s: ['Kabataş', 'Büyükada'], r: [['07:30', '09:15']] }]);
  assert.throws(() => readTables(head + tr('06:45', '07:00', '08:00')), /does not fit/); assert.throws(() => readTables(tr('Kabataş', 'Büyükada') + tr('06:45', '07:00')), /without its days/);
  assert.strictEqual(readFare(tr('ÜSKÜDAR', '58.52') + tr('BOĞAZ HATTI', '*', '76.90', '69.20'), 'BOĞAZ HATTI'), 76.9); assert.strictEqual(readFare(tr('BOSTANCI - ADALAR', '151,23 / 90,70'), 'BOSTANCI - ADALAR'), 151.23); assert.throws(() => readFare(tr('X', '1.00'), 'BOĞAZ HATTI'), /no fare/);
  const fares = tr('Tur', '&nbsp;', 'Yerli Yolcu', 'Yabancı Yolcu') + tr('UZUN TUR', 'x', '₺320,00', '₺640') + tr('KISA TUR', 'x', '₺170,00');
  assert.strictEqual(readPrice(fares, 'UZUN TUR'), 640); assert.throws(() => readPrice(fares, 'KISA TUR'), /no visitors/, 'the local price is not the visitors’');
});
