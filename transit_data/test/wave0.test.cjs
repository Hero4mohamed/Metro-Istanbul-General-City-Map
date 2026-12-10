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
