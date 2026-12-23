'use strict';
/* İstanbul: a card that is not registered to a name (owner, 23 Dec 2026: "yes start the fare fix").
   İBB, 28 Nov 2022 (uym.ibb.gov.tr, "İstanbullunun Hakkı İstanbulkart'ta"): from 1 Jan 2023 transfer discounts, distance
   refunds and free holiday travel are only for personalised İstanbulkarts. Şehir Hatları's current tariff repeats it for its
   transfer discount (checked 23 Dec 2026). */
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const SRC = f => H.read('transit_data/src/' + f);
const CITY = JSON.parse(H.read('transit_data/city-istanbul.json')).city, F = CITY.fare;
function fnOf(name) {
  const s = SRC('02-settings.js'), at = s.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' not in 02-settings.js');
  let i = s.indexOf('{', s.indexOf(')', at)), d = 0;
  for (; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) break; }
  return s.slice(at, i + 1);
}
function ctxFor(fareCard) {
  const kind = { M2: 'subway', T1: 'tram', Marmaray: 'marmaray', 'Metrobüs': 'metrobus' };
  for (const l of CITY.lines) if (l.kind === 'ferry') kind[l.ref] = 'ferry';
  const ctx = { FARE: F, fareCard, lineByRef: Object.fromEntries(Object.keys(kind).map(r => [r, { kind: kind[r] }])),
    t: k => k, svgEsc: String, attrEsc: String, trCmp: (a, b) => a.localeCompare(b, 'tr') };
  vm.createContext(ctx);
  vm.runInContext(['fareKnown', 'cardDef', 'cardScale', 'bandFare', 'tierFare', 'estimateFare', 'withCard', 'compareCards',
    'fareCompareHTML', 'fareRowHTML'].map(fnOf).join('\n'), ctx);
  return ctx;
}
const ride = (ref, n) => ({ type: 'ride', ref, stops: Array.from({ length: n + 1 }, () => ({})) });
const trip = (...legs) => ({ steps: legs.map(l => ride(l[0], l[1] || 3)) });
const fare = (card, ...legs) => ctxFor(card).estimateFare(trip(...legs));
const row = (card, ...legs) => { const c = ctxFor(card), it = trip(...legs);
  return c.fareRowHTML(c.estimateFare(it), c.compareCards(() => c.estimateFare(it))); };

test('anoncard: İstanbul sells an anonymous card at the full 46.20 ₺ with no transfer discount', () => {
  assert.ok(F.cards.anonim, 'no anonymous card');
  assert.strictEqual(F.cards.anonim.base, 46.2);
  assert.strictEqual(fare('anonim', ['M2'], ['T1']).tl, 92, '2 x 46.20');
  assert.strictEqual(fare('anonim', ['M2'], ['T1'], ['M2']).tl, 139, '3 x 46.20');
  assert.strictEqual(fare('tam', ['M2'], ['T1']).tl, 81, 'the personalised card keeps its transfer: 46.20 + 34.40');
});

test('anoncard: no distance refund on Marmaray and Metrobüs, so a short ride costs the full band', () => {
  for (const [ref, max] of [['Marmaray', 82.17], ['Metrobüs', 68.59]]) {
    const a = fare('anonim', [ref, 2]);
    assert.strictEqual(a.refund, 0, ref); assert.strictEqual(a.legs[0].tl, max, ref); assert.strictEqual(a.legs[0].charged, max, ref);
    const p = fare('tam', [ref, 2]);
    assert.ok(p.refund > 0 && p.legs[0].tl < max, ref + ': the personalised card is still refunded');
  }
});

test('anoncard: a bank card is not a personalised İstanbulkart either: no distance refund', () => {
  const b = fare('bank', ['Marmaray', 2]);
  assert.strictEqual(b.refund, 0); assert.strictEqual(b.legs[0].tl, 82.17);
});

test('anoncard: one ride costs the same on both cards, a ferry too', () => {
  assert.strictEqual(fare('anonim', ['M2']).tl, fare('tam', ['M2']).tl);
  assert.strictEqual(fare('anonim', ['Kadıköy–Karaköy', 1]).tl, fare('tam', ['Kadıköy–Karaköy', 1]).tl);
});

test('anoncard: the fare row tells a rider on the default card what an unregistered card pays, one tap to switch', () => {
  const h = row('tam', ['M2'], ['T1']);
  assert.match(h, /<button class="fc-row rf-anon" data-card="anonim">[\s\S]*?cardAnonAsk[\s\S]*?92 ₺/);
  assert.doesNotMatch(row('tam', ['M2']), /rf-anon/, 'nothing to say when both pay the same');
  assert.doesNotMatch(row('anonim', ['M2'], ['T1']), /rf-anon/, 'already on it');
  assert.doesNotMatch(row('ogrenci', ['M2'], ['T1']), /rf-anon/, 'a student card is always personalised');
});

