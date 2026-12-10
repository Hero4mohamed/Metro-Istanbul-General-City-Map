'use strict';
/* TurkMaps V6.0 Wave 0 (groundwork): the six cities' data leaves index.html for per-city files
 * that a small loader fetches before the app starts. One shared test file: each Wave 0 task
 * appends its own section. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const H = require('../testkit/helpers.cjs');
const { canonHash } = require('../testkit/wave0-snapshot.cjs');

const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'wave0-data-hashes.json'), 'utf8'));
const SIX = ['istanbul', 'ankara', 'izmir', 'bursa', 'antalya', 'kocaeli'];
const cityFile = id => JSON.parse(H.readData('city-' + id + '.json'));

/* ---------- Task 1: the data moves as is ---------- */

test('wave0: the V5.2 snapshot covers exactly the six cities', () => {
  assert.deepStrictEqual(Object.keys(FIX.cities).sort(), SIX.slice().sort());
});

test('wave0: each city file carries V5.2\'s data unchanged', () => {
  for (const id of SIX) {
    const f = cityFile(id);
    assert.strictEqual(canonHash(f.city), FIX.cities[id].city, id + ': city data differs from V5.2');
    assert.strictEqual(canonHash(f.bus), FIX.cities[id].bus, id + ': bus list differs from V5.2');
    assert.strictEqual(canonHash(f.card), FIX.cities[id].card, id + ': card art differs from V5.2');
  }
  assert.strictEqual(canonHash(JSON.parse(H.readData('intercity-lines.json'))), FIX.intercity, 'intercity list differs from V5.2');
});

/* ---------- Task 2: the stubs the page keeps ---------- */

const { cityStub } = require('../boot/stubs.cjs');
// V5.2's own menu rules (18-mobile-shell.js at f8fa22d), restated here as the reference
const v52LineCount = c => (c.lines || []).filter(l => !l.partOf && l.scope !== 'planned').length;
const v52ModeSet = c => {
  const seen = new Set();
  (c.lines || []).forEach(l => { if (l.scope === 'active' || !l.scope) seen.add(l.kind); });
  if (c.has && c.has.bus) seen.add('bus');
  return seen;
};

test('wave0: stubs match the full city data', () => {
  for (const id of SIX) {
    const c = cityFile(id).city, s = cityStub(c);
    assert.strictEqual(s.lineCount, v52LineCount(c), id + ': line count');
    assert.deepStrictEqual(new Set(s.modeKeys), v52ModeSet(c), id + ': modes');
    assert.strictEqual(s.modeKeys.length, new Set(s.modeKeys).size, id + ': modes listed twice');
    assert.strictEqual(s.label, c.label); assert.strictEqual(s.name, c.name); assert.deepStrictEqual(s.has, c.has);
    assert.ok(s.lineCount > 0, id + ': a city with no lines');
  }
});
