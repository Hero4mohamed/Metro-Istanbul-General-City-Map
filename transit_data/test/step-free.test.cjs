/* Wheelchair tags from OpenStreetMap in the app (23 Dec 2026).
 *
 * Added as they came, they would have hidden İBB's lift counts at 16 stations (Bakırköy-İncirli, 3 lifts, would have said "not
 * step-free"), and given Haramidere Sanayi the tag of a station 28 km away. The rules: İBB's counts decide where there are
 * lifts; a tag counts only for the station with that very name; entries of one name that disagree are not used.
 * Also: "Prefer step-free" crashed every route search until a station card had been opened. */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createRequire } = require('node:module');
const H = require('../testkit/helpers.cjs');

const S = H.read('transit_data/src/05-stations.js').replace(/\r\n/g, '\n');
const CODE = S.slice(S.indexOf('const accNorm ='), S.indexOf('\n}\n', S.indexOf('function accFor(')) + 3);
const fold = s => (s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
const lookup = (records, names) => new Function('ACCESS_RAW', 'stationList', 'fold', CODE + '\nreturn accFor;')(records, names.map(n => typeof n === 'string' ? { name: n, lines: new Set(['M1A']) } : n), fold);
const ibb = (name, elevators, lines = ['M1']) => ({ name, elevators, escalators: 0, wheelchair: null, stepFree: elevators > 0, lines });
const osm = (name, wheelchair) => ({ name, wheelchair, stepFree: wheelchair === 'yes' ? true : wheelchair === 'no' ? false : null });
const J = (() => { const f = 'transit_data/fetch-accessibility.cjs', m = { exports: {} }, abs = path.join(H.ROOT, f);
  new Function('module', 'exports', 'require', '__dirname', H.read(f))(m, m.exports, createRequire(abs), path.dirname(abs)); return m.exports; })();

test('stepfree: a tag never hides the lifts İBB counts at that station', () => {
  const acc = lookup([ibb('BAKIRKÖY - İNCİRLİ', 3), osm('Bakırköy-İncirli', 'no'), ibb('EMNİYET', 4), osm('Emniyet - Fatih', 'yes')], ['Bakırköy-İncirli', 'Emniyet - Fatih']);
  assert.strictEqual(acc('Bakırköy-İncirli').elevators, 3);
  assert.strictEqual(acc('Bakırköy-İncirli').stepFree, true);
  assert.strictEqual(acc('Emniyet - Fatih').elevators, 4);
});

test('stepfree: a tag counts only for the station with that very name', () => {
  const acc = lookup([osm('Sanayi', 'yes'), osm('Ataköy-Şirinevler', 'no')], ['Sanayi', 'Haramidere Sanayi', 'Şirinevler']);
  assert.strictEqual(acc('Sanayi').stepFree, true);
  assert.strictEqual(acc('Haramidere Sanayi'), undefined);
  assert.strictEqual(acc('Şirinevler'), undefined);
});

test('stepfree: a match by part of the name needs a line in common', () => {
  const at = (name, ...lines) => ({ name, lines: new Set(lines) });
  const acc = lookup([ibb('KADIKÖY', 6, ['M4']), ibb('ÇIRÇIR', 9, ['M7']), ibb('EMNİYET', 4, ['M1'])],
    [at('Kadıköy - İDO- Metro', 'T3'), at('Çırçır Mahallesi', 'M7'), at('Emniyet - Fatih', 'M1A', 'M1B'), at('Emniyet Garajı', 'M11')]);
  assert.strictEqual(acc('Kadıköy - İDO- Metro'), undefined, 'a tram stop does not have the metro station\'s 6 lifts');
  assert.strictEqual(acc('Çırçır Mahallesi').elevators, 9);
  assert.strictEqual(acc('Emniyet - Fatih').elevators, 4, 'İBB says M1 for M1A and M1B');
  assert.strictEqual(acc('Emniyet Garajı'), undefined, 'M11 is not M1');
  const two = lookup([ibb('ATATÜRK OTO SANAYİ', 5, ['M2']), ibb('YENİ SANAYİ', 2, ['M9'])], [at('Sanayi', 'M2')]);
  assert.strictEqual(two('Sanayi'), undefined, 'two İBB names fit, so neither is used, whatever the line');
});

test('stepfree: where İBB counts no lift, a street-level stop tagged "yes" is step-free', () => {
  const acc = lookup([ibb('KÖPRÜ', 0), osm('Köprü Tramvay', 'yes'), ibb('DERİN', 0), osm('Derin Tramvay', 'limited')], ['Köprü Tramvay', 'Derin Tramvay']);
  assert.deepStrictEqual([acc('Köprü Tramvay').elevators, acc('Köprü Tramvay').stepFree, acc('Köprü Tramvay').wheelchair], [0, true, 'yes']);
  assert.strictEqual(acc('Derin Tramvay').stepFree, false);
});

test('stepfree: OpenStreetMap entries of one name that disagree are not used', () => {
  const el = (name, wheelchair) => ({ tags: { name, wheelchair } });
  const m = J.parseOSM({ elements: [el('Terazidere', 'no'), el('Terazidere', 'yes'), el('Florya', 'yes'), el('FLORYA', 'yes'), el('Küçükyalı', 'yes'), el('Küçükyalı', 'limited')] });
  assert.deepStrictEqual([...m.values()].map(v => v.name + ':' + v.wheelchair), ['Florya:yes']);
});

test('stepfree: "Prefer step-free" works in a route search before any station card was opened', () => {
  const r = H.read('transit_data/src/07-routing.js');
  assert.match(r, /const sfBad = stepFreePref \? \(name=>\{ const r=accFor\(name\);/);
  assert.doesNotMatch(r, /accByStation/);
});

test('stepfree: the assistant reads the same record as the station card, and never calls "limited" or unknown "not step-free"', () => {
  const a = H.read('transit_data/src/19-assistant.js');
  assert.doesNotMatch(a, /ACCESS_RAW/);
  assert.match(a, /const acc = accFor\(m0\.name\);/);
  assert.match(a, /acc\.stepFree === false \? svgEsc\(t\("aiAccNot"\)\)/);
  assert.match(a, /acc\.wheelchair === "limited" \? svgEsc\(t\("accLimited"\)\)/);
});

test('stepfree: the station card names only the sources it used', () => {
  assert.match(H.read('transit_data/src/10-station-panel.js'), /\[acc\.elevators!=null && 'İBB', acc\.wheelchair!=null && 'OpenStreetMap'\]\.filter\(Boolean\)\.join\(' · '\)/);
});

test('stepfree: the shipped data: tags are there, and no station with lifts says it is not step-free', () => {
  const data = H.json('accessibility.json'), city = H.json('city-istanbul.json').city;
  assert.ok(data.filter(r => r.wheelchair).length >= 150, 'the wheelchair tags are missing');
  const at = new Map();
  for (const l of city.lines) if (!l.scope || l.scope === 'active') for (const s of l.stations || []) at.set(s.name, (at.get(s.name) || new Set()).add(l.ref));
  const names = [...at.keys()], acc = lookup(data, names.map(name => ({ name, lines: at.get(name) }))), got = names.map(acc).filter(Boolean);
  assert.ok(got.length >= 220, 'only ' + got.length + ' stations have a record');
  for (const r of got) assert.ok(!(r.elevators > 0 && r.stepFree !== true), r.name);
  assert.strictEqual(acc('Haramidere Sanayi'), undefined);
  assert.notStrictEqual((acc('Kadıköy - İDO- Metro') || {}).elevators, 6);
});
