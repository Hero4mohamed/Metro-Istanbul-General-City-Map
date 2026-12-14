'use strict';
/* V6.0 Wave 0: the 81-province registry (data only; nothing in the app reads it until Wave 1's picker). */
const { test } = require('node:test');
const assert = require('node:assert');
const H = require('../testkit/helpers.cjs');

const REG = () => H.json('provinces.json');
const REGIONS = ['marmara', 'ege', 'akdeniz', 'ic_anadolu', 'karadeniz', 'dogu_anadolu', 'guneydogu_anadolu'];

test('provinces: 81 rows, plates 01–81 each once', () => {
  const p = REG().provinces;
  assert.strictEqual(p.length, 81);
  assert.deepStrictEqual(p.map(r => r.plate).sort(), Array.from({ length: 81 }, (_, i) => String(i + 1).padStart(2, '0')));
});

test('provinces: slugs unique and plain lowercase ASCII', () => {
  const s = REG().provinces.map(r => r.slug);
  assert.strictEqual(new Set(s).size, 81);
  for (const x of s) assert.match(x, /^[a-z]+$/, x);
});

test('provinces: every row has a name, a known region and a metropolitan flag; the seven regions hold 11/8/8/13/18/14/9', () => {
  const R = REG();
  assert.deepStrictEqual(R.regions, REGIONS);
  const n = Object.fromEntries(REGIONS.map(r => [r, 0]));
  for (const r of R.provinces) {
    assert.ok(typeof r.name === 'string' && r.name.length > 1, r.slug + ': no name');
    assert.ok(REGIONS.includes(r.region), r.slug + ': unknown region ' + r.region);
    assert.strictEqual(typeof r.metropolitan, 'boolean', r.slug);
    n[r.region]++;
  }
  assert.deepStrictEqual(n, { marmara: 11, ege: 8, akdeniz: 8, ic_anadolu: 13, karadeniz: 18, dogu_anadolu: 14, guneydogu_anadolu: 9 });
});

test('provinces: exactly 30 are metropolitan municipalities (büyükşehir)', () => {
  assert.strictEqual(REG().provinces.filter(r => r.metropolitan).length, 30);
});

test('provinces: the six cities of the app are there, with their plates, under the app\'s own ids', () => {
  const by = Object.fromEntries(REG().provinces.map(r => [r.slug, r]));
  for (const [id, plate] of [['istanbul', '34'], ['ankara', '06'], ['izmir', '35'], ['bursa', '16'], ['antalya', '07'], ['kocaeli', '41']]) {
    assert.ok(by[id], id + ' missing');
    assert.strictEqual(by[id].plate, plate, id);
    assert.strictEqual(by[id].metropolitan, true, id);
  }
  for (const id of Object.keys(H.cities())) assert.ok(by[id], 'the app city ' + id + ' has no registry row');
});

test('provinces: names use OSM\'s spelling (Elâzığ) and keep Turkish letters', () => {
  const by = Object.fromEntries(REG().provinces.map(r => [r.slug, r.name]));
  assert.strictEqual(by.elazig, 'Elâzığ');
  assert.strictEqual(by.istanbul, 'İstanbul');
  assert.strictEqual(by.duzce, 'Düzce');
});

/* ---------- V6.0 Wave 1a: facts, borders and points of interest from OpenStreetMap (fetch-provinces.cjs) ---------- */
const G = require('../province-geo.cjs');
const MAP = () => H.json('province-map.json');
const POIS = () => H.json('province-pois.json');
const BY = () => Object.fromEntries(REG().provinces.map(r => [r.slug, r]));

test('provinces: every row has names in four languages, a centre inside its own border, and a box around it', () => {
  const topo = MAP();
  for (const r of REG().provinces) {
    for (const l of ['tr', 'en', 'ar', 'fr']) assert.ok(typeof r.names?.[l] === 'string' && r.names[l].length > 1, r.slug + ': no ' + l + ' name');
    assert.strictEqual(r.names.tr, r.name, r.slug + ': the Turkish name is the row\'s name');
    assert.ok(Array.isArray(r.center) && r.center.length === 2, r.slug + ': no centre');
    assert.strictEqual(G.nearestProvince(topo, r.center, 3), r.slug, r.slug + ': its centre is not in (or within 3 km off the coast of) its own border');
    const b = r.box;
    assert.ok(b && b.s < r.center[0] && r.center[0] < b.n && b.w < r.center[1] && r.center[1] < b.e, r.slug + ': the box does not hold the centre');
    assert.ok(Number.isInteger(r.osmId) && r.osmId > 0, r.slug + ': no OSM id');
    assert.ok(Array.isArray(r.alt), r.slug + ': no alt list');
  }
});

