'use strict';
/* V6.0 Wave 1a: the Türkiye picker and all 81 provinces.
   Plan: docs/superpowers/plans/2026-12-11-v6-0-wave-1a.md */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const { bootCtx, okFetch, tick } = require('../testkit/boot-harness.cjs');

const SIX = ['istanbul', 'ankara', 'izmir', 'bursa', 'antalya', 'kocaeli'];
const REG = () => H.json('provinces.json').provinces;
const cityFile = id => JSON.parse(H.read('transit_data/city-' + id + '.json'));

/* ---------- Task 3: the other 75 provinces as shell cities ---------- */

test('shells: 75 city files, one per province not among the six, each with lines [] and shell: true', () => {
  const shells = REG().filter(r => !SIX.includes(r.slug));
  assert.strictEqual(shells.length, 75);
  for (const r of shells) {
    const f = cityFile(r.slug), c = f.city;
    assert.deepStrictEqual(c.lines, [], r.slug);
    assert.strictEqual(c.shell, true, r.slug);
    assert.strictEqual(c.label, r.names.tr, r.slug);
    assert.deepStrictEqual(c.names, r.names, r.slug);
    assert.deepStrictEqual(c.center, r.center, r.slug);
    assert.strictEqual(c.tier, r.tier, r.slug);
    assert.deepStrictEqual(c.districts, [], r.slug);
    assert.deepStrictEqual(c.has, {}, r.slug);
    assert.deepStrictEqual(f.bus, [], r.slug);
    assert.strictEqual(f.card, null, r.slug);
    for (const k of ['rail', 'piers', 'terminals']) assert.ok(Array.isArray(c.pois[k]), r.slug + ' ' + k);
  }
  for (const id of SIX) assert.ok(!cityFile(id).city.shell, id + ' must stay a full city');
});

test('shells: the name is Turkish upper case', () => {
  assert.strictEqual(cityFile('igdir').city.name, 'IĞDIR');
  assert.strictEqual(cityFile('sanliurfa').city.name, 'ŞANLIURFA');
  assert.strictEqual(cityFile('izmir').city.name, 'İZMİR', 'a full city is unchanged');
});

test('shells: airports come only from OSM airports with a code', () => {
  assert.deepStrictEqual(cityFile('bayburt').city.airports, []);
  const erz = cityFile('erzurum').city.airports;
  assert.ok(erz.some(a => a.code === 'ERZ'), 'Erzurum: ' + JSON.stringify(erz));
  for (const a of erz) {
    assert.match(a.code, /^[A-Z]{3}$/);
    assert.strictEqual(a.label, 'Erzurum (' + a.code + ')');
    assert.ok(typeof a.lat === 'number' && typeof a.lng === 'number' && a.name);
  }
});

test('shells: a rail station already drawn by an intercity line is not repeated as a point', () => {
  const ic = JSON.parse(H.read('transit_data/intercity-lines.json'));
  const stns = ic.flatMap(l => (l.stations || []).map(s => [s.lat ?? s[1], s.lng ?? s[2]])).filter(p => typeof p[0] === 'number');
  for (const r of REG().filter(x => !SIX.includes(x.slug))) {
    for (const p of cityFile(r.slug).city.pois.rail) {
      const near = stns.some(s => Math.hypot(s[0] - p.lat, (s[1] - p.lng) * 0.78) < 0.0027);
      assert.ok(!near, r.slug + ': ' + p.name + ' is within 300 m of an intercity station');
    }
  }
});

test('stubs: all 81 provinces, with shell, tier, region and plate; the six keep their line counts', () => {
  const stubs = H.cityStubs();
  assert.strictEqual(Object.keys(stubs).length, 81);
  const reg = Object.fromEntries(REG().map(r => [r.slug, r]));
  for (const [id, s] of Object.entries(stubs)) {
    assert.strictEqual(s.tier, reg[id].tier, id);
    assert.strictEqual(s.region, reg[id].region, id);
    assert.strictEqual(s.plate, reg[id].plate, id);
    assert.strictEqual(!!s.shell, !SIX.includes(id), id);
    if (s.shell) { assert.strictEqual(s.lineCount, 0, id); assert.deepStrictEqual(s.modeKeys, [], id); }
  }
  for (const id of SIX) assert.ok(stubs[id].lineCount > 0, id);
});

test('loader: a stored shell province (irn_city: bayburt) boots it at this build\'s ?v=', async () => {
  const ctx = bootCtx({ stored: { irn_city: 'bayburt' }, fetchImpl: okFetch });
  vm.runInContext(H.loaderScript(), ctx);
  for (let i = 0; i < 5; i++) await tick();
  const build = /const BUILD = "(\d+)"/.exec(H.loaderScript())[1];
  assert.strictEqual(ctx.__TM.id, 'bayburt');
  assert.ok(ctx.calls.includes('transit_data/city-bayburt.json?v=' + build), ctx.calls.join(' '));
  assert.strictEqual(ctx.__TM.city.shell, true);
});

test('loader: ?city=konya opens Konya\'s shell', async () => {
  const ctx = bootCtx({ search: '?city=konya', fetchImpl: okFetch });
  vm.runInContext(H.loaderScript(), ctx);
  for (let i = 0; i < 5; i++) await tick();
  assert.strictEqual(ctx.__TM.id, 'konya');
});

test('page: index.html stays under 1.65 MB with 81 stubs', () => {
  const n = Buffer.byteLength(H.read('index.html'));
  assert.ok(n < 1.65 * 1024 * 1024, 'index.html is ' + (n / 1048576).toFixed(2) + ' MB');
});

