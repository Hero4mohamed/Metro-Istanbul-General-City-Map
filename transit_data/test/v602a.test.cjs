'use strict';
/* V6.0.2a: small checks against official sources, 13 Dec 2026 (plan docs/superpowers/plans/2026-12-13-v6-0-2a.md). */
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
/* the airports of every province, as the built page carries them */
function airportsTr() {
  const h = H.html(), m = /const AIRPORTS_TR = (\[[^\n]*?\]);/.exec(h);
  assert.ok(m, 'AIRPORTS_TR is not in the built page');
  return JSON.parse(m[1]);
}
const cityAirports = id => { const c = cityFile(id); return ((c.city || c).airports || []).map(a => a.code); };

/* ---- Task 1: an airport is listed only where DHMİ counted passengers this year ---- */
const NO_PAX = ['ISL', 'ADA', 'CII', 'BZI', 'GKD', 'USQ', 'IZM', 'NIL'];
test('v602a: airports with no passengers in DHMİ\'s 2026 figures (Atatürk, Adana Şakirpaşa, …) are listed nowhere', () => {
  const pool = airportsTr().map(a => a.code);
  for (const c of NO_PAX) assert.ok(!pool.includes(c), c + ' is still offered as a nearest airport');
  for (const [id, gone] of [['adana', 'ADA'], ['usak', 'USQ'], ['aydin', 'CII'], ['balikesir', 'BZI'], ['canakkale', 'GKD']])
    assert.ok(!cityAirports(id).includes(gone), id + ' still lists ' + gone);
});
test('v602a: the joint civil-military airports DHMİ counts (Kayseri ASR, Amasya Merzifon MZH) are in the nearest-airport pool', () => {
  const pool = airportsTr();
  assert.strictEqual((pool.find(a => a.code === 'ASR') || {}).p, 'kayseri');
  assert.strictEqual((pool.find(a => a.code === 'MZH') || {}).p, 'amasya');
  assert.ok(cityAirports('amasya').includes('MZH'), 'Amasya lists its own airport');
});
test('v602a: every airport in the pool carried passengers in 2026 by DHMİ\'s count, and the figures name their source', () => {
  const T = H.json('airport-traffic.json');
  assert.match(T.source, /dhmi\.gov\.tr/);
  assert.match(T.period, /2026/);
  for (const a of airportsTr()) assert.ok(T.pax[a.code] > 0, a.code + ' has no DHMİ passengers');
});
test('v602a: Adana, whose own airport is closed to passengers, offers Çukurova (COV) as the nearest', () => {
  const app = H.appScript().replace(/\r\n/g, '\n');
  const PURE = app.slice(app.indexOf('/* ==AIRPORTS-PURE-START== */'), app.indexOf('/* ==AIRPORTS-PURE-END== */'));
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(PURE + '\nthis.airportsList = airportsList;', ctx);
  const center = H.json('provinces.json').provinces.find(p => p.slug === 'adana').center;
  const own = (cityFile('adana').city || cityFile('adana')).airports || [];
  const list = ctx.airportsList('adana', own, airportsTr(), center);
  assert.strictEqual(list[0].code, 'COV');
  assert.ok(list[0].nearest);
});

/* ---- Task 2: cable-car fares as the operators publish them (13 Dec 2026) ---- */
function fareFn(FARE, fareCard) {
  const s = SRC('02-settings.js');
  const ctx = { FARE, fareCard, lineByRef: {}, cardDef: () => (FARE.cards && FARE.cards[fareCard]) || FARE, cardScale: () => 1, fareKnown: () => true };
  vm.createContext(ctx);
  vm.runInContext(['bandFare', 'tierFare', 'estimateFare'].filter(n => s.includes('function ' + n + '(')).map(n => fnOf('02-settings.js', n)).join('\n'), ctx);
  return ctx.estimateFare;
}
const ride = (ref, n) => ({ type: 'ride', ref, stops: Array.from({ length: n + 1 }, () => ({})) });
test('v602a: the Uludağ Teleferik costs what bursateleferik.com.tr publishes: return 625 ₺, student 315 ₺; no İndirimli fare is published', () => {
  const F = cityFile('bursa').city.fare;
  assert.deepStrictEqual(F.lineFares.TF, { tam: 625, ogrenci: 315 });
  assert.strictEqual(fareFn(F, 'tam')({ steps: [ride('TF', 1)] }).tl, 625);
  assert.strictEqual(fareFn(F, 'ogrenci')({ steps: [ride('TF', 1)] }).tl, 315);
  assert.strictEqual(fareFn(F, 'indirimli')({ steps: [ride('TF', 1)] }).tl, 625, 'no İndirimli fare published: the Tam fare');
});
test('v602a: the Kartepe Teleferik publishes no price, so a trip on it says its ticket is extra instead of a number', () => {
  const F = cityFile('kocaeli').city.fare;
  assert.deepStrictEqual(F.lineFares.TF, { unpriced: true });
  const f = fareFn(F, 'tam')({ steps: [ride('T1', 3), ride('TF', 1)] });
  assert.deepStrictEqual([...f.unpriced], ['TF']);
  assert.strictEqual(f.tl, 36, 'the tram only');
  /* the fare row, run for real: the extra ticket is named under the total */
  const EN = H.i18nValues().en;
  const ctx = { FARE: F, t: k => EN[k] || k, svgEsc: s => String(s), attrEsc: s => String(s), fareCompareHTML: () => '' };
  vm.createContext(ctx);
  vm.runInContext(fnOf('02-settings.js', 'fareRowHTML'), ctx);
  const row = ctx.fareRowHTML(Object.assign({}, f, { card: '' }), null);
  assert.ok(row.includes(EN.fareUnpriced.replace('{l}', 'TF')), 'the fare row does not say the TF ticket is extra');
  assert.ok(!ctx.fareRowHTML({ tl: 36, taps: 1, card: '', refund: 0, unpriced: [] }, null).includes(EN.fareUnpriced.split(':')[1]), 'said when nothing is unpriced');
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(H.i18nValues()[l].fareUnpriced, l);
});
test('v602a: the fare notes carry the new cable-car prices and Kocaeli\'s half-price ferry rule (decision 248, 14 May 2026)', () => {
  const V = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) {
    assert.ok(!/(500|٥٠٠)\s*₺|₺\s*500|250\s*₺|٢٥٠₺/.test(V[l].fareNoteBur + V[l].fareNoteKoc), l + ' still names the old cable-car prices');
    assert.match(V[l].fareNoteKoc, /D-130/, l + ': the half-price ferry rule');
    assert.match(V[l].fareNoteKoc, /50[.,]50|٥٠٫٥٠/, l + ': the full ferry fare');
  }
  for (const l of ['en', 'tr', 'fr']) assert.match(V[l].fareNoteBur, /625/, l);
});

