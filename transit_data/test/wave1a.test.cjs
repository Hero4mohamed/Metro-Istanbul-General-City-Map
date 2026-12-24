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

/* V6.0 Wave 1b: five provinces became full cities, so 70 shells are left */
/* V6.0 Wave 2: and the provinces with OpenStreetMap lines (transit_data/osm/<id>.json) */
/* V6.0.2c: and the provinces with verified rail (rail-provinces.cjs), Eskişehir among them with no OSM buses */
const FULL = [...new Set(SIX.concat(['konya', 'gaziantep', 'kayseri', 'samsun', 'bilecik'], require('fs').readdirSync(require('path').join(__dirname, '..', 'osm')).filter(f => /^[a-z]+\.json$/.test(f)).map(f => f.slice(0, -5)),
  Object.keys(require('../rail-provinces.cjs').RAIL_PROV)))];
test('shells: 70 city files, one per province without lines yet, each with lines [] and shell: true', () => {
  const shells = REG().filter(r => !FULL.includes(r.slug));
  assert.strictEqual(shells.length, 81 - FULL.length);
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

/* final review, Important 1: the Active map does not draw intercity stations, so a shell keeps every OSM station, the province's
   main one too (a filter that dropped stations near intercity ones left Eskişehir, Sivas, Kayseri… without theirs) */
test('shells: the province\'s main train stations are on its map', () => {
  for (const [id, re] of [['eskisehir', /Eskişehir/], ['sivas', /Sivas/], ['malatya', /Malatya/]])
    assert.ok(cityFile(id).city.pois.rail.some(p => re.test(p.name)), id + ': ' + cityFile(id).city.pois.rail.map(p => p.name).join(', '));
});

test('stubs: all 81 provinces, with shell, tier, region and plate; the six keep their line counts', () => {
  const stubs = H.cityStubs();
  assert.strictEqual(Object.keys(stubs).length, 81);
  const reg = Object.fromEntries(REG().map(r => [r.slug, r]));
  for (const [id, s] of Object.entries(stubs)) {
    assert.strictEqual(s.tier, reg[id].tier, id);
    assert.strictEqual(s.region, reg[id].region, id);
    assert.strictEqual(s.plate, reg[id].plate, id);
    assert.strictEqual(!!s.shell, !FULL.includes(id), id);
    if (s.shell) { assert.strictEqual(s.lineCount, 0, id); assert.deepStrictEqual(s.modeKeys, [], id); }
  }
  /* Wave 2: a province with OpenStreetMap buses only counts no rail lines; its menu shows the bus mode */
  for (const id of FULL) assert.ok(stubs[id].lineCount > 0 || stubs[id].modeKeys.includes('bus') || stubs[id].modeKeys.includes('ferry'), id);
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

test('page: index.html stays under 1.7 MB with 81 stubs', () => {
  /* 1.65 MB until V6.0.3: V6.0.2d's fare notes, #64's plural forms and V6.0.3's plan-card words put it 2 KB over (words and code, no city data) */
  const n = Buffer.byteLength(H.read('index.html').split('\r\n').join('\n'));   // V6.0.2b: counted as deployed (LF); a Windows checkout adds a CR per line, 21 KB
  assert.ok(n < 1.7 * 1024 * 1024, 'index.html is ' + (n / 1048576).toFixed(2) + ' MB');
});

test('worker: install keeps the six, intercity and the province map, and no shell', () => {
  const F = H.bootFiles();
  assert.strictEqual(Object.keys(F.cities).length, 81);
  assert.strictEqual(F.precache.length, 16);   // + updates.json, the update notes, the tourist walk's four files and Tourist mode's three
  for (const id of SIX) assert.ok(F.precache.includes(F.cities[id]), id);
  assert.ok(F.precache.includes(F.intercity));
  assert.ok(F.precache.includes('transit_data/province-map.json'));
  assert.ok(!F.precache.some(p => /city-(bayburt|konya|erzurum)\.json/.test(p)));
  assert.match(H.read('sw.js'), /BOOT_FILES\.precache/, 'the worker builds its install list from BOOT_FILES.precache');
});

test('shells: the app does not need a fare table (a shell province has none)', () => {
  assert.ok(!('fare' in cityFile('bayburt').city), 'shells carry no fare table');
  /* 02-settings.js read CITY.fare.cards at start-up: every shell province threw there (found by the Edge check, 11 Dec) */
  /* V6.0.2d: through fareInForce, which gives a missing table back as {} (v602d.test.cjs runs it) */
  assert.match(H.appScript(), /const FARE = (CITY\.fare \|\| \{\}|fareInForce\(CITY\.fare, new Date\(\)\));/);
  assert.match(H.appScript(), /if\(!f\) return \{\};/);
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

/* ---------- Task 5: the picker (search, region strips, drawing data, words) ---------- */
const fs = require('fs');
const path = require('path');
/* 24c-province-search.js holds only function declarations (no DOM), so it runs here as it runs in the page */
const SEARCH_SRC = () => H.read('transit_data/src/24c-province-search.js');
const PS = () => new Function(SEARCH_SRC() + '\nreturn { normTr, provSearch, regionStrip, provRings, provPath, provAt, PROV_REGIONS };')();
const ROWS = () => { const m = H.json('province-map.json').meta; return Object.keys(m).map(slug => Object.assign({ slug }, m[slug])); };
const find = q => PS().provSearch(q, ROWS());

test('picker data: province-map.json carries every province\'s plate, region, names and old names', () => {
  const m = H.json('province-map.json').meta, reg = Object.fromEntries(REG().map(r => [r.slug, r]));
  assert.strictEqual(Object.keys(m).length, 81);
  for (const [slug, x] of Object.entries(m)) {
    assert.strictEqual(x.plate, reg[slug].plate, slug);
    assert.strictEqual(x.region, reg[slug].region, slug);
    assert.deepStrictEqual(x.names, reg[slug].names, slug);
    assert.deepStrictEqual(x.alt, reg[slug].alt, slug);
  }
});

test('search: 63, urfa, Sanliurfa and şanlıurfa all find Şanlıurfa first', () => {
  for (const q of ['63', 'urfa', 'Sanliurfa', 'şanlıurfa', 'SANLIURFA']) assert.strictEqual(find(q)[0], 'sanliurfa', q + ' -> ' + find(q));
});

test('search: elazig, Elazığ and Elâzığ find Elazığ', () => {
  for (const q of ['elazig', 'Elazığ', 'Elâzığ']) assert.strictEqual(find(q)[0], 'elazig', q + ' -> ' + find(q));
});

test('search: igdir finds Iğdır, agri finds Ağrı, IZMIR finds İzmir (dotted and dotless I)', () => {
  assert.strictEqual(find('igdir')[0], 'igdir');
  assert.strictEqual(find('agri')[0], 'agri');
  assert.strictEqual(find('IZMIR')[0], 'izmir');
  assert.strictEqual(PS().normTr('IĞDIR'), 'igdir');
  assert.strictEqual(PS().normTr('İstanbul'), 'istanbul');
});

test('search: 6 and 06 give Ankara first', () => {
  assert.strictEqual(find('6')[0], 'ankara');
  assert.strictEqual(find('06')[0], 'ankara');
});

test('search: old names antep, icel, izmit, adapazari find their provinces', () => {
  for (const [q, want] of [['antep', 'gaziantep'], ['icel', 'mersin'], ['izmit', 'kocaeli'], ['adapazari', 'sakarya'], ['afyon', 'afyonkarahisar']])
    assert.strictEqual(find(q)[0], want, q + ' -> ' + find(q));
});

test('search: names in other languages work too (Arabic, English)', () => {
  assert.strictEqual(find('أنقرة')[0], 'ankara');
  assert.strictEqual(find('Istanbul')[0], 'istanbul');
});

test('search: never more than 8 results, nothing for an empty query', () => {
  assert.ok(find('a').length <= 8 && find('a').length > 0);
  assert.deepStrictEqual(find(''), []);
  assert.deepStrictEqual(find('   '), []);
});

test('picker: every province appears in its region\'s list strip (11/8/8/13/18/14/9), in Turkish order', () => {
  const stubs = H.cityStubs(), ps = PS(), cmp = new Intl.Collator('tr').compare;
  const all = [];
  const n = {};
  for (const r of ps.PROV_REGIONS) { const s = ps.regionStrip(stubs, r, cmp); n[r] = s.length; all.push(...s);
    assert.deepStrictEqual(s, s.slice().sort((a, b) => cmp(stubs[a].label, stubs[b].label)), r + ' is not in Turkish order'); }
  assert.deepStrictEqual(n, { marmara: 11, ege: 8, akdeniz: 8, ic_anadolu: 13, karadeniz: 18, dogu_anadolu: 14, guneydogu_anadolu: 9 });
  assert.strictEqual(new Set(all).size, 81);
  for (const tiny of ['yalova', 'kilis', 'bartin', 'duzce']) assert.ok(all.includes(tiny), tiny);
});

test('picker: the page\'s map decoder matches the generator\'s (same rings, same province at a point)', () => {
  const G = require('../province-geo.cjs'), topo = H.json('province-map.json'), ps = PS();
  for (const slug of ['istanbul', 'kilis', 'van', 'yalova']) assert.deepStrictEqual(ps.provRings(topo, slug), G.ringsOf(topo, slug), slug);
  for (const r of REG()) assert.strictEqual(ps.provAt(topo, r.center), G.provinceAt(topo, r.center), r.slug);
  assert.strictEqual(ps.provPath(topo, 'kilis'), G.pathOf(topo, 'kilis'));
});

test('picker: every new word exists in en, tr, ar and fr', () => {
  const V = H.i18nValues();
  const keys = ['provPickTitle', 'provSearch', 'provRecent', 'provHome', 'provBack', 'provClose', 'provNoMatch', 'provHere', 'provCountry', 'provLoadFail',
    'regionMarmara', 'regionEge', 'regionAkdeniz', 'regionIcAnadolu', 'regionKaradeniz', 'regionDoguAnadolu', 'regionGuneydoguAnadolu'];
  for (const l of ['en', 'tr', 'ar', 'fr']) for (const k of keys) assert.ok(typeof V[l][k] === 'string' && V[l][k].length > 0, l + '.' + k);
  assert.strictEqual(V.tr.regionGuneydoguAnadolu, 'Güneydoğu Anadolu');
});

/* ---------- Task 6: ways in, Back, first run, motion ---------- */
const PS6 = () => new Function(SEARCH_SRC() + '\nreturn { provRecentAfter, provFirstRun, provTransition, provBackStep };')();
const SRC = f => H.read('transit_data/src/' + f);

test('ways in: the city button opens the picker, and the old #cityMenu list is gone', () => {
  assert.ok(!/id="cityMenu"/.test(H.read('transit_data/app.template.html')), 'the old city list is still in the page');
  assert.match(SRC('18-mobile-shell.js'), /btn\.addEventListener\('click',[^\n]*openProvincePicker\(\{ reason: 'pill' \}\)/);
});

test('ways in: a Map tap on the plain map opens the picker; Rail / Bus / Ferry moved to the Layers sheet', () => {
  const s = SRC('18-mobile-shell.js');
  assert.match(s, /if\(mapIsDefault\(\)\)\{ openProvincePicker\(\{ reason: 'map' \}\); return; \}/);
  assert.ok(!s.includes("openSheet('modes')"), 'something still opens the old modes sheet');
  assert.match(s, /mSheets\.layers\.insertBefore\(seg,/, 'the Rail / Bus / Ferry choice is not at the top of the Layers sheet');
});

/* the zoom-out way in was removed in V6.0.1 (owner, 12 Dec 2026): v601.test.cjs checks it stays out */

test('back: a region steps back to the country, the country closes the picker, closed stays closed', () => {
  const { provBackStep } = PS6();
  assert.strictEqual(provBackStep('region'), 'country');
  assert.strictEqual(provBackStep('country'), 'closed');
  assert.strictEqual(provBackStep('closed'), 'closed');
  const h = SRC('21-history.js');
  assert.match(h, /\{ id:'picker',\s+open:\(\) => navHas\('provPicker','show'\),\s+close:\(\) => closeProvincePicker\(\) \}/, 'Back does not know the picker');
  assert.match(h, /\{ id:'pickreg',\s+open:\(\) => navHas\('provPicker','pp-region'\), close:\(\) => ppShowCountry\(\) \}/, 'Back does not step from a region to the country');
  assert.ok(h.indexOf("id:'picker'") < h.indexOf("id:'pickreg'"), 'the region level must sit above the picker');
  assert.match(h, /'profilePanel','provPicker'\]\.forEach/, 'the Back system does not watch the picker');
});

test('first run: no ?city= and no stored city opens the picker; either one does not', () => {
  /* final review fix 8: the owner chose 'once for everyone', so a stored city no longer matters: see 'review fix 8' below */
  const { provFirstRun } = PS6();
  assert.strictEqual(provFirstRun('', '', null), true);
  assert.strictEqual(provFirstRun('?city=bursa', '', null), false);
  assert.strictEqual(provFirstRun('?src=play', '', null), true, 'the Play app with no city is a first run too');
  assert.match(SRC('24d-province-picker.js'), /openProvincePicker\(\{ reason: 'first' \}\)/);
});

test('recent: opening a province records it first, keeps 4, never the one open now', () => {
  const { provRecentAfter } = PS6();
  assert.deepStrictEqual(provRecentAfter(['van', 'mus'], 'rize', 'istanbul'), ['rize', 'van', 'mus']);
  assert.deepStrictEqual(provRecentAfter(['a', 'b', 'c', 'd'], 'e', 'x'), ['e', 'a', 'b', 'c']);
  assert.deepStrictEqual(provRecentAfter(['van', 'rize'], 'rize', 'x'), ['rize', 'van']);
  assert.deepStrictEqual(provRecentAfter(['van', 'istanbul'], 'rize', 'istanbul'), ['rize', 'van']);
});

test('motion: reduce-motion turns the region zoom into a 120 ms cross-fade', () => {
  const { provTransition } = PS6();
  assert.strictEqual(provTransition(500, false), 'transform 500ms cubic-bezier(.2,.7,.2,1)');
  assert.strictEqual(provTransition(500, true), 'opacity 120ms ease-out');
  const css = H.read('transit_data/app.template.html');
  assert.match(css, /@keyframes ppBreathe/);
  assert.match(css, /body\.reduce-motion \.pp-ro\{animation:none\}/, 'the glow must stop under the app\'s own reduce-motion');
  assert.match(css, /@media \(prefers-reduced-motion: ?reduce\)\{[^}]*\.pp-ro\{animation:none\}/, 'the glow must stop under the device\'s reduce-motion');
});

test('recent: the page pins the Home province with the worker', () => {
  assert.match(SRC('24d-province-picker.js'), /postMessage\(\{ type: 'recentPins', slugs:/);
});

test('first run: closing the first-run picker remembers the province on screen, so it shows once', () => {
  assert.match(SRC('24d-province-picker.js'), /if \(ppFirst\) \{ try \{ if \(!localStorage\.getItem\('irn_city'\)\) localStorage\.setItem\('irn_city', CITY_ID\); \} catch \(e\) \{\} \}/);
});

/* ---------- Task 7: the province screen for shells ---------- */
const PS7 = () => new Function(SEARCH_SRC() + '\nreturn { provNoteFor, provPoiList };')();

test('shell screen: a tier-4 province shows the open-data note and the OpenStreetMap link', () => {
  const c = cityFile('bayburt').city, n = PS7().provNoteFor(c);
  assert.strictEqual(n.kind, 'opendata');
  assert.strictEqual(n.osmUrl, 'https://www.openstreetmap.org/#map=12/' + c.center[0] + '/' + c.center[1] + '&layers=T');
});

test('shell screen: a tier-2 or tier-3 province with no lines yet shows the later-update note', () => {
  /* V6.0.1: tiers count shipped lines only, so a tier 2–3 shell may not exist; the rule is checked on a stand-in shell too */
  assert.strictEqual(PS7().provNoteFor({ shell: true, tier: 3, center: [39, 35] }).kind, 'later');
  for (const id of REG().filter(r => !FULL.includes(r.slug) && (r.tier === 2 || r.tier === 3)).map(r => r.slug)) assert.strictEqual(PS7().provNoteFor(cityFile(id).city).kind, 'later', id);
});

test('shell screen: the six cities show neither', () => {
  for (const id of SIX) assert.strictEqual(PS7().provNoteFor(cityFile(id).city), null, id);
});

test('shell screen: one marker per point, all four kinds, airports with their code', () => {
  const c = cityFile('izmir').city.shell ? null : cityFile('mersin').city;
  const list = PS7().provPoiList(c);
  assert.strictEqual(list.length, c.pois.rail.length + c.pois.piers.length + c.pois.terminals.length + c.airports.length);
  assert.deepStrictEqual([...new Set(list.map(p => p.kind))].sort(), ['airport', 'pier', 'rail', 'terminal'].filter(k => list.some(p => p.kind === k)).sort());
  for (const p of list) assert.ok(p.name && typeof p.lat === 'number' && typeof p.lng === 'number', JSON.stringify(p));
  assert.deepStrictEqual(PS7().provPoiList(cityFile('istanbul').city), [], 'a full city draws its own stations');
  const all = REG().filter(r => !SIX.includes(r.slug)).flatMap(r => PS7().provPoiList(cityFile(r.slug).city).map(p => p.kind));
  for (const k of ['rail', 'airport', 'pier', 'terminal']) assert.ok(all.includes(k), 'no province shows a ' + k);
});

test('alerts: a province without live notices says "No live alerts", never "running normally"', () => {
  const V = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) for (const k of ['provNoAlerts', 'provNoAlertsWhy', 'provNoteOpenData', 'provNoteLater', 'provNoteShows', 'provImproveOsm', 'provPoiLayer', 'poiRail', 'poiAirport', 'poiPier', 'poiTerminal'])
    assert.ok(typeof V[l][k] === 'string' && V[l][k].length > 1, l + '.' + k);
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(V[l].provNoAlerts.includes('{p}') && V[l].provNoteOpenData.includes('{p}'), l);
  const boot = SRC('17-boot.js');
  /* Wave 1b: the cities from feeds share the branch (no live notices for them either) */
  assert.match(boot, /if\(CITY\.shell \|\| CITY\.fromFeed\)\{[^\n]*provNoAlerts/, 'the Alerts card has no shell-province branch');
});

test('shell screen: the points layer has its own switch, shown only on a province screen', () => {
  assert.match(H.read('transit_data/app.template.html'), /id="swProvPoi" role="switch"/);
  /* Wave 2: an OpenStreetMap province keeps its points too */
  assert.match(SRC('24e-province-shell.js'), /if \(!\(CITY\.shell \|\| CITY\.osm\)\) return;/);
});


/* ---------- final review fixes (11 Dec 2026) ---------- */
test('review fix 2: a province that fails to load is not remembered (offline, never opened), so the next start is not stuck', async () => {
  const ctx = bootCtx({ search: '?city=bayburt', stored: { irn_city: 'izmir' }, fetchImpl: () => Promise.reject(new TypeError('offline')) });
  vm.runInContext(H.loaderScript(), ctx);
  for (let i = 0; i < 5; i++) await tick();
  assert.ok(ctx.document.getElementById('tm-boot-err'), 'no Try again');
  assert.strictEqual(ctx.store.irn_city, 'izmir', 'the city that last worked was replaced by one that never loaded');
  const ok = bootCtx({ search: '?city=bayburt', fetchImpl: okFetch });
  vm.runInContext(H.loaderScript(), ok);
  for (let i = 0; i < 5; i++) await tick();
  assert.strictEqual(ok.store.irn_city, 'bayburt', 'a province that loaded is remembered');
  assert.ok(!/function switchCity[\s\S]{0,200}localStorage\.setItem\('irn_city'/.test(SRC('00-diagnostics.js')), 'switchCity still remembers the city before it has loaded');
});

test('review fix 3: a finger-down prefetch is answered but does not take a place in the recent four', async () => {
  const b = swBoot(); serveData(b); serveProvinces(b);
  await b.install();
  const r = await b.get(provUrl('van') + '&pre=1');
  assert.strictEqual(await r.text(), 'PROV:van');
  await settle();
  assert.deepStrictEqual(recentKeys(b), [], 'a prefetch was kept as if the province had been opened');
  assert.match(SRC('24d-province-picker.js'), /\.json\?v=' \+ BUILD \+ '&pre=1'/);
});

test('review fix 4: the Stations & terminals switch stays hidden on the six full cities', () => {
  assert.match(H.read('transit_data/app.template.html'), /#provPoiRow\[hidden\]\{display:none\}/);
});

test('review fix 5: Arabic search works without hamza (انقرة, اسطنبول, ازمير)', () => {
  assert.strictEqual(find('انقرة')[0], 'ankara');
  assert.strictEqual(find('اسطنبول')[0], 'istanbul');
  assert.strictEqual(find('ازمير')[0], 'izmir');
  assert.strictEqual(find('أنقرة')[0], 'ankara', 'the hamza spelling still works');
});

test('review fix 6: the storage page names the recent-provinces cache, in both languages', () => {
  const c = H.read('transit_data/legal-content.cjs');
  assert.ok((c.match(/raynet-recent-v1/g) || []).length >= 2, 'raynet-recent-v1 is not on the storage page in both languages');
  assert.match(c, /in seven caches/); assert.match(c, /yedi önbellekte/);
});

test('review fix 7: picking a province unwinds the picker\'s Back steps first, and a page restored from the back/forward cache is never left covered', () => {
  const s = SRC('24d-province-picker.js');
  assert.match(s, /history\.go\(-NAV\.depth\)/, 'the picker\'s history entries are left behind the new province');
  assert.match(s, /addEventListener\('pageshow'/, 'a page restored from the back/forward cache keeps the leaving picker over it');
  assert.match(H.read('transit_data/app.template.html'), /\.pp\.leaving\{[^}]*pointer-events:none/);
});

test('review fix 8 (owner: once for everyone): the picker shows once after the update, never over a shared link', () => {
  const { provFirstRun } = PS6();
  assert.strictEqual(provFirstRun('', '', null), true, 'a first visit');
  assert.strictEqual(provFirstRun('', '', null), true, 'an existing user who never saw the picker (irn_city has nothing to do with it)');
  assert.strictEqual(provFirstRun('', '', '1'), false, 'shown once already');
  assert.strictEqual(provFirstRun('?city=bursa', '', null), false, 'a city link');
  assert.strictEqual(provFirstRun('?fav=abc', '', null), false, 'a favourite link');
  assert.strictEqual(provFirstRun('', '#go=x', null), false, 'a shared trip');
  assert.strictEqual(provFirstRun('', '#invite=x', null), false, 'a friend link');
  assert.strictEqual(provFirstRun('?src=play', '', null), true, 'the Play app with no city');
  assert.match(SRC('24d-province-picker.js'), /localStorage\.setItem\('irn_provpick', '1'\)/);
});