test('worker: install keeps the six, intercity and the province map, and no shell', () => {
  const F = H.bootFiles();
  assert.strictEqual(Object.keys(F.cities).length, 81);
  assert.strictEqual(F.precache.length, 8);
  for (const id of SIX) assert.ok(F.precache.includes(F.cities[id]), id);
  assert.ok(F.precache.includes(F.intercity));
  assert.ok(F.precache.includes('transit_data/province-map.json'));
  assert.ok(!F.precache.some(p => /city-(bayburt|konya|erzurum)\.json/.test(p)));
  assert.match(H.read('sw.js'), /BOOT_FILES\.precache/, 'the worker builds its install list from BOOT_FILES.precache');
});

test('shells: the app does not need a fare table (a shell province has none)', () => {
  assert.ok(!('fare' in cityFile('bayburt').city), 'shells carry no fare table');
  /* 02-settings.js read CITY.fare.cards at start-up: every shell province threw there (found by the Edge check, 11 Dec) */
  assert.match(H.appScript(), /const FARE = CITY\.fare \|\| \{\};/);
});

/* ---------- Task 4: the worker keeps recently opened provinces (raynet-recent-v1) ---------- */
const { SCOPE, BASE, swBoot, SWV, serveData } = require('../testkit/boot-harness.cjs');
const provUrl = (slug, v) => SCOPE + 'transit_data/city-' + slug + '.json?v=' + (v || SWV());
/* every province file answers with its own slug, so a test can tell which one came back */
function serveProvinces(b) { for (const r of REG()) b.net.routes.set(BASE + 'transit_data/city-' + r.slug + '.json', () => new Response('PROV:' + r.slug, { status: 200 })); }
const settle = () => new Promise(r => setTimeout(r, 30));
const recentKeys = b => [...(b.stores.get('raynet-recent-v1') || new Map()).keys()].filter(k => /city-/.test(k));

test('recent: a shell province opened online answers offline', async () => {
  const b = swBoot(); serveData(b); serveProvinces(b);
  await b.install();
  const r = await b.get(provUrl('bayburt'));
  assert.strictEqual(await r.text(), 'PROV:bayburt');
  await settle();
  b.net.online = false;
  const again = await b.get(provUrl('bayburt'));
  assert.ok(again && again.status === 200, 'Bayburt did not open offline');
  assert.strictEqual(await again.text(), 'PROV:bayburt');
  assert.ok(!b.stores.get('raynet-shell-' + SWV()).has(provUrl('bayburt')), 'a shell province is not kept with the six cities');
});

test('recent: a fifth province drops the oldest unpinned one', async () => {
  const b = swBoot(); serveData(b); serveProvinces(b);
  await b.install();
  for (const s of ['bayburt', 'erzurum', 'van', 'mardin', 'sinop']) { await b.get(provUrl(s)); await settle(); }
  const kept = recentKeys(b).map(k => /city-([a-z]+)/.exec(k)[1]);
  assert.deepStrictEqual(kept.sort(), ['erzurum', 'mardin', 'sinop', 'van']);
});

test('recent: opening a kept province again makes it the newest', async () => {
  const b = swBoot(); serveData(b); serveProvinces(b);
  await b.install();
  for (const s of ['bayburt', 'erzurum', 'van', 'mardin', 'bayburt', 'sinop']) { await b.get(provUrl(s)); await settle(); }
  const kept = recentKeys(b).map(k => /city-([a-z]+)/.exec(k)[1]);
  assert.ok(kept.includes('bayburt') && !kept.includes('erzurum'), 'kept: ' + kept);
});

test('recent: a pinned province is never dropped', async () => {
  const b = swBoot(); serveData(b); serveProvinces(b);
  await b.install();
  await b.message({ type: 'recentPins', slugs: ['bayburt'] });
  for (const s of ['bayburt', 'erzurum', 'van', 'mardin', 'sinop', 'rize']) { await b.get(provUrl(s)); await settle(); }
  const kept = recentKeys(b).map(k => /city-([a-z]+)/.exec(k)[1]);
  assert.ok(kept.includes('bayburt'), 'the pinned province was dropped: ' + kept);
  assert.strictEqual(kept.length, 5, 'four unpinned plus the pinned one: ' + kept);
});

test('recent: install moves kept provinces to the new ?v=', async () => {
  const b = swBoot(); serveData(b); serveProvinces(b);
  const old = provUrl('bayburt', '19990101000000');
  await b.cacheOf('raynet-recent-v1').put(old, new Response('OLD', { status: 200 }));
  await b.install();
  const keys = recentKeys(b);
  assert.ok(keys.includes(provUrl('bayburt')), 'not fetched at the new ?v=: ' + keys);
  assert.ok(!keys.includes(old), 'the old build\'s copy was kept');
  b.net.online = false;
  assert.strictEqual(await (await b.get(provUrl('bayburt'))).text(), 'PROV:bayburt');
});

test('recent: the province map answers offline after install', async () => {
  const b = swBoot(); serveData(b);
  await b.install();
  b.net.online = false;
  const r = await b.get(SCOPE + 'transit_data/province-map.json?v=' + SWV());
  assert.ok(r && r.status === 200, 'the picker\'s map is not kept at install');
});

test('recent: offline, a province never opened fails (the loader then shows Try again)', async () => {
  const b = swBoot(); serveData(b); serveProvinces(b);
  await b.install();
  b.net.online = false;
  const r = await b.get(provUrl('hakkari'));
  assert.ok(r && r.status !== 200, 'a province never opened must not come back offline');
});
