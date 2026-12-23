/* Settings › App & data › Updates, and the app's version number (23 Dec 2026).
 *
 * The version was typed by hand in legal-config.json and nobody changed it from V6.0 to V6.1.1.4, eight releases. It is now the newest
 * entry of updates.json, the file the Updates page shows, and a pull request that changes the app without a note there fails. */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');

const LANGS = ['en', 'tr', 'ar', 'fr'], KINDS = ['new', 'changed', 'fixed', 'data', 'removed'];
const UPD = () => JSON.parse(H.read('transit_data/updates.json'));
const TPL = () => H.read('transit_data/app.template.html').replace(/\r\n/g, '\n');
const SRC = () => H.read('transit_data/src/22h-updates.js').replace(/\r\n/g, '\n');
/* "V6.0.2d" → [6,0,2,4]: a letter counts after the number it follows */
const parts = v => v.replace(/^V/, '').split('.').flatMap(p => { const m = /^(\d+)([a-z]?)$/.exec(p); assert.ok(m, 'not a version: ' + v); return m[2] ? [+m[1], m[2].charCodeAt(0) - 96] : [+m[1]]; });
const newer = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < 6; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; };

test('updates: the version the app shows is the newest entry of the update notes, and is typed nowhere else', () => {
  const v = UPD().versions[0].v, page = H.html();
  assert.ok(page.includes("textContent = '" + v + "' + ' · ' + BUILD"), 'Settings › About does not say ' + v);
  assert.ok(page.includes('"app: ' + v + ' build "'), 'the feedback report does not say ' + v);
  assert.ok(!/__APP_(PUBLIC_)?VERSION__/.test(page), 'a version token was left in the page');
  assert.ok(!('appVersion' in JSON.parse(H.read('transit_data/legal-config.json'))), 'a second, hand-typed version is back');
});

test('updates: every note is complete: a version, a date, newest first, and all four languages', () => {
  const vs = UPD().versions;
  assert.ok(vs.length >= 10);
  vs.forEach((r, i) => {
    parts(r.v);
    assert.match(r.d, /^20\d\d-\d\d-\d\d$/, r.v);
    assert.ok(!isNaN(new Date(r.d + 'T00:00:00Z')), r.v + ' has no real date');
    if (i) { assert.ok(newer(vs[i - 1].v, r.v), vs[i - 1].v + ' is listed above ' + r.v); assert.ok(vs[i - 1].d >= r.d, r.v + ' is dated after the version above it'); }
    assert.ok(r.items.length, r.v + ' says nothing');
    const texts = [['name', r.n], ['summary', r.s]].concat(r.items.flatMap((it, k) => { assert.ok(KINDS.includes(it.k), r.v + ': ' + it.k); return [['title ' + k, it.t], ['text ' + k, it.x]]; }));
    for (const [what, o] of texts) for (const l of LANGS) assert.ok(o && typeof o[l] === 'string' && o[l].trim(), r.v + ' ' + what + ' is missing in ' + l);
    for (const [what, o] of texts) assert.ok(/[\u0600-\u06FF]/.test(o.ar), r.v + ' ' + what + ' is not in Arabic');
  });
});

/* the page's own code, with a small page around it */
function run({ dev = false, seen = null, lang = 'en', versions = UPD().versions, fail = false } = {}) {
  const store = { irn_upd_seen: seen }, els = {};
  const mk = id => { const cls = new Set(); return els[id] = { id, innerHTML: '', textContent: '', hidden: false, scrollTop: 9, on: {}, classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) }, addEventListener(e, f) { this.on[e] = f; } }; };
  ['updPanel', 'updOverlay', 'updBody', 'updX', 'updOpen', 'updNote', 'updBadge', 'updDot'].forEach(mk);
  const pub = (versions.find(v => !v.dev) || {}).v;
  const ctx = { document: { getElementById: id => els[id] || null }, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } }, lsStr: k => store[k] ?? null, devOn: () => dev, lang, BUILD: '1',
    LOCALE: { en: 'en-GB', tr: 'tr-TR', ar: 'ar', fr: 'fr-FR' }, t: k => k, svgEsc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), closeSettings: () => { ctx.closed = true; }, Intl, Date, console,
    fetch: async u => { ctx.asked = u; if (fail) throw new Error('offline'); return { ok: true, json: async () => ({ versions }) }; } };
  vm.createContext(ctx);
  vm.runInContext(SRC().replace(/__APP_VERSION__/g, versions[0].v).replace(/__APP_PUBLIC_VERSION__/g, pub), ctx);
  return { ctx, els, store };
}
const settle = () => new Promise(r => setTimeout(r, 5));

test('updates: the page lists the releases, the newest open and marked, its notes grouped by kind', async () => {
  const { ctx, els } = run();
  els.updOpen.on.click(); await settle();
  assert.ok(ctx.closed && els.updPanel.classList.contains('open') && els.updOverlay.classList.contains('on'));
  assert.match(ctx.asked, /^transit_data\/updates\.json\?v=1$/);
  const h = els.updBody.innerHTML, pub = UPD().versions.filter(v => !v.dev);
  assert.strictEqual((h.match(/<details class="upd-v"/g) || []).length, pub.length);
  assert.strictEqual((h.match(/<details class="upd-v" open/g) || []).length, 1);
  assert.ok(h.indexOf('<details class="upd-v" open') === h.indexOf('<details'), 'the newest is not the open one');
  assert.strictEqual((h.match(/updLatest/g) || []).length, 1);
  for (const v of pub) assert.ok(h.includes('>' + v.v + '<'), v.v + ' is not on the page');
  const first = h.slice(0, h.indexOf('</details>'));
  for (const k of new Set(pub[0].items.filter(i => !i.dev).map(i => i.k))) assert.strictEqual((first.match(new RegExp('class="upd-k upd-' + k + '"', 'g')) || []).length, 1, k + ' is not one group');
});

