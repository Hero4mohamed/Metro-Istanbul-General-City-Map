'use strict';
/* V6.0.2d: fares brought up to the operators' own tables, 18 Dec 2026 (plan docs/superpowers/plans/2026-12-18-v6-0-2d.md;
   research in Map Building\Fare-Check-2026-12-18.md). */
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const SRC = f => H.read('transit_data/src/' + f);
const cityFile = id => JSON.parse(H.read('transit_data/city-' + id + '.json'));
function fnOf(file, name) {
  const s = SRC(file), at = s.search(new RegExp('(async )?function ' + name + '\\('));
  assert.ok(at >= 0, name + ' not in ' + file);
  let i = s.indexOf('{', at), d = 0;
  for (; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) break; }
  return s.slice(at, i + 1);
}
function fareFn(FARE, fareCard) {
  const s = SRC('02-settings.js');
  const ctx = { FARE, fareCard, lineByRef: {}, cardDef: () => (FARE.cards && FARE.cards[fareCard]) || FARE, cardScale: () => 1, fareKnown: () => true };
  vm.createContext(ctx);
  vm.runInContext(['bandFare', 'tierFare', 'estimateFare'].filter(n => s.includes('function ' + n + '(')).map(n => fnOf('02-settings.js', n)).join('\n'), ctx);
  return ctx.estimateFare;
}
const ride = (ref, n) => ({ type: 'ride', ref, stops: Array.from({ length: n + 1 }, () => ({})) });
const trip = (...refs) => ({ steps: refs.map(r => ride(r, 3)) });
const card = (F, k) => { const c = F.cards[k]; assert.ok(c, 'no ' + k + ' card'); return c; };
/* a number as a note writes it in each language: 28.50 / 28,50 / ٢٨٫٥٠ */
const AR = '٠١٢٣٤٥٦٧٨٩';
const numRe = n => { const s = String(n), tr = s.replace('.', ','), ar = s.replace(/\d/g, d => AR[d]).replace('.', '٫');
  return new RegExp('(^|[^0-9٠-٩.,٫])(' + [s, tr, ar].map(x => x.replace(/[.]/g, '\\.')).join('|') + ')(?![0-9٠-٩])'); };

/* ---- Ankara: EGO "Taşıma Ücretleri", table valid from 23.08.2026 (ego.gov.tr/sayfa/2098) ---- */
test('v602d: Ankara charges EGO\'s 23 Aug 2026 tariff: 40 ₺ + 20 ₺ transfer; reduced 20 + 12; teacher 30 + 15; bank card 46, no transfer', () => {
  const C = cityFile('ankara').city, F = C.fare;
  assert.strictEqual(C.card, 'Başkent Kart Ulaşım', 'EGO renamed AnkaraKart');
  assert.strictEqual(F.base, 40); assert.deepStrictEqual([...F.xfer], [20]);
  assert.deepStrictEqual([card(F, 'tam').base, [...card(F, 'tam').xfer]], [40, [20]]);
  assert.deepStrictEqual([card(F, 'ogrenci').base, [...card(F, 'ogrenci').xfer]], [20, [12]]);
  assert.deepStrictEqual([card(F, 'ogretmen').base, [...card(F, 'ogretmen').xfer]], [30, [15]]);
  assert.strictEqual(card(F, 'bank').base, 46); assert.ok(card(F, 'bank').noXfer);
  assert.strictEqual(card(F, 'abonman').monthly, 650);
  assert.ok(!F.cards.indirimli, 'the old 25 ₺ "İndirimli" product is not on EGO\'s table');
  for (const k of Object.keys(F.cards)) assert.ok(!/AnkaraKart/.test(F.cards[k].label), k + ' still says AnkaraKart');
  assert.strictEqual(fareFn(F, 'tam')(trip('M1', 'A1')).tl, 60);
  assert.strictEqual(fareFn(F, 'ogrenci')(trip('M1', 'A1')).tl, 32);
  assert.strictEqual(fareFn(F, 'bank')(trip('M1', 'A1')).tl, 92, 'a bank card pays every boarding');
});

/* ---- Bursa: Burulaş "Fiyat Tarifeleri" (burulas.com.tr/bilgi-merkezi/fiyat-tarifeleri, checked 18 Dec 2026) ---- */
test('v602d: Bursa charges Burulaş\'s current table: BursaRay 50 ₺, a transfer 21.50 ₺ off (28.50); reduced 44.50 / 28.25; student 12.50', () => {
  const F = cityFile('bursa').city.fare;
  assert.strictEqual(F.base, 50); assert.deepStrictEqual([...F.xfer], [28.5]);
  assert.deepStrictEqual([card(F, 'tam').base, [...card(F, 'tam').xfer]], [50, [28.5]]);
  assert.deepStrictEqual([card(F, 'indirimli').base, [...card(F, 'indirimli').xfer]], [44.5, [28.25]]);
  assert.deepStrictEqual([card(F, 'ogrenci').base, [...card(F, 'ogrenci').xfer]], [12.5, [12.5]], 'no transfer discount for students');
  assert.deepStrictEqual(F.lineFares.TF, { tam: 625, ogrenci: 315 }, 'the cable car is unchanged');
  assert.strictEqual(fareFn(F, 'tam')(trip('BursaRay', 'T1')).tl, 79);   // 50 + 28.50 = 78.50, shown rounded
});

