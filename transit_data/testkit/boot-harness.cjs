'use strict';
/* The pre-start loader in a vm with a tiny fake page (moved here from wave0.test.cjs for the Wave 1a tests). */
const vm = require('node:vm');
const H = require('./helpers.cjs');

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

/* ---- the built worker (sw.js) in a vm with a fake network and Cache Storage (moved here from wave0.test.cjs) ---- */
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
    /* a message from the page; resolves when the worker's waitUntil work is done */
    message: async data => { let p; if (handlers.message) handlers.message({ data, source: null, waitUntil: x => { p = x; } }); if (p) await p; },
    get: async (url, mode) => { let p; handlers.fetch({ request: { method: 'GET', url, mode: mode || 'cors' }, respondWith: x => { p = x; } }); return p ? await p : undefined; },
  };
}
const SWV = () => /const VERSION = '(\d+)'/.exec(H.read('sw.js'))[1];
/* V6.0 Wave 1a: install keeps BOOT_FILES.precache (the six, intercity, the picker's map); the 75 shell provinces are kept once opened */
const bootUrls = v => H.bootFiles().precache.map(p => p + '?v=' + v);
/* every data file answers with its path, so a test can tell which one came back */
function serveData(b) { for (const u of bootUrls(SWV())) b.net.routes.set(BASE + u.split('?')[0], () => new Response('DATA:' + u.split('?')[0], { status: 200 })); }

module.exports = { fakeDom, bootCtx, okFetch, tick, inserted, SCOPE, BASE, swBoot, SWV, bootUrls, serveData };