test('anoncard: every language explains both cards, and the fare note names the rule', () => {
  const s = SRC('01-i18n.js');
  for (const k of ['cardAnonAsk', 'cardHintAnon', 'cardHintPers']) assert.strictEqual(s.split(new RegExp('\\b' + k + ':"')).length - 1, 4, k);
  const notes = [...s.matchAll(/\bfareNote:"([^"]*)"/g)].map(m => m[1]);
  assert.strictEqual(notes.length, 4);
  for (const [i, re] of [/personalised/, /kişiselleştirilmiş/, /مسجّلة/, /personnalisée/].entries()) assert.match(notes[i], re);
  assert.strictEqual(F.cards.anonim.hintKey, 'cardHintAnon'); assert.strictEqual(F.cards.tam.hintKey, 'cardHintPers');
  assert.match(fnOf('renderCardSeg'), /c\.hintKey/);
});

test('anoncard: cities.json and the İstanbul data file carry the same cards', () => {
  assert.deepStrictEqual(JSON.parse(H.read('transit_data/cities.json')).istanbul.fare.cards, F.cards);
});

test('anoncard: the fare row wraps, so the refund, the unregistered-card line and the comparison each get a full line', () => {
  const css = H.read('transit_data/app.template.html');
  assert.match(css, /\.rfare\{[^}]*flex-wrap:wrap/);
  assert.match(css, /\.rfare > \.rf-refund, \.rfare > \.rf-anon, \.rfare > \.fare-cmp\{flex:1 0 100%;min-width:0;\}/);
});

/* Ferries (owner, 23 Dec 2026: "Yes fix those as well"). Şehir Hatları's table (sehirhatlari.istanbul/tr/ucret-tarifeleri/
   vapur-hatlari-79) and Dentur Avrasya's line pages (denturavrasya.com/tr-TR/hatlarimiz), both read 23 Dec 2026: [full, student]. */
const FERRY = { 'Üsküdar–Eminönü': [58.52, 28.44], 'Kadıköy–Eminönü': [65.21, 31.76], 'Kadıköy–Karaköy': [65.21, 31.76],
  'Kadıköy–Beşiktaş': [65.21, 31.76], 'Kadıköy–Kabataş': [62.7, 30.94], 'Bostancı–Kadıköy': [76.9, 37.61],
  'Boğaz (Avrupa)': [76.9, 37.61], 'Boğaz (Anadolu)': [76.9, 37.61], 'Haliç Hattı': [76.9, 37.61],
  'Adalar (Kabataş)': [151.23, 75.64], 'Adalar (Bostancı)': [151.23, 75.64],
  'Üsküdar–Beşiktaş': [50.15, 24.43], 'Üsküdar–Kabataş': [51.81, 25.08] };
const DENTUR = ['Üsküdar–Beşiktaş', 'Üsküdar–Kabataş'];

test('ferryfare: every İstanbul boat line charges its operator\'s published fare, however many piers are ridden', () => {
  assert.deepStrictEqual(CITY.lines.filter(l => l.kind === 'ferry' && l.scope === 'active').map(l => l.ref).sort(), Object.keys(FERRY).sort());
  for (const ref of Object.keys(FERRY)) for (const n of [1, 4]) {
    assert.strictEqual(fare('tam', [ref, n]).legs[0].tl, FERRY[ref][0], ref);
    assert.strictEqual(fare('anonim', [ref, n]).legs[0].tl, FERRY[ref][0], ref + ' anonymous');
    assert.strictEqual(fare('ogrenci', [ref, n]).legs[0].tl, FERRY[ref][1], ref + ' student');
    assert.strictEqual(fare('abonman', [ref, n]).legs[0].tl, 0, ref + ' pass');
  }
});

test('ferryfare: after a metro or bus, a Şehir Hatları boat costs its transfer fare; the third is the lowest', () => {
  const last = (card, ...legs) => fare(card, ...legs).legs.at(-1).tl, K = ['Kadıköy–Karaköy', 1];
  assert.strictEqual(last('tam', ['M2'], K), 41.43);
  assert.strictEqual(last('tam', ['M2'], ['T1'], K), 34.28);
  assert.strictEqual(last('tam', ['M2'], ['T1'], ['M2'], K), 29.92);
  assert.strictEqual(last('tam', ['M2'], ['T1'], ['M2'], ['T1'], K), 29.92);
  assert.strictEqual(last('ogrenci', ['M2'], K), 12.03);
  assert.strictEqual(last('tam', K, ['Üsküdar–Eminönü', 1]), 58.52, 'only after OTHER kinds of transport');
});

test('ferryfare: no transfer price on the Adalar, on Dentur (it publishes none), or without a personalised card', () => {
  for (const ref of ['Adalar (Kabataş)', 'Adalar (Bostancı)', ...DENTUR]) assert.strictEqual(fare('tam', ['M2'], [ref, 1]).legs[1].tl, FERRY[ref][0], ref);
  for (const c of ['anonim', 'bank']) assert.ok(fare(c, ['M2'], ['Kadıköy–Karaköy', 1]).legs[1].tl >= 65.21, c);
});

test('ferryfare: Kadıköy–Kabataş is a Şehir Hatları line, and the fare note names both ferry companies', () => {
  assert.match(CITY.lines.find(l => l.ref === 'Kadıköy–Kabataş').official, /^Şehir Hatları/);
  for (const r of DENTUR) assert.match(CITY.lines.find(l => l.ref === r).official, /^Dentur/, r);
  for (const m of SRC('01-i18n.js').matchAll(/\bfareNote:"([^"]*)"/g)) assert.match(m[1], /Dentur/);
});
