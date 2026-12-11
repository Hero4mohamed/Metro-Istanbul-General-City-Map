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
  for (const wf of ['accessibility', 'bus-gtfs', 'landuse', 'places', 'planned']) {
    const y = H.read('.github/workflows/' + wf + '.yml');
    const add = y.split('\n').filter(l => /git add|FILES=/.test(l)).join('\n');
    assert.match(add, /transit_data\/city-\*\.json/, wf + '.yml rebuilds but does not commit transit_data/city-*.json');
  }
});

test('wave0: each city file carries V5.2\'s data unchanged', t => {
  const v = pinVerdict(FIX, inputHashes(Object.keys(FIX.inputs || {})));
  if (!v.check) { t.skip('data inputs changed since the pin (' + v.changed.join(', ') + '); CI\'s rebuild check guards the files now'); return; }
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
  const now = Buffer.byteLength(page);
  assert.ok(v52 - now >= 750000, 'index.html is only ' + (v52 - now) + ' bytes smaller than V5.2');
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

/* a tiny DOM: enough for the loader (getElementById, createElement, body.appendChild, attributes, click) */
function fakeDom(appText) {
  const mk = tag => ({
    tagName: tag, id: '', textContent: '', type: '', children: [], attrs: {}, listeners: {}, parentNode: null,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    removeChild(c) { this.children = this.children.filter(x => x !== c); c.parentNode = null; return c; },
    addEventListener(t, f) { this.listeners[t] = f; },
    click() { if (this.listeners.click) this.listeners.click(); },
  });
  const body = mk('body'), app = mk('script');
  app.id = 'tm-app'; app.textContent = appText; body.appendChild(app);
  const find = (n, id) => { if (n.id === id) return n; for (const c of n.children) { const r = find(c, id); if (r) return r; } return null; };
  return { body, createElement: mk, getElementById: id => find(body, id) };
}

function bootCtx({ search = '', stored = {}, lang = 'en-US', fetchImpl }) {
  const store = Object.assign({}, stored), calls = [];
  const ctx = {
    document: fakeDom(H.appScript()),
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    location: { search }, navigator: { language: lang }, URLSearchParams, Promise,
    setTimeout, clearTimeout,
    fetch: u => { calls.push(u); return fetchImpl(u); },
  };
  ctx.window = ctx; ctx.store = store; ctx.calls = calls;
  vm.createContext(ctx);
  return ctx;
}
const okFetch = u => {
  const p = u.split('?')[0];
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(H.read(p))) });
};
const tick = () => new Promise(r => setImmediate(r));
const inserted = ctx => ctx.document.body.children.filter(c => c.tagName === 'script' && c.id !== 'tm-app');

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
  assert.strictEqual(c.totals.cities, 6, 'cities counted: ' + c.totals.cities);
  let lines = 0, stations = 0;
  for (const id of SIX) {
    const ls = cityFile(id).city.lines || [];
    lines += ls.length; stations += ls.reduce((a, l) => a + (l.stations || []).length, 0);
  }
  assert.strictEqual(c.totals.lines, lines);
  assert.strictEqual(c.totals.stations, stations);
  assert.ok(c.cities.find(r => r.id === 'istanbul').buses > 0, 'İstanbul\'s bus routes are not counted');
});

/* ---------- Task 4: the service worker keeps the city files offline ---------- */

const SCOPE = 'https://example.github.io/Metro-Istanbul-General-City-Map/';
const BASE = '/Metro-Istanbul-General-City-Map/';
/* a fake browser around the built sw.js (the same shape as offline-maps.test.cjs uses) */
function swBoot() {
  const src = H.read('sw.js');
  const net = { online: true, routes: new Map(), log: [], opts: [] }, stores = new Map();
  const cacheOf = name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      put: async (k, v) => { m.set(typeof k === 'string' ? k : k.url, v.clone()); },
      match: async k => { const v = m.get(typeof k === 'string' ? k : k.url); return v ? v.clone() : undefined; },
      keys: async () => [...m.keys()].map(u => ({ url: u })), delete: async k => m.delete(typeof k === 'string' ? k : k.url),
    };
  };
  const caches = {
    open: async n => cacheOf(n),
    match: async (k, q) => { for (const n of stores.keys()) { if (q && q.cacheName && q.cacheName !== n) continue; const r = await cacheOf(n).match(k); if (r) return r; } return undefined; },
    keys: async () => [...stores.keys()], delete: async n => stores.delete(n),
  };
  const fetchFn = async (req, opts) => {
    const url = typeof req === 'string' ? req : req.url;
    net.log.push(url); net.opts.push([url, opts]);
    if (!net.online) throw new TypeError('Failed to fetch');
    const route = net.routes.get(url) || net.routes.get(new URL(url).pathname + new URL(url).search) || net.routes.get(new URL(url).pathname);
    return route ? route() : new Response('not found', { status: 404 });
  };
  const handlers = {};
  const self = { registration: { scope: SCOPE }, addEventListener: (t, fn) => { handlers[t] = fn; }, skipWaiting: () => {}, clients: { claim: async () => {} }, navigator: { get onLine() { return net.online; } } };
  const ctx = vm.createContext({ self, caches, location: { origin: new URL(SCOPE).origin }, URL, Response, Request, Headers, Promise, setTimeout, fetch: fetchFn, Map, Set, console, Blob, DataView, JSON });
  vm.runInContext(src, ctx);
  return {
    net, stores, cacheOf,
    install: async () => { let p; handlers.install({ waitUntil: x => { p = x; } }); await p; },
    get: async (url, mode) => { let p; handlers.fetch({ request: { method: 'GET', url, mode: mode || 'cors' }, respondWith: x => { p = x; } }); return p ? await p : undefined; },
  };
}
const SWV = () => /const VERSION = '(\d+)'/.exec(H.read('sw.js'))[1];
const bootUrls = v => { const F = H.bootFiles(); return Object.values(F.cities).concat(F.intercity).map(p => p + '?v=' + v); };
/* every data file answers with its path, so a test can tell which one came back */
function serveData(b) { for (const u of bootUrls(SWV())) b.net.routes.set(BASE + u.split('?')[0], () => new Response('DATA:' + u.split('?')[0], { status: 200 })); }

test('sw: the worker and the loader carry the same build stamp', () => {
  assert.strictEqual(/const BUILD = "(\d+)"/.exec(H.loaderScript())[1], SWV(), 'the page would ask for ?v= files the worker never stored');
});

test('sw: install pre-caches the six city files and intercity at this build\'s ?v=', async () => {
  const b = swBoot(); serveData(b);
  await b.install();
  const shell = b.stores.get('raynet-shell-' + SWV());
  assert.ok(shell, 'no shell cache');
  const want = bootUrls(SWV()).map(u => SCOPE + u);
  assert.strictEqual(want.length, 7);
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
  for (const id of Object.keys(stubs)) assert.deepStrictEqual(stubs[id], cityStub(cityFile(id).city), id + ': the page\'s stub is not the city file\'s');
});