/* ---- Task 3: Kayseri T2, checked stop by stop against kayseriulasim.com (13 Dec 2026) ---- */
const T2_OPERATOR = ['Talas Cemil Baba', 'Talas Belediyesi', 'Bahçelievler', 'Yurtlar Bölgesi', 'Kızılay Kan Merkezi', 'Lojmanlar', 'Hastaneler',
  'Erciyes Üniversitesi', 'Teknopark', 'Şehit Furkan Doğan', 'Şehit Mustafa Şimşek', 'Sema Yazar Parkı', 'Tuna', 'Alpaslan', 'Fuzuli',
  'Büyükşehir Belediyesi', 'Hunat', 'Cumhuriyet Meydanı'];
test('v602a: Kayseri T2 runs Cumhuriyet Meydanı – Talas Cemil Baba with exactly the operator\'s 18 stops, in order', () => {
  const lines = H.json('kayseri-lines.json');
  const t2 = lines.find(l => l.ref === 'T2');
  assert.ok(t2, 'T2 is not shipped');
  assert.deepStrictEqual(t2.stations.map(s => s.name), T2_OPERATOR.slice().reverse());
  assert.match(t2.verifiedBy, /kayseriulasim\.com/);
  const c = cityFile('kayseri').city;
  assert.ok(c.lines.some(l => l.ref === 'T2' && l.scope === 'active'), 'T2 is not in the Kayseri city file');
});
test('v602a: Kayseri T1, T3 and T4 are as Wave 1b shipped them (byte for byte)', () => {
  const crypto = require('crypto'), lines = H.json('kayseri-lines.json');
  const PIN = { T1: '635dd21e3bb29892033d2ad1f6b4af9f8151cbb4ee721e40acb946609bc6ff0d', T3: 'fae325fa4ca859f294d2e92665130c6ff9b1ec679ee7c5492ce1475fb04ffe4d',
    T4: '08d5b93ba506ae4957b6404595d2489f6195372f1e5575b6071104381b1ad9ec' };
  for (const [r, h] of Object.entries(PIN)) {
    const l = lines.find(x => x.ref === r); assert.ok(l, r);
    assert.strictEqual(crypto.createHash('sha256').update(JSON.stringify(l)).digest('hex'), h, r + ' changed');
  }
});

/* ---- final review: an unpriced cable-car leg is never shown as a free transfer ---- */
test('v602a: (review) an unpriced leg is labelled "ticket at the station", not "free transfer", in the steps and the print sheet', () => {
  const EN = H.i18nValues().en;
  const ctx = { t: k => EN[k] || k };
  vm.createContext(ctx);
  vm.runInContext(fnOf('02-settings.js', 'fareLegLabel'), ctx);
  const fmt = v => v + ' ₺';
  const label = fl => ({ ...ctx.fareLegLabel(fl, fmt) });   // a plain copy: the vm's objects have their own prototype
  assert.deepStrictEqual(label({ tl: 0, note: 'unpriced' }), { cls: 'unpriced', text: EN.fareUnpricedLeg });
  assert.deepStrictEqual(label({ tl: 0, note: 'xfer' }), { cls: 'free', text: EN.freeXfer });
  assert.deepStrictEqual(label({ tl: 36, note: 'first' }), { cls: '', text: '36 ₺' });
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(H.i18nValues()[l].fareUnpricedLeg, l);
  const al = SRC('14-alerts.js');
  assert.ok(!/fl\.tl===0\?/.test(al), 'a per-leg fare still decides "free" from tl===0 alone');
  assert.strictEqual((al.match(/fareLegLabel\(fl, /g) || []).length, 2, 'the steps and the print sheet both use fareLegLabel');
});
test('v602a: (review) the multi-stop plan\'s fare total keeps the unpriced legs, so its fare row names them', () => {
  const ctx = { lastAdv: { legs: [{ it: 'a' }, { it: 'b' }] },
    estimateFare: it => it === 'a' ? { taps: 1, tl: 36, legs: [], unpriced: [] } : { taps: 1, tl: 0, legs: [], unpriced: ['TF'] } };
  vm.createContext(ctx);
  vm.runInContext(fnOf('14-alerts.js', 'advFareTotal'), ctx);
  const f = ctx.advFareTotal();
  assert.strictEqual(f.tl, 36);
  assert.deepStrictEqual([...f.unpriced], ['TF']);
});
