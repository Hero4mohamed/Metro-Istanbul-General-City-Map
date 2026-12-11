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

module.exports = { fakeDom, bootCtx, okFetch, tick, inserted };