test('updates: what only the developer mode has is shown only in developer mode', async () => {
  const devs = UPD().versions.filter(v => v.dev);
  assert.ok(devs.some(v => v.v === 'V6.1'), 'the private AI test is announced to everyone');
  const a = run(); a.els.updOpen.on.click(); await settle();
  const b = run({ dev: true }); b.els.updOpen.on.click(); await settle();
  for (const v of devs) { assert.ok(!a.els.updBody.innerHTML.includes('>' + v.v + '<')); assert.ok(b.els.updBody.innerHTML.includes('>' + v.v + '<')); }
  assert.ok(!/TurkMaps AI/.test(a.els.updBody.innerHTML), 'the notes for everyone mention the private AI test');
});

test('updates: NEW stays lit until the page has been opened, and a developer-only release does not light it for riders', async () => {
  const x = run();
  assert.ok(!x.els.updBadge.hidden && !x.els.updDot.hidden);
  x.els.updOpen.on.click(); await settle();
  assert.ok(x.els.updBadge.hidden && x.els.updDot.hidden);
  assert.strictEqual(x.store.irn_upd_seen, UPD().versions.find(v => !v.dev).v);
  const vs = [{ ...UPD().versions[0], v: 'V99', dev: true }, ...UPD().versions], pub = vs.find(v => !v.dev).v;
  assert.ok(run({ versions: vs, seen: pub }).els.updBadge.hidden, 'riders are told of something they cannot see');
  assert.ok(!run({ versions: vs, seen: pub, dev: true }).els.updBadge.hidden);
});

test('updates: with no connection and no kept copy it says so, keeps NEW lit, and asks again next time', async () => {
  const x = run({ fail: true });
  x.els.updOpen.on.click(); await settle();
  assert.match(x.els.updBody.innerHTML, /updFail/);
  assert.ok(!x.els.updBadge.hidden && !x.store.irn_upd_seen);
  x.ctx.fetch = async () => ({ ok: true, json: async () => UPD() });
  x.els.updOpen.on.click(); await settle();
  assert.match(x.els.updBody.innerHTML, /upd-v/);
});

test('updates: it sits in App & data, closes with Escape and Back, holds the focus, and is kept offline', () => {
  const p = TPL(), app = p.slice(p.indexOf('data-sec="app"'), p.indexOf('data-sec="about"'));
  assert.match(app, /id="updRow"/); assert.match(app, /id="updOpen"/);
  assert.match(p, /<div class="settings-panel glass" id="updPanel" role="dialog" aria-modal="true" aria-labelledby="updTitle">/);
  assert.match(H.read('transit_data/src/21-history.js'), /navHas\('updPanel','open'\),\s*close:\(\) => closeUpdates\(\)/);
  assert.match(H.read('transit_data/src/21-history.js'), /\['stn',[^\]]*'updPanel'/);
  assert.match(H.read('transit_data/src/23-a11y.js'), /if\(open\('updPanel', 'open'\)\)\{ closeUpdates\(\)/);
  assert.match(H.read('transit_data/src/23-a11y.js'), /id: 'updPanel',\s*cls: 'open', modal: true/);
  const sw = H.read('sw.js'), boot = JSON.parse(/const BOOT_FILES = (\{.*\});/.exec(sw)[1]);
  assert.ok(boot.precache.includes('transit_data/updates.json'), 'the notes are not kept for offline');
  assert.ok(new RegExp(/const BOOT_FILE = \/(.*)\/;/.exec(sw)[1]).test('/x/transit_data/updates.json'), 'the kept copy is never read');
  assert.ok(H.read('legal/storage.html').includes('irn_upd_seen') && H.read('legal/storage.tr.html').includes('irn_upd_seen'));
});

test('updates: Data & sources is for developer mode only, and the licences stay public', () => {
  const p = TPL();
  assert.match(p, /html:not\(\.dev-on\) #provRow\s*,/);
  const about = p.slice(p.indexOf('data-sec="about"'));
  assert.match(about, /data-legal="credits"/, 'the sources must stay credited where everyone can see them');
});

test('updates: a pull request that changes the app without a note is refused; data, tests and jobs are not', () => {
  const m = { exports: {} };
  new Function('module', 'require', H.read('transit_data/testkit/check-update-note.cjs'))(m, require);
  const { missingNote } = m.exports;
  const page = 'transit_data/src/07-routing.js';
  assert.ok(missingNote([page, 'index.html'], 'V6.2', 'V6.2'));
  assert.ok(missingNote(['transit_data/app.template.html'], 'V6.2', 'V6.2'));
  assert.ok(missingNote([page, 'transit_data/updates.json'], 'V6.2', 'V6.2'), 'touching the file is not a new version');
  assert.ok(!missingNote([page, 'transit_data/updates.json'], 'V6.2', 'V6.3'));
  assert.ok(!missingNote([page, 'transit_data/updates.json'], null, 'V6.3'), 'the first pull request that adds the file');
  assert.ok(!missingNote(['transit_data/planned-lines.json', 'index.html', 'transit_data/test/a.test.cjs', '.github/workflows/test.yml'], 'V6.2', 'V6.2'));
  assert.match(H.read('.github/workflows/test.yml'), /node transit_data\/testkit\/check-update-note\.cjs "origin\/\$BASE"/);
});
