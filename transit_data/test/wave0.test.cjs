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

/* The V5.2 pin proves the move; once a data bot refreshes an input (Vision, İETT buses…) the files rightly differ, and the pin
   must step aside instead of failing every bot run. From then on CI's "rebuilt equals committed" step guards the files. */
const { pinVerdict, inputHashes } = require('../testkit/wave0-snapshot.cjs');

test('wave0: the pin records the data inputs, including the ones bots refresh', () => {
  assert.ok(FIX.inputs && typeof FIX.inputs === 'object', 'the fixture has no input fingerprints');
  for (const f of ['planned-lines.json', 'bus-graph.json', 'bus-schedules.json', 'lines.json', 'cities.json', 'card-images.json', 'intercity-lines.json', 'water-mask.json'])
    assert.ok(FIX.inputs[f], 'input not fingerprinted: ' + f);
  for (const f of Object.keys(FIX.inputs)) assert.ok(!/^(city-|disruptions)/.test(f) && f !== 'provinces.json', 'not an input: ' + f);
});

test('wave0: a changed input turns the pin off and names the file; unchanged inputs keep it on', () => {
  const now = Object.assign({}, FIX.inputs);
  assert.deepStrictEqual(pinVerdict(FIX, now), { check: true, changed: [] });
  now['planned-lines.json'] = 'x';
  delete now['bus-graph.json'];
  assert.deepStrictEqual(pinVerdict(FIX, now), { check: false, changed: ['bus-graph.json', 'planned-lines.json'] });
});

test('wave0: every bot that rebuilds the site also commits the city files', () => {
  for (const wf of ['accessibility', 'bus-gtfs', 'city-gtfs', 'landuse', 'osm-transit', 'places', 'planned']) {
    const y = H.read('.github/workflows/' + wf + '.yml');
    const add = y.split('\n').filter(l => /git add|FILES=/.test(l)).join('\n');
    assert.match(add, /transit_data\/city-\*\.json/, wf + '.yml rebuilds but does not commit transit_data/city-*.json');
  }
});

test('wave0: each city file carries V5.2\'s data unchanged', t => {
  const v = pinVerdict(FIX, inputHashes(Object.keys(FIX.inputs || {})));
  // the weekly Vision job feeds only a city's lines: its bus list and card art stay pinned (a refresh on 21 Dec 2026 had switched all of it off)
  const vision = v.changed.every(f => ['planned-lines.json', 'planned-registry.json', 'planned-facts-mi.json', 'openings.json', 'accessibility.json'].includes(f));
  if (!v.check && !vision) { t.skip('data inputs changed since the pin (' + v.changed.join(', ') + '); CI\'s rebuild check guards the files now'); return; }
  for (const id of SIX) {
    const f = cityFile(id);
    if (v.check) assert.strictEqual(canonHash(f.city), FIX.cities[id].city, id + ': city data differs from V5.2');
    assert.strictEqual(canonHash(f.bus), FIX.cities[id].bus, id + ': bus list differs from V5.2');
    assert.strictEqual(canonHash(f.card), FIX.cities[id].card, id + ': card art differs from V5.2');
  }
  assert.strictEqual(canonHash(JSON.parse(H.readData('intercity-lines.json'))), FIX.intercity, 'intercity list differs from V5.2');
});

/* V6.1.1.2: this one never steps aside. The pin above does after every data refresh, and on 23 Dec 2026 that left a city file
   that had lost its buses with nothing to notice it. */