/* ---- Antalya: AntalyaKart FAQ "Toplu taşıma araçlarına biniş ücretleri ne kadar?" (antalyakart.com.tr/Page/Faqs, 18 Dec 2026) ---- */
test('v602d: Antalya charges AntalyaKart\'s table: 42 ₺ with one free transfer; student 20; retired/teacher 40; bank card 50, no transfer', () => {
  const F = cityFile('antalya').city.fare;
  assert.strictEqual(F.base, 42); assert.deepStrictEqual([...F.xfer], [0, 42]);
  assert.deepStrictEqual([card(F, 'tam').base, [...card(F, 'tam').xfer]], [42, [0, 42]]);
  assert.deepStrictEqual([card(F, 'ogrenci').base, [...card(F, 'ogrenci').xfer]], [20, [0, 20]]);
  assert.deepStrictEqual([card(F, 'indirimli').base, [...card(F, 'indirimli').xfer]], [40, [0, 40]]);
  assert.strictEqual(card(F, 'bank').base, 50); assert.ok(card(F, 'bank').noXfer);
  assert.strictEqual(fareFn(F, 'tam')(trip('T1', 'KC06', 'VF01')).tl, 84, 'the first transfer is free, the next one is not');
});

/* ---- the notes say the same numbers, in every language ---- */
test('v602d: the fare notes name the new tariffs in all four languages, and none still quotes the old ones', () => {
  const V = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) {
    const ank = V[l].fareNoteAnk, bur = V[l].fareNoteBur, ant = V[l].fareNoteAnt;
    for (const n of [40, 20, 12, 30, 15, 46]) assert.match(ank, numRe(n), l + ' Ankara note lacks ' + n);
    assert.match(ank, /Başkent Kart/, l + ': the card\'s new name');
    for (const n of [35, 17]) assert.doesNotMatch(ank, numRe(n), l + ' Ankara note still says ' + n);
    for (const n of [50, 21.5, 28.5, 625]) assert.match(bur, numRe(n.toFixed(n % 1 ? 2 : 0)), l + ' Bursa note lacks ' + n);
    for (const n of [23, 17]) assert.doesNotMatch(bur, numRe(n), l + ' Bursa note still says ' + n);
    for (const n of [42, 20, 40, 50]) assert.match(ant, numRe(n), l + ' Antalya note lacks ' + n);
    assert.doesNotMatch(ant, numRe(35), l + ' Antalya note still says 35');
  }
});

/* ---- a tariff approved ahead of time switches itself on (Eskişehir and Kocaeli from 1 Jan 2027, once published) ---- */
function fareInForce() {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(fnOf('02-settings.js', 'fareInForce') + '\nthis.f = fareInForce;', ctx);
  return ctx.f;
}
test('v602d: fare.next = { from, …the new table } replaces the current table from that day, by the clock in Türkiye', () => {
  const pick = fareInForce();
  const now = { base: 40, cards: { tam: { base: 40 } }, next: { from: '2027-01-01', base: 50, cards: { tam: { base: 50 } } } };
  assert.strictEqual(pick(now, new Date('2026-12-31T20:59:00Z')).base, 40, '23:59 in Türkiye on 31 Dec');
  assert.strictEqual(pick(now, new Date('2026-12-31T21:00:00Z')).base, 50, 'midnight in Türkiye on 1 Jan');
  const next = pick(now, new Date('2027-03-01T12:00:00Z'));
  assert.strictEqual(next.cards.tam.base, 50);
  assert.ok(!('from' in next) && !('next' in next), 'the switched table is a plain fare table');
  const none = pick(undefined, new Date());
  assert.ok(none && typeof none === 'object' && Object.keys(none).length === 0, 'a province with no fare still gets an empty table');
  const plain = { base: 30 };
  assert.strictEqual(pick(plain, new Date()), plain);
});
test('v602d: the app takes its fare table through fareInForce', () => {
  assert.match(SRC('02-settings.js'), /const FARE = fareInForce\(CITY\.fare, new Date\(\)\);/);
});
test('v602d: any tariff waiting for its day names a real date and is a whole table', () => {
  for (const f of require('node:fs').readdirSync(require('node:path').join(__dirname, '..')).filter(x => /^city-.*\.json$/.test(x))) {
    const fare = (cityFile(f.slice(5, -5)).city || {}).fare;
    if (!fare || !fare.next) continue;
    assert.match(fare.next.from, /^20\d\d-\d\d-\d\d$/, f);
    assert.strictEqual(typeof fare.next.base, 'number', f + ': the new table has no base fare');
    assert.ok(fare.next.source, f + ': the new table names no official source');
  }
});
