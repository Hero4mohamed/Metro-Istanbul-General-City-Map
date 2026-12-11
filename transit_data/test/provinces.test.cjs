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