test('provinces: every Arabic name is in Arabic script, without the word for "province"', () => {
  for (const r of REG().provinces) {
    assert.match(r.names.ar, /[؀-ۿ]/, r.slug + ': Arabic name is ' + r.names.ar);
    assert.doesNotMatch(r.names.ar, /^(ولاية|محافظة)\s/, r.slug + ': ' + r.names.ar);
    assert.doesNotMatch(r.names.fr, /^province d/i, r.slug + ': ' + r.names.fr);
  }
  const by = Object.fromEntries(REG().provinces.map(r => [r.slug, r.names.ar]));
  assert.strictEqual(by.ankara, 'أنقرة');
  assert.strictEqual(by.adana, 'أضنة', 'an OSM name:ar is kept as it is');
});

test('provinces: plates match OSM\'s ISO codes', () => {
  for (const r of REG().provinces) assert.strictEqual(r.osmIso, 'TR-' + r.plate, r.slug);
});

/* V6.0 Wave 2: the tiers of the provinces without a feed are counted from OpenStreetMap every week (osm-summary.json), no longer the
   8 / 14 / 18 / 41 measured on 10 Dec 2026 */
test('provinces: tier 1 is the eight timetable cities, and every OSM province\'s tier and mode follow its counts', () => {
  const p = REG().provinces, S = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'osm-summary.json'), 'utf8')), O = require('../osm-transit.cjs');
  /* V6.0.2c: a province with verified rail (rail-provinces.cjs) stays plannable whatever its OSM counts: tier 2 at most, estimated */
  const RAIL = Object.keys(require('../rail-provinces.cjs').RAIL_PROV);
  for (const r of p) if (S[r.slug]) {
    const rail = RAIL.includes(r.slug);
    assert.strictEqual(r.tier, rail ? Math.min(2, O.tierFor(S[r.slug].counts)) : O.tierFor(S[r.slug].counts), r.slug);
    assert.strictEqual(r.routingMode, rail ? 'estimated' : O.modeFor(S[r.slug].counts), r.slug);
  }
  assert.deepStrictEqual(p.filter(r => r.tier === 1).map(r => r.slug).sort(), ['ankara', 'antalya', 'bursa', 'gaziantep', 'istanbul', 'izmir', 'kocaeli', 'konya']);
});

test('provinces: only the six original cities have live notices (routing modes since Wave 1b: wave1b.test.cjs)', () => {
  const six = ['istanbul', 'ankara', 'izmir', 'bursa', 'antalya', 'kocaeli'];
  for (const r of REG().provinces) assert.strictEqual(r.noticesMode, six.includes(r.slug) ? 'live' : 'none', r.slug);
});

test('province map: 81 provinces, 7 regions, at most 200 KB, every province path non-empty', () => {
  const raw = H.read('transit_data/province-map.json'), topo = JSON.parse(raw);
  assert.ok(Buffer.byteLength(raw) <= 200 * 1024, 'province-map.json is ' + Math.round(Buffer.byteLength(raw) / 1024) + ' KB');
  assert.strictEqual(Object.keys(topo.provinces).length, 81);
  assert.deepStrictEqual(Object.keys(topo.regions).sort(), REGIONS.slice().sort());
  for (const slug of Object.keys(BY())) assert.match(G.pathOf(topo, slug), /^M[\d.]+ [\d.]+L/, slug + ': empty path');
  for (const r of REGIONS) assert.ok(topo.regions[r].length > 0, r + ': no outline');
});

test('province pois: every POI lies in its own province (or within 3 km off its coast); four kinds; airports carry an IATA code', () => {
  const P = POIS(), topo = MAP();
  assert.match(P.source, /OpenStreetMap/);
  assert.deepStrictEqual(Object.keys(P.provinces).sort(), Object.keys(BY()).sort());
  for (const [slug, k] of Object.entries(P.provinces)) {
    assert.deepStrictEqual(Object.keys(k).sort(), ['airports', 'piers', 'rail', 'terminals'], slug);
    for (const kind of Object.keys(k)) for (const p of k[kind]) {
      assert.ok(p.name && typeof p.lat === 'number' && typeof p.lng === 'number', slug + ' ' + kind + ': bad POI');
      assert.strictEqual(G.nearestProvince(topo, [p.lat, p.lng], 3), slug, slug + ' ' + kind + ' ' + p.name + ' is not in (or within 3 km off the coast of) its province');
    }
    for (const a of k.airports) assert.match(a.code, /^[A-Z]{3}$/, slug + ' ' + a.name);
  }
});

test('province pois: spot checks (Bayburt has a bus terminal and no airport; İstanbul has IST and SAW)', () => {
  const P = POIS().provinces;
  assert.ok(P.bayburt.terminals.length >= 1, 'Bayburt has no bus terminal');
  assert.strictEqual(P.bayburt.airports.length, 0, 'Bayburt has no airport');
  const ist = P.istanbul.airports.map(a => a.code);
  assert.ok(ist.includes('IST') && ist.includes('SAW'), 'İstanbul airports: ' + ist);
});