test('wave0: a city that says it has buses carries its bus list, and one that does not carries none', () => {
  const ids = fs.readdirSync(path.join(__dirname, '..')).map(f => (/^city-(.+)\.json$/.exec(f) || [])[1]).filter(Boolean);
  const cities = ids.map(id => [id, cityFile(id)]).filter(([, f]) => f.city);
  assert.ok(cities.length >= SIX.length, 'only ' + cities.length + ' city files found');
  for (const [id, f] of cities) assert.strictEqual((f.bus || []).length > 0, !!(f.city.has && f.city.has.bus), id + ': the bus list and "has buses" disagree');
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

/* ---------- Task 3: the loader, and the app reads from it ---------- */

const vm = require('node:vm');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

function tmPick() {
  const L = H.loaderScript();
  const a = L.indexOf('/* ==TMPICK-PURE-START== */'), b = L.indexOf('/* ==TMPICK-PURE-END== */');
  assert.ok(a >= 0 && b > a, 'the TMPICK-PURE block is missing from the loader');
  const ctx = { URLSearchParams }; vm.createContext(ctx);
  vm.runInContext(L.slice(a, b) + '\nthis.f = tmPickCity;', ctx);
  return ctx.f;
}

test('loader: tmPickCity follows pickCityId\'s rules', () => {
  const pick = tmPick();
  assert.strictEqual(pick('?city=ankara', 'izmir', SIX), 'ankara');
  assert.strictEqual(pick('?city=toString', 'izmir', SIX), 'izmir');
  assert.strictEqual(pick('?city=konya', null, SIX), 'istanbul');
  assert.strictEqual(pick('?city=KONYA', 'bursa', SIX), 'bursa');
  assert.strictEqual(pick('', 'kocaeli', SIX), 'kocaeli');
  assert.strictEqual(pick('?src=play&city=antalya', null, SIX), 'antalya');
  assert.strictEqual(pick('', 'toString', SIX), 'istanbul');
  assert.strictEqual(pick('?city=', 'izmir', SIX), 'izmir');
});

test('page: no city data is built into index.html', () => {
  const page = H.html();
  assert.ok(!/const CITIES\s*=\s*\{"istanbul":\{/.test(page), 'the full CITIES literal is still in the page');
  assert.ok(!page.includes('const BUS_ALL = {"istanbul"'), 'BUS_ALL is still in the page');
  assert.ok(!page.includes('const INTERCITY_LINES_JSON = ['), 'the intercity list is still in the page');
  const v52 = execFileSync('git', ['show', 'f8fa22d:index.html'], { cwd: H.ROOT, maxBuffer: 64 << 20 }).length;
  const now = Buffer.byteLength(page.split("\r\n").join("\n"));   // git show is LF; a Windows build writes CRLF
  /* 750 KB at Wave 0; Wave 1a adds the Türkiye picker (about 25 KB), Wave 1b five cities' menu entries and fare notes, V6.0.1 its
     fixes (borders, airports, picker polish: code, not city data), and V6.0.2b the open-data bus notes in four languages (about
     5 KB: words and code, no city data), and V6.0.2c the verified-rail notes and the EsTram fare note in four languages (about
     4 KB: words and code; the rail itself is in the city files), and the plural forms with the
     CLDR helper in four languages (about 3 KB: words and code, no city data), and V6.0.2d the 2027-ready fare notes in four
     languages (about 2 KB: words and code), and V6.0.3 the plan-card words and the picker and language-switch code (about
     4 KB: words and code), and V6.0.4 the due-date and not-yet-open words in four languages, M12's source note and the
     watcher's card code (about 2.5 KB; M12 itself is in the city file), and V6.1 the TurkMaps AI test switch in four
     languages and the relay loop (about 4 KB; the AI itself runs on the relay), and V6.1.1 the AI's memory, screen summary,
     airport question in four languages and facts lookup (about 11 KB of code and words; the facts are in transit-facts.json,
     fetched only when asked), and the owner-only note when the map answers instead of the AI, with its reason, in four
     languages (about 2.5 KB of words and code, 21 Dec 2026), so the bar was 594 KB; the wheelchair tags of 104 stations İBB does
     not list and their matching rules (about 8 KB, 23 Dec 2026) made it 586 KB, and the anonymous İstanbulkart (card,
     two hints, the fare row's line, in four languages: about 2 KB, 23 Dec 2026) made it 584 KB, and the Updates page (its
     code, styles and words in four languages: about 7 KB, 23 Dec 2026; the notes are in updates.json) made it 576 KB, and
     the tourist walk (its row, its link and the part that fetches it: about 6 KB, 23 Dec 2026; the walk itself is walk.js, walk.css
     and walks.json, fetched only when one is opened) made it 567 KB, and Tourist mode (its button, the first-welcome question, its
     hooks and words in four languages: about 5 KB, 24 Dec 2026; the mode itself is tourist.js, tourist.css and tourist.json,
     fetched when it is switched on) made it 565 KB. In V6.6 (25 Dec 2026) long comments ship as one line (slim-comments.cjs):
     the page lost about 188 KB, and the bar goes up with it, so that the room gained is not used up unseen: 745 KB */
  assert.ok(v52 - now >= 745000,'index.html is only ' + (v52 - now) + ' bytes smaller than V5.2');
});

test('page: both inline scripts are allowed by the CSP hash', () => {
  const page = H.html();
  const sc = /script-src ([^;"]+)/.exec(/Content-Security-Policy" content="([^"]+)"/.exec(page)[1])[1];
  const scripts = [...page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.strictEqual(scripts.length, 2, 'expected the app (text/plain) and the loader');
  for (const s of scripts) {
    const h = "'sha256-" + crypto.createHash('sha256').update(s.split('\r\n').join('\n'), 'utf8').digest('base64') + "'";
    assert.ok(sc.includes(h), 'an inline script is not in script-src');
  }
  assert.ok(/<script type="text\/plain" id="tm-app">/.test(page), 'the app is not held as text/plain');
});

const { fakeDom, bootCtx, okFetch, tick, inserted } = require('../testkit/boot-harness.cjs');

test('boot: the app starts on the loader\'s data', async () => {
  const ctx = bootCtx({ search: '?city=ankara', fetchImpl: okFetch });
  vm.runInContext(H.loaderScript(), ctx);
  for (let i = 0; i < 5; i++) await tick();
  assert.strictEqual(ctx.__TM.id, 'ankara');
  assert.deepStrictEqual(ctx.__TM.city, cityFile('ankara').city);
  assert.ok(Array.isArray(ctx.__TM.intercity) && ctx.__TM.intercity.length > 0);
  assert.strictEqual(ctx.store.irn_city, 'ankara', 'a ?city= that is used is remembered, as pickCityId does');
  const s = inserted(ctx);
  assert.strictEqual(s.length, 1, 'the app script is inserted once');
  assert.strictEqual(s[0].textContent, H.appScript());
  const build = /const BUILD = "(\d+)"/.exec(H.loaderScript())[1];
  assert.deepStrictEqual(ctx.calls.slice().sort(), ['transit_data/city-ankara.json?v=' + build, 'transit_data/intercity-lines.json?v=' + build].sort());
});

test('boot: the Play app link (?src=play&city=antalya) boots Antalya', async () => {
  const ctx = bootCtx({ search: '?src=play&city=antalya', stored: { irn_city: 'izmir' }, fetchImpl: okFetch });
  vm.runInContext(H.loaderScript(), ctx);
  for (let i = 0; i < 5; i++) await tick();
  assert.strictEqual(ctx.__TM.id, 'antalya');
});

test('boot: a failed fetch shows a message with Retry', async () => {
  let fail = true;
  const ctx = bootCtx({ search: '', stored: { irn_city: 'bursa' }, fetchImpl: u => fail ? Promise.reject(new TypeError('offline')) : okFetch(u) });
  vm.runInContext(H.loaderScript(), ctx);
  for (let i = 0; i < 5; i++) await tick();
  const err = ctx.document.getElementById('tm-boot-err');
  assert.ok(err, 'no #tm-boot-err message');
  assert.strictEqual(err.attrs.role, 'alert');
  assert.match(err.children[0].textContent, /Couldn't load the map data/);
  const retry = ctx.document.getElementById('tm-boot-retry');
  assert.ok(retry, 'no Retry button');
  assert.strictEqual(retry.textContent, 'Try again');
  assert.strictEqual(inserted(ctx).length, 0, 'the app must not start without its data');
  const before = ctx.calls.length;
  fail = false;
  retry.click();
  for (let i = 0; i < 5; i++) await tick();
  assert.ok(ctx.calls.length > before, 'Retry did not fetch again');
  assert.strictEqual(ctx.document.getElementById('tm-boot-err'), null, 'the message stays after a good retry');
  assert.strictEqual(ctx.__TM.id, 'bursa');
  assert.strictEqual(inserted(ctx).length, 1);
});

test('boot: a fetch that never answers (tunnel, captive portal) ends in the message with Retry, not a blank page', async () => {
  const timers = [];
  const ctx = bootCtx({ stored: { irn_city: 'izmir' }, fetchImpl: () => new Promise(() => {}) });
  ctx.setTimeout = (fn, ms) => { timers.push(ms); setImmediate(fn); return timers.length; };
  ctx.clearTimeout = () => {};
  vm.runInContext(H.loaderScript(), ctx);
  for (let i = 0; i < 5; i++) await tick();
  assert.ok(timers.length > 0 && timers.every(ms => ms >= 10000 && ms <= 30000), 'no 10-30 s give-up timer: ' + timers);
  assert.ok(ctx.document.getElementById('tm-boot-err'), 'a hanging fetch left no message');
  assert.ok(ctx.document.getElementById('tm-boot-retry'), 'no Retry button');
  assert.strictEqual(inserted(ctx).length, 0);
});

test('boot: a good load clears its give-up timer', async () => {
  const live = new Set(); let n = 0;
  const ctx = bootCtx({ search: '?city=kocaeli', fetchImpl: okFetch });
  ctx.setTimeout = () => { live.add(++n); return n; };
  ctx.clearTimeout = id => live.delete(id);
  vm.runInContext(H.loaderScript(), ctx);
  for (let i = 0; i < 5; i++) await tick();
  assert.strictEqual(ctx.__TM.id, 'kocaeli');
  assert.ok(n > 0, 'no give-up timer was set');
  assert.strictEqual(live.size, 0, 'a timer outlived the load');
});

test('boot: the failure message follows the app language (Turkish, Arabic right-to-left)', async () => {
  for (const [stored, lang, re, btn] of [[{ irn_lang: 'tr' }, 'en-US', /Harita verileri yüklenemedi/, 'Tekrar dene'],
                                         [{}, 'ar-EG', /تعذّر تحميل بيانات الخريطة/, 'أعد المحاولة'],
                                         [{ irn_lang: 'toString' }, 'fr-FR', /Impossible de charger/, 'Réessayer']]) {
    const ctx = bootCtx({ stored, lang, fetchImpl: () => Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve(null) }) });
    vm.runInContext(H.loaderScript(), ctx);
    for (let i = 0; i < 5; i++) await tick();
    const err = ctx.document.getElementById('tm-boot-err');
    assert.match(err.children[0].textContent, re);
    assert.strictEqual(ctx.document.getElementById('tm-boot-retry').textContent, btn);
    if (lang === 'ar-EG') assert.strictEqual(err.attrs.dir, 'rtl');
  }
});

/* the public status page (status.html, fed by gen-status.cjs at every deploy) counted the cities out of the page's CITIES literal,
   which Wave 0 moved into the city files: it would show 0 cities, 0 lines, 0 stations without failing anything */
test('status page: city coverage is counted from the city files', () => {
  const { coverage } = require('../gen-status.cjs');
  const c = coverage();
  const osm = require('fs').readdirSync(require('path').join(__dirname, '..', 'osm')).filter(f => /^[a-z]+\.json$/.test(f)).map(f => f.slice(0, -5));
  const railOnly = Object.keys(require('../rail-provinces.cjs').RAIL_PROV).filter(id => !osm.includes(id));   // V6.0.2c: Eskişehir
  assert.strictEqual(c.totals.cities, 11 + osm.length + railOnly.length, 'cities with networks counted (the six + five from Wave 1b + the OpenStreetMap provinces + rail-only provinces): ' + c.totals.cities);
  assert.strictEqual(c.totals.provinces, 81, 'provinces counted: ' + c.totals.provinces);
  let lines = 0, stations = 0;
  for (const id of Object.keys(H.bootFiles().cities).filter(x => !cityFile(x).city.shell)) {
    const ls = cityFile(id).city.lines || [];
    lines += ls.length; stations += ls.reduce((a, l) => a + (l.stations || []).length, 0);
  }
  assert.strictEqual(c.totals.lines, lines);
  assert.strictEqual(c.totals.stations, stations);
  assert.ok(c.cities.find(r => r.id === 'istanbul').buses > 0, 'İstanbul\'s bus routes are not counted');
});

/* ---------- Task 4: the service worker keeps the city files offline ---------- */

const { SCOPE, BASE, swBoot, SWV, bootUrls, serveData } = require('../testkit/boot-harness.cjs');

test('sw: the worker and the loader carry the same build stamp', () => {
  assert.strictEqual(/const BUILD = "(\d+)"/.exec(H.loaderScript())[1], SWV(), 'the page would ask for ?v= files the worker never stored');
});

test('sw: install pre-caches the six city files and intercity at this build\'s ?v=', async () => {
  const b = swBoot(); serveData(b);
  await b.install();
  const shell = b.stores.get('raynet-shell-' + SWV());
  assert.ok(shell, 'no shell cache');
  const want = bootUrls(SWV()).map(u => SCOPE + u);
  assert.strictEqual(want.length, 16, 'the six cities, intercity, the province map and the update notes, the tourist walk (4) and Tourist mode (3)');
  for (const u of want) assert.ok(shell.has(u), 'not kept at install: ' + u);
});

/* the page the worker keeps must be the page of its own build: a page from the browser's 10-minute HTTP cache, kept next to
   the new build's city files, would ask for ?v= files nobody keeps once the old caches go, and fail its next offline start */
const pageOf = v => () => new Response('<script>const BUILD = "' + v + '";</script>', { status: 200, headers: { 'content-type': 'text/html' } });

test('sw: install keeps the page only when it is this build\'s page, asked for past the HTTP cache', async () => {
  const b = swBoot(); serveData(b);
  b.net.routes.set(BASE, pageOf(SWV()));
  await b.install();
  const shell = b.stores.get('raynet-shell-' + SWV());
  assert.ok(shell.has('shell'), 'this build\'s page was not kept');
  const asked = b.net.opts.filter(([u]) => u === SCOPE);
  assert.ok(asked.length && asked.every(([, o]) => o && (o.cache === 'no-cache' || o.cache === 'reload')), 'the page was fetched through the HTTP cache');
});

test('sw: install refuses an older build\'s page, so the old worker and its caches stay', async () => {
  const b = swBoot(); serveData(b);
  b.net.routes.set(BASE, pageOf('19990101000000'));
  await assert.rejects(b.install(), 'an install that kept a stale page must fail');
  assert.ok(!b.stores.has('raynet-shell-' + SWV()), 'the new build\'s half-filled shell cache was left behind');
});

test('sw: install with no page to fetch still installs (as before)', async () => {
  const b = swBoot(); serveData(b);
  await b.install();
});

test('sw: a city file is served from the shell cache when offline', async () => {
  const b = swBoot(); serveData(b);
  await b.install();
  b.net.online = false;
  for (const id of ['bursa', 'izmir']) {
    const r = await b.get(SCOPE + 'transit_data/city-' + id + '.json?v=' + SWV());
    assert.ok(r && r.status === 200, id + ' did not answer offline');
    assert.strictEqual(await r.text(), 'DATA:transit_data/city-' + id + '.json');
  }
});

test('sw: a city file not kept yet is fetched once and then answers offline', async () => {
  const b = swBoot(); serveData(b);
  const u = SCOPE + 'transit_data/city-antalya.json?v=' + SWV();
  const r = await b.get(u);
  assert.strictEqual(await r.text(), 'DATA:transit_data/city-antalya.json');
  await new Promise(r => setTimeout(r, 20));
  b.net.online = false;
  const again = await b.get(u);
  assert.ok(again && again.status === 200, 'the fetched city file was not kept');
});

test('sw: an old build\'s city file is not served to a new page', async () => {
  const b = swBoot();
  const v = SWV(), old = SCOPE + 'transit_data/city-bursa.json?v=19990101000000';
  await b.cacheOf('raynet-shell-' + v).put(old, new Response('OLD', { status: 200 }));
  await b.cacheOf('raynet-static-v1').put(old, new Response('OLD', { status: 200 }));
  b.net.online = false;
  const r = await b.get(SCOPE + 'transit_data/city-bursa.json?v=' + v);
  assert.ok(r, 'the worker did not handle the city file');
  assert.ok(r.status !== 200, 'a missing new-build file must fail (the loader shows its message), not come back as another build\'s data');
});

/* ---------- Task 6: the page's own copy of the stubs ---------- */

test('page: the city stubs built into the page match the city files', () => {
  const A = H.appScript(), at = A.indexOf('}))(');
  assert.ok(at > 0 && A.lastIndexOf('const CITIES = (s =>', at) > 0, 'the CITIES stub line is not in the page');
  let i = at + 4, depth = 0, inStr = false; const start = i;
  for (; i < A.length; i++) {
    const c = A[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) break; }
  }
  const stubs = JSON.parse(A.slice(start, i + 1));
  assert.deepStrictEqual(Object.keys(stubs), Object.keys(H.bootFiles().cities), 'stub order differs from the loader\'s city list');
  /* V6.0 Wave 1a: a stub also carries what the picker reads (tier, region, plate, shell), from provinces.json */
  const prov = Object.fromEntries(H.json('provinces.json').provinces.map(p => [p.slug, p]));
  for (const id of Object.keys(stubs)) {
    const c = cityFile(id).city, p = prov[id];
    assert.deepStrictEqual(stubs[id], cityStub(c, { tier: p.tier, region: p.region, plate: p.plate, shell: !!c.shell }), id + ': the page\'s stub is not the city file\'s');
  }
});
