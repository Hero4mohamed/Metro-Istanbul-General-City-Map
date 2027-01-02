'use strict';
/* V6.3: the tourist walk (Layers > Walks). Its content is transit_data/walks.json; its code is walk.js, opened by src/22i-walk.js.
 * It fails its purpose if it shows a price, an hour or a direction that is wrong and looks certain, so that is what is checked here:
 * where each fact comes from and when it runs out, what is closed on which day by İstanbul time whatever the phone's zone is, and that
 * closing the walk gives the map back. */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../testkit/helpers.cjs');

const LANGS = ['en', 'tr', 'ar', 'fr'];
const RAW = () => JSON.parse(H.read('transit_data/walks.json'));
/* as the app sees it: a stop two walks share is written once, and the other walk names the first (V6.7) */
const DATA = () => { const d = RAW(); for (const w of d.walks) for (const k in w.stops) if (typeof w.stops[k] === 'string') w.stops[k] = d.walks.find(x => x.id === w.stops[k]).stops[k]; return d; };
const APP = () => H.appScript().replace(/\r\n/g, '\n');
const CODE = () => H.read('transit_data/walk.js').replace(/\r\n/g, '\n');
const MONEY = () => H.read('transit_data/day-money.js').replace(/\r\n/g, '\n');
const plain = v => JSON.parse(JSON.stringify(v));
const K = Math.cos(41.01 * Math.PI / 180) * 111195;
const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * K);

/* ------------------------------------------------------------------ the data ---- */
test('walk data: every word is there in all four languages, and the Arabic is Arabic', () => {
  const d = DATA(), all = [];
  const say = (what, o) => all.push([what, o]);
  for (const k of Object.keys(d.ui.en)) say('ui ' + k, Object.fromEntries(LANGS.map(l => [l, d.ui[l] && d.ui[l][k]])));
  for (const l of LANGS) assert.deepStrictEqual(Object.keys(d.ui[l]).sort(), Object.keys(d.ui.en).sort(), 'ui ' + l);
  for (const k of Object.keys(d.money.ui.en)) if (k !== 'only') say('money ' + k, Object.fromEntries(LANGS.map(l => [l, d.money.ui[l][k]])));
  for (const l of LANGS) assert.deepStrictEqual(Object.keys(d.money.ui[l]), Object.keys(d.money.ui.en), 'money ' + l);
  for (const [k, o] of Object.entries(d.holidays.names)) say('holiday ' + k, o);
  for (const w of d.walks) {
    say(w.id, w.name);
    for (const [k, r] of Object.entries(w.routes)) if (Object.keys(w.routes).length > 1) say(w.id + ' route ' + k, r.use);
    for (const [k, s] of Object.entries(w.stops)) { say(k + ' name', s.name); say(k + ' text', s.text); if (s.kind) say(k + ' kind', s.kind); assert.ok(s.kind || s.price, k + ' says neither what it is nor what it costs'); }
  }
  for (const [what, o] of all) {
    for (const l of LANGS) assert.ok(o && typeof o[l] === 'string' && o[l].trim(), what + ' is missing in ' + l);
    assert.match(o.ar, /[\u0600-\u06FF]/, what + ' is not in Arabic');
    const holes = s => (s.match(/\{[a-z]\}/g) || []).sort().join();
    for (const l of LANGS) assert.strictEqual(holes(o[l]), holes(o.en), what + ': the ' + l + ' words lost a value');
  }
});

test('walk data: every price and hour names an official page, the day it was read, and runs out 90 days later', () => {
  /* the state, the city (visit.istanbul is İBB's site for visitors), or the page of the place itself */
  const official = /^https:\/\/(([a-z0-9-]+\.)*(gov\.tr|bel\.tr|ibb\.istanbul)|visit\.istanbul|www\.sentantuan\.com)\//;
  let facts = 0;
  for (const w of DATA().walks) for (const [k, s] of Object.entries(w.stops)) {
    assert.match(s.about, official, k + ' about');
    for (const f of ['price', 'hours']) {
      const x = s[f]; if (!x) continue; facts++;
      assert.match(x.src, official, k + ' ' + f);
      assert.strictEqual((new Date(x.by) - new Date(x.on)) / 864e5, 90, k + ' ' + f + ' is trusted for the wrong time');
      if (f === 'price') assert.ok((Number.isInteger(x.tl) && x.tl > 0) !== (Number.isInteger(x.eur) && x.eur > 0), k + ': lira or euros, as the page gives it'); else { assert.match(x.o + x.c, /^\d\d:\d\d\d\d:\d\d$/, k); assert.ok(x.o < x.c, k); }
    }
    /* free entry: no official page says so for any stop yet */
    for (const l of LANGS) for (const t of [s.text[l], (s.kind || {})[l] || '']) assert.ok(!/\bfree\b|ücretsiz|bedava|مجان|gratuit/i.test(t), k + ' claims free entry in ' + l);
    if ((s.shutDays || []).length || (s.shutHol || []).length) assert.ok(s.hours, k + ' has closed days and no page behind them');
  }
  assert.ok(facts >= 11, 'only ' + facts + ' facts');
});

test('walk data: the holidays are the dates on the Diyanet page (2027)', () => {
  const h = DATA().holidays, at = k => h.days.filter(x => x.k.startsWith(k)).map(x => x.d);
  assert.match(h.src, /diyanet\.gov\.tr/);
  assert.deepStrictEqual(at('ramazan'), ['2027-03-09', '2027-03-10', '2027-03-11']);
  assert.deepStrictEqual(at('kurban'), ['2027-05-16', '2027-05-17', '2027-05-18', '2027-05-19']);
  assert.deepStrictEqual(at('newyear').concat(at('republic')), ['2027-01-01', '2027-10-29']);
  for (const x of h.days) { assert.ok(h.names[x.k.replace(/\d$/, '')], x.k); assert.ok(x.d <= h.to); }
  const s = DATA().walks[0].stops;
  assert.deepStrictEqual([s.top.shutDays, s.top.shutHol], [[2], ['newyear', 'ramazan1']], 'Topkapı: closed Tuesday, New Year and the first day of Ramazan Bayramı');
  assert.deepStrictEqual([s.baz.shutDays, s.baz.shutHol], [[0], ['ramazan', 'kurban']]);
  assert.deepStrictEqual([s.spi.shutDays, s.spi.shutHol], [[], ['ramazan', 'kurban', 'republic']]);
});

test('walk data: a walking line joins every stop to every later one, so any of them can be skipped', () => {
  for (const w of DATA().walks) for (const r of Object.values(w.routes)) r.stops.forEach((a, i) => {
    assert.ok(w.stops[a], a + ' is not a stop');
    for (const b of r.stops.slice(i + 1)) {
      const leg = w.legs[a + '-' + b]; assert.ok(leg && leg.p.length > 1, a + '-' + b + ' has no line');
      const A = w.stops[a].at, B = w.stops[b].at, L = leg.p.slice(1).reduce((s, p, j) => s + metres(leg.p[j], p), 0);
      assert.ok(metres(leg.p[0], A) < 30 && metres(leg.p[leg.p.length - 1], B) < 30, a + '-' + b + ' does not reach its stops');
      assert.ok(Math.abs(L - leg.m) < 25 + leg.m * .03, a + '-' + b + ' is ' + leg.m + ' m but its line is ' + Math.round(L));
      assert.ok(leg.m > metres(A, B) - 40, a + '-' + b + ' is shorter than a straight line');
    }
  });
  const w = DATA().walks[0], km = k => w.routes[k].stops.slice(1).reduce((s, x, i) => s + w.legs[w.routes[k].stops[i] + '-' + x].m, 0);
  assert.ok(km('main') > 3200 && km('main') < 3600 && km('tue') > 2700 && km('tue') < 3100, km('main') + ' / ' + km('tue'));
  const b = DATA().walks[1], n = b.routes.main.stops.slice(1).reduce((s, x, i) => s + b.legs[b.routes.main.stops[i] + '-' + x].m, 0);
  assert.ok(n > 2300 && n < 2700, 'Beyoğlu and Galata: ' + n);
});

test('walk data: Beyoğlu and Galata keeps the days and prices its pages give (read 25 Dec 2026)', () => {
  const s = DATA().walks[1].stops;
  assert.deepStrictEqual([s.mev.price.eur, s.mev.hours.o, s.mev.hours.c, s.mev.hours.desk, s.mev.shutDays], [7, '09:00', '17:30', true, [1]], 'the Mevlevi museum: 7 euros, the desk shuts at 17:30, closed on Monday');
  assert.deepStrictEqual([s.gal.price.eur, s.gal.hours.o, s.gal.hours.c, s.gal.shutDays], [30, '08:30', '18:30', undefined]);
  assert.match(s.ant.text.en, /no hours for Saturday/); assert.ok(!s.ant.price && !s.kam.price && !s.brg.price);
  assert.deepStrictEqual(DATA().walks[1].routes.main.stops, ['tak', 'ist', 'ant', 'mev', 'gal', 'kam', 'brg'], 'downhill, from Taksim to the water');
});

test('walk data: the bazaars walk keeps the days its pages give, and shares two stops without a second copy of their facts', () => {
  const w = DATA().walks[2], r = RAW().walks[2], len = k => w.routes[k].stops.slice(1).reduce((s, x, i) => s + w.legs[w.routes[k].stops[i] + '-' + x].m, 0);
  assert.deepStrictEqual([w.routes.main.stops, w.routes.nogb.stops], [['baz', 'sah', 'sul', 'rus', 'spi'], ['sah', 'sul', 'rus', 'spi']]);
  assert.deepStrictEqual([r.stops.baz, r.stops.spi], ['old-city', 'old-city']); assert.strictEqual(w.stops.baz.hours.c, '19:00');
  assert.ok(!w.stops.sah.hours && !w.stops.rus.hours && !w.stops.sul.hours, 'no official page gives these hours'); assert.match(w.stops.sah.text.en, /No official page gives its hours/);
  assert.ok(w.stops.sul.mosque && w.stops.rus.mosque);
  assert.ok(len('main') > 2200 && len('main') < 2500 && len('nogb') < len('main'), len('main') + ' / ' + len('nogb'));
  /* the Grand Bazaar is shut on Sunday: the walk without it may not cross it, whatever is skipped */
  const inside = p => p[0] > 41.0102 && p[0] < 41.0121 && p[1] > 28.9666 && p[1] < 28.9692;
  for (const [k, l] of Object.entries(w.legs)) if (!k.startsWith('baz-')) l.p.slice(1).forEach((q, i) => { for (let t = 0; t <= 1; t += .1) assert.ok(!inside([0, 1].map(j => l.p[i][j] + t * (q[j] - l.p[i][j]))), k + ' goes through the Grand Bazaar'); });
});

test('walk data: the file is kept for offline use, and the sights it covers point at it', () => {
  const boot = H.bootFiles(), kept = new RegExp(/const BOOT_FILE = \/(.*)\/;/.exec(H.read('sw.js'))[1]);
  for (const f of ['walks.json', 'walk.js', 'day-money.js', 'walk.css']) {
    assert.ok(boot.precache.includes('transit_data/' + f), f + ' is not kept for offline');
    assert.ok(kept.test('/x/transit_data/' + f), 'the kept copy of ' + f + ' is never read');
  }
  const at = vm.runInNewContext('(' + /const TW_AT = (\{[^}]*\});/.exec(APP())[1] + ')');
  const all = Object.assign({}, ...DATA().walks.map(w => w.stops)), w = DATA().walks[0], sights = H.json('attractions.json').filter(a => at[a.name]).map(a => Object.assign(a, { walk: at[a.name] }));
  const own = RAW().walks.flatMap(w => Object.keys(w.stops).filter(k => typeof w.stops[k] === 'object'));
  assert.strictEqual(new Set(own).size, own.length, 'a stop is written twice: its hours would be changed in one place only');
  assert.deepStrictEqual(sights.map(a => a.walk).sort(), Object.keys(all).sort());
  for (const a of sights) assert.ok(metres([a.lat, a.lng], all[a.walk].at) < 260, a.name + ' points at another place');
  assert.ok(!H.html().includes(w.stops.top.text.en.slice(0, 30)), 'the walk was copied into the page');
});

/* ------------------------------------------------------------------ the rules ---- */
function pure() {
  const s = CODE(), a = s.indexOf('/* ==WALK-PURE-START== */'), b = s.indexOf('/* ==WALK-PURE-END== */');
  assert.ok(a > 0 && b > a, 'the WALK-PURE block is missing');
  const c = { Intl, Date, JSON, Math }; vm.createContext(c);
  vm.runInContext(s.slice(a, b) + '\nthis.api = { twClock, twFresh, twStop, twLoad, twNext, twSegs, twOther, twFriday, twTickets, twM, twOff2, twWhere, twJoin, twKeep };', c);
  return c.api;
}
/* a moment by İstanbul's clock (UTC+3 all year) */
const ist = (day, hm) => new Date(day + 'T' + hm + ':00+03:00');
const ZONES = ['Europe/Istanbul', 'America/New_York', 'Asia/Tokyo', 'Pacific/Kiritimati'];
const inZones = f => { const was = process.env.TZ; try { for (const z of ZONES) { process.env.TZ = z; f(z); } } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; } };
const shutOn = (P, d, day, hm) => Object.keys(d.walks[0].stops).filter(k => P.twStop(d.walks[0].stops[k], P.twClock(ist(day, hm)), d).shut).sort();

test('walk rules: what is closed follows the day in İstanbul, whatever zone the phone is in', () => {
  const P = pure(), d = DATA();
  inZones(z => {
    const c = P.twClock(ist('2027-02-02', '00:30'));
    assert.deepStrictEqual(plain(c), { day: '2027-02-02', dow: 2, min: 30 }, z);
    const week = ['2027-01-31', '2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05', '2027-02-06'];
    const want = [['baz'], [], ['top'], [], [], [], []];
    week.forEach((day, i) => { for (const hm of ['00:05', '12:00', '23:55']) assert.deepStrictEqual(shutOn(P, d, day, hm), want[i], z + ' ' + day + ' ' + hm); });
  });
});

test('walk rules: holidays close what the official pages say they close, and no more', () => {
  const P = pure(), d = DATA();
  assert.deepStrictEqual(shutOn(P, d, '2027-01-01', '12:00'), ['top']);
  assert.deepStrictEqual(shutOn(P, d, '2027-03-09', '12:00'), ['baz', 'spi', 'top']);
  assert.deepStrictEqual(shutOn(P, d, '2027-03-10', '12:00'), ['baz', 'spi']);
  assert.deepStrictEqual(shutOn(P, d, '2027-05-17', '12:00'), ['baz', 'spi']);
  assert.deepStrictEqual(shutOn(P, d, '2027-05-18', '12:00'), ['baz', 'spi', 'top'], 'a Tuesday inside Kurban Bayramı');
  assert.deepStrictEqual(shutOn(P, d, '2027-10-29', '12:00'), ['spi']);
  assert.strictEqual(P.twStop(d.walks[0].stops.top, P.twClock(ist('2027-01-01', '12:00')), d).hol, 'newyear');
});

test('walk rules: the other walk is offered only when fewer of its stops are closed', () => {
  const P = pure(), d = DATA(), w = d.walks[0];
  const other = (route, day, hm) => P.twOther(d, w, { route, done: [], skip: [] }, P.twClock(ist(day, hm || '10:00')));
  assert.strictEqual(other('main', '2027-02-02'), 'tue', 'Tuesday: Topkapı is closed');
  assert.strictEqual(other('main', '2027-01-01'), 'tue', 'New Year: Topkapı is closed');
  assert.strictEqual(other('tue', '2027-01-31'), 'main', 'Sunday: the Grand Bazaar is closed');
  assert.strictEqual(other('tue', '2027-02-02'), null);
  assert.strictEqual(other('main', '2027-02-03'), null);
  assert.strictEqual(other('main', '2027-03-09'), null, 'as many closed on either walk');
});

test('walk rules: Friday warns about the mosques still ahead, by the day in İstanbul', () => {
  const P = pure(), d = DATA(), w = d.walks[0], p = { route: 'main', done: [], skip: [] };
  inZones(z => {
    assert.strictEqual(P.twFriday(w, p, P.twClock(ist('2027-02-05', '12:30'))), true, z);
    assert.strictEqual(P.twFriday(w, p, P.twClock(ist('2027-02-04', '23:50'))), false, z);
    assert.strictEqual(P.twFriday(w, p, P.twClock(ist('2027-02-06', '00:10'))), false, z);
  });
  assert.strictEqual(P.twFriday(w, { route: 'main', done: ['blue'], skip: ['hag'] }, P.twClock(ist('2027-02-05', '12:30'))), false);
});

test('walk rules: opening, the last hour and closing time', () => {
  const P = pure(), d = DATA(), cis = d.walks[0].stops.cis, at = hm => P.twStop(cis, P.twClock(ist('2027-02-03', hm)), d);
  assert.deepStrictEqual([at('08:59').opens, at('09:00').opens], [true, false]);
  assert.deepStrictEqual([at('16:59').left, at('17:01').left, at('17:59').left], [null, 59, 1]);
  assert.deepStrictEqual([at('17:59').ended, at('18:00').ended, at('18:00').left], [false, true, null]);
  const top = P.twStop(d.walks[0].stops.top, P.twClock(ist('2027-02-02', '16:30')), d);
  assert.deepStrictEqual([top.shut, top.left, top.opens, top.ended], [true, null, false, false], 'closed all day: no closing time beside it');
});

test('walk rules: a price or hour past its date is not shown, but a closed day still warns', () => {
  const P = pure(), d = DATA(), s = d.walks[0].stops;
  const on = (k, day) => P.twStop(s[k], P.twClock(ist(day, '17:30')), d);
  assert.deepStrictEqual([on('cis', '2027-04-02').price, on('cis', '2027-04-03').price], [2250, null]);
  assert.ok(on('cis', '2027-04-02').hours && !on('cis', '2027-04-03').hours);
  assert.strictEqual(on('cis', '2027-04-03').left, null, 'a closing time from an old page');
  assert.strictEqual(on('top', '2027-04-06').shut, true, 'a Tuesday after the date');
});

test('walk rules: skipping a stop joins the line past it; the next stop is the first not seen', () => {
  const P = pure(), d = DATA(), w = d.walks[0];
  const seg = p => plain(P.twSegs(w, Object.assign({ route: 'main', done: [], skip: [] }, p))).map(s => s.key + ':' + s.state);
  assert.deepStrictEqual(seg({}), ['hip-blue:rest', 'blue-cis:rest', 'cis-hag:rest', 'hag-top:rest', 'top-gul:rest', 'gul-spi:rest']);
  assert.deepStrictEqual(seg({ done: ['hip', 'blue'], skip: ['cis'] }), ['hip-blue:done', 'blue-hag:next', 'hag-top:rest', 'top-gul:rest', 'gul-spi:rest']);
  assert.deepStrictEqual(seg({ skip: ['hip'] })[0], 'blue-cis:rest', 'a line to a stop that was skipped');
  assert.deepStrictEqual(seg({ skip: w.routes.main.stops }), []);
  assert.deepStrictEqual(seg({ done: ['hip', 'cis'] }).slice(0, 2), ['hip-blue:next', 'blue-cis:rest']);
  assert.strictEqual(P.twNext(w, { route: 'main', done: ['hip'], skip: ['blue'] }), 'cis');
  assert.strictEqual(P.twNext(w, { route: 'main', done: w.routes.main.stops, skip: [] }), null);
});

test('walk rules: saved progress that is broken, foreign or half-written starts a fresh walk', () => {
  const P = pure(), d = DATA(), w = d.walks[0], fresh = { walk: 'old-city', route: 'main', day: '2027-02-03', done: [], skip: [], old: false };
  for (const raw of [null, '', '{oops', '7', 'null', '[]', '{"walk":"other","route":"main","done":["hip"]}', '{"walk":"old-city","route":"toString","done":"hip","skip":{}}', '{"walk":"old-city","route":"main","done":[1,null,"constructor","nope"],"skip":["hip2"]}'])
    assert.deepStrictEqual(plain(P.twLoad(raw, w, '2027-02-03')), fresh, 'store ' + raw);
  const good = JSON.stringify({ walk: 'old-city', route: 'tue', day: '2027-02-02', done: ['hip', 'hip', 'baz'], skip: ['hip', 'cis'] });
  assert.deepStrictEqual(plain(P.twLoad(good, w, '2027-02-02')), { walk: 'old-city', route: 'tue', day: '2027-02-02', done: ['hip', 'baz'], skip: ['cis'], old: false });
  assert.strictEqual(P.twLoad(good, w, '2027-02-03').old, true, 'a later day asks: carry on or start again');
  assert.strictEqual(P.twLoad(JSON.stringify({ walk: 'old-city', route: 'main', day: '2027-02-02', done: [], skip: [] }), w, '2027-02-03').old, false, 'nothing done yet, so nothing to ask');
});

/* ------------------------------------------------------------------ the screen ---- */
/* the shipped file around a small page and a map that only remembers what was done to it */
function world({ mobile = true, store = {}, lang = 'en', city = 'istanbul', now = ist('2027-02-03', '10:00'), search = '', fail = false, at = [41.0098, 28.9779], acc = 15, geo = true, geoFail = 0, way = null, rates = 'ok', card = { base: 46.2, label: 'İstanbulkart · Anonim' } } = {}) {
  const s = APP(), a = s.indexOf('/* ==WALK-START== */'), b = s.indexOf('/* ==WALK-END== */');
  assert.ok(a > 0 && b > a, 'the WALK block is missing');
  const log = [], els = {}, bodyCls = new Set();
  const mk = (id, cls = new Set()) => ({ id, innerHTML: '', textContent: '', hidden: false, scrollTop: 0, offsetHeight: 200, style: { setProperty() {} }, on: {}, dataset: {},
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, v) => (v === undefined ? !cls.has(c) : v) ? cls.add(c) : cls.delete(c) },
    addEventListener(t, f) { const was = this.on[t]; this.on[t] = was ? e => { was(e); f(e); } : f; }, querySelector: () => null, querySelectorAll: () => [], remove() { this.gone = true; }, setAttribute() {}, focus() {}, appendChild(x) { if (x.id) els[x.id] = x; }, getBoundingClientRect: () => ({ top: 0, bottom: 60, left: 0, right: 300, width: 300, height: 200 }) });
  ['walkRow', 'cardWalks', 'wcOverlay'].forEach(i => { els[i] = mk(i); });
  const layer = () => { const x = { items: [], addTo(m) { m.items ? m.items.push(x) : log.push('layer on'); x.live = true; return x; }, clearLayers() { x.items = []; return x; }, on() { return x; }, remove() { x.live = false; }, getElement: () => null }; return x; };
  class RealDate extends Date { constructor(...q) { super(...(q.length ? q : [now])); } static now() { return +now; } }
  const ctx = {
    Intl, JSON, Math, Date: RealDate, console, URLSearchParams, URL, Promise, setTimeout: f => { f(); return 1; }, clearTimeout() {},
    location: { search, href: 'https://x.test/' + search, pathname: '/', hash: '' }, history: { state: null, replaceState: (_, __, u) => log.push('url ' + u) },
    document: { getElementById: i => els[i] || null, querySelector: () => null, addEventListener(t, f) { (ctx.docOn[t] = ctx.docOn[t] || []).push(f); }, createElement: tag => mk('', new Set()), head: { appendChild(e) { log.push('load ' + (e.src || e.href)); if (fail === 'code' && e.src) return e.onerror(); if (e.src) vm.runInContext(e.src.includes('day-money') ? MONEY() : CODE() + '\nthis.goff = twEnd;', ctx); e.onload(); } }, body: mk('body', bodyCls), activeElement: null, documentElement: mk('html') }, docOn: {},
    window: { innerWidth: 360, innerHeight: 740, addEventListener() {} }, matchMedia: () => ({ matches: false }),
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }, lsStr: k => (k in store ? store[k] : null),
    AbortController, cardDef: () => card, footCache: {}, geoActive: false, geoPos: null, geoLayer: { clearLayers() { log.push('dot off'); } }, renderGeo: () => log.push('dot'), geoSupported: () => geo,
    navigator: { geolocation: { getCurrentPosition: (ok, no) => { log.push('locate'); geoFail ? no({ code: geoFail }) : ok({ coords: { latitude: at[0], longitude: at[1], accuracy: acc } }); } } },
    fetchFoot: async (a, b, asked) => { log.push('SENT ' + a + ' ' + b + ' ' + asked); return way ? way(a, b) : { pts: [a, [41.0090, 28.9779], b], dist: 260 }; },
    fetch: async u => { log.push('fetch ' + u); if (u.includes('frankfurter')) { if (rates !== 'ok') throw new Error('offline'); return { ok: true, json: async () => [{ date: ctx.day || '2027-02-03', base: 'TRY', quote: 'EUR', rate: 0.018 }, { date: '2027-02-03', base: 'TRY', quote: 'KWD', rate: 0.006 }] }; } if (fail === true) throw new Error('offline'); return { ok: true, json: async () => RAW() }; },
    t: k => k, lang, LOCALE: { en: 'en-GB', tr: 'tr-TR', ar: 'ar-u-nu-latn', fr: 'fr-FR' }, svgEsc: v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), BUILD: '1', CITY_ID: city, IS_MOBILE: mobile, unitSystem: 'metric', timeOpts: o => Object.assign({ timeZone: 'Europe/Istanbul', hour12: false }, o),
    distStr: km => km.toFixed(1) + ' km', setInterval() {}, tmShown: () => false, renderTourist() {}, twAsked: null, currentTab: 'active', attractionsOn: false,
    setTab: x => { log.push('setTab ' + x); ctx.currentTab = x; ctx.twOff(true); }, leaveTrip: () => log.push('leaveTrip'), clearRouteFocus() {}, showToast: m => log.push('toast ' + m), switchCity: (id, x) => log.push('city ' + id + ' ' + JSON.stringify(x)),
    openSheet: n => { log.push('sheet ' + n); if (n !== 'walk') ctx.twOff(); }, setDragDetent: (_, d) => log.push('detent ' + d), closeAllPanels() {}, navReconcile() {}, renderOverlay() { log.push('repaint'); }, performance: { now: () => 0 },
    mSheets: { walk: mk('sheet_walk') },
    map: { getCenter: () => ({ lat: 41.05, lng: 29.01 }), getZoom: () => 12, setView: (c, z) => log.push('view ' + c.lat + ',' + c.lng + ' z' + z), fitBounds: () => log.push('fit'), closePopup() {}, on() {}, getPane: () => null, createPane: () => mk('pane'), removeLayer: x => { x.live = false; log.push('layer off'); } },
    L: { layerGroup: layer, polyline: (p, o) => Object.assign(layer(), { p, o }), marker: (p, o) => Object.assign(layer(), { p, o }), divIcon: o => o, svg: o => o, latLngBounds: p => p },
  };
  vm.createContext(ctx);
  vm.runInContext(s.slice(a, b) + '\nthis.W = () => tourWalk;', ctx);
  return { ctx, els, log, store, body: bodyCls, html: () => els.walkPanel.innerHTML, click: (act, stop) => { const el = { getAttribute: k => (k === 'data-wk' ? act : k === 'data-wk-stop' ? stop : null), closest: () => el, hasAttribute: () => true }; ctx.document.activeElement = null; els.walkPanel.on.click({ target: el }); },
    money: (act, value, type = 'click') => { const el = { value, getAttribute: k => (k === 'data-dm' ? act : null), closest: s => (s === '[data-dm]' ? el : null) }; ctx.document.activeElement = null; els.walkPanel.on[type]({ target: el }); } };
}
const settle = () => new Promise(r => setTimeout(r, 8));

test('walk rules: a place with other hours on other days shows those of today, and none on a day its page leaves out', () => {
  const P = pure(), d = DATA(), at = day => P.twStop(d.walks[1].stops.ant, P.twClock(ist(day, '08:30')), d);      // St Anthony's: weekdays from 08:00, Sunday from 09:00, Saturday not listed
  assert.deepStrictEqual([at('2027-02-05').hours.o, at('2027-02-05').opens], ['08:00', false]);
  assert.deepStrictEqual([at('2027-02-07').hours.o, at('2027-02-07').opens], ['09:00', true]);
  assert.deepStrictEqual([at('2027-02-06').hours, at('2027-02-06').shut, at('2027-02-06').opens], [null, false, false], 'hours were made up for Saturday');
  assert.strictEqual(at('2027-03-29').hours, null, 'a page read too long ago');
});

test('walk rules: each walk keeps its own progress, and a record from before there were two is still read', () => {
  const P = pure(), [old, bey] = DATA().walks, day = '2027-02-03', was = JSON.stringify({ walk: 'old-city', route: 'main', day, done: ['hip'], skip: ['blue'] });
  const raw = JSON.stringify(P.twKeep(was, { walk: 'beyoglu', route: 'main', day, done: ['tak'], skip: [], old: false }));
  assert.deepStrictEqual([plain(P.twLoad(raw, bey, day).done), plain(P.twLoad(raw, old, day).done), plain(P.twLoad(raw, old, day).skip)], [['tak'], ['hip'], ['blue']]);
  const again = JSON.parse(JSON.stringify(P.twKeep(raw, Object.assign(P.twLoad(raw, old, day), { done: ['hip', 'cis'] }))));
  assert.strictEqual(again.walk, 'old-city'); assert.deepStrictEqual(again.more.map(x => x.walk), ['beyoglu'], 'a walk is kept twice');
  for (const bad of ['{"walk":"old-city","more":7}', '{"walk":"old-city","more":[null,3,{"walk":5}]}', '[]', '7', null]) assert.deepStrictEqual(plain(P.twLoad(bad, bey, day).done), []);
});

test('walk screen: a stop opens the walk it is on, and opening the other walk swaps them without losing a tick', async () => {
  const w = world(); await w.ctx.openTourWalk(null, 'gal'); await settle();
  assert.strictEqual(w.ctx.W().w.id, 'beyoglu'); assert.match(w.html(), /Beyoğlu and Galata walk/); assert.match(w.html(), /A Genoese tower/, 'the stop asked for is not the open one'); w.click('been');
  const ticked = JSON.parse(w.store.irn_tourwalk).done; assert.strictEqual(ticked.length, 1);
  await w.ctx.openTourWalk(null, 'hag'); await settle(); assert.strictEqual(w.ctx.W().w.id, 'old-city'); assert.ok(w.body.has('walk-on')); assert.match(w.html(), /Hagia Sophia/); w.click('been');
  await w.ctx.openTourWalk('beyoglu'); await settle(); assert.deepStrictEqual(plain(w.ctx.W().p.done), ticked, 'the first walk lost its ticks');
  await w.ctx.openTourWalk('nope'); assert.strictEqual(w.ctx.W().w.id, 'beyoglu');
  const m = world({ now: ist('2027-02-01', '10:00') }); await m.ctx.openTourWalk('beyoglu'); await settle(); m.click('open', 'mev'); assert.match(m.html(), /Closed today|Closed on Monday/i);
});

test('walk screen: a shared stop opens the walk that usually goes there, or stays on the open one, and its tick belongs to one walk', async () => {
  const w = world(); await w.ctx.openTourWalk(null, 'baz'); await settle(); assert.strictEqual(w.ctx.W().w.id, 'bazaars', 'the Old City walk goes to the Grand Bazaar on Tuesdays only');
  assert.match(w.html(), /Grand Bazaar/); assert.match(w.html(), /08:30/); w.click('been');
  assert.deepStrictEqual(plain(DATA().walks.map(x => [x.id, x.right || []])).filter(x => x[1].length), [['bazaars', ['baz', 'spi']]]); assert.match(CODE(), /\(w\.right \|\| \[\]\)\.indexOf\(id\) < 0 \? s\.side : 'right'/, 'on this walk the two names would cover other pins');
  await w.ctx.openTourWalk(null, 'spi'); await settle(); assert.strictEqual(w.ctx.W().w.id, 'bazaars', 'it left the walk that is open'); w.ctx.twClose();
  await w.ctx.openTourWalk(null, 'spi'); await settle(); assert.strictEqual(w.ctx.W().w.id, 'old-city'); assert.deepStrictEqual(plain(w.ctx.W().p.done), []);
  await w.ctx.openTourWalk('bazaars'); await settle(); assert.deepStrictEqual(plain(w.ctx.W().p.done), ['baz']);
});

test('walk screen: on Sunday the bazaars walk offers the way without the Grand Bazaar, and on Friday it warns without naming mosques of another walk', async () => {
  const s = world({ now: ist('2027-02-07', '11:00') }); await s.ctx.openTourWalk('bazaars'); await settle();
  assert.match(s.html(), /Grand Bazaar is closed today/); assert.match(s.html(), /Use the walk without the Grand Bazaar/);
  const f = world({ now: ist('2027-02-05', '11:00') }); await f.ctx.openTourWalk('bazaars'); await settle();
  assert.match(f.html(), /Friday: mosques stop visits/); assert.doesNotMatch(f.html(), /Hagia Sophia|Blue Mosque|is closed today/);
});

test('day total: the walk\'s euro tickets are in it, and a closed museum is not', async () => {
  const P = pure(), d = DATA(), w = d.walks[1], on = day => plain(P.twTickets(d, w, { route: 'main', done: [], skip: [] }, P.twClock(ist(day, '10:00'))));
  assert.deepStrictEqual(on('2027-02-03'), [{ id: 'mev', tl: null, eur: 7 }, { id: 'gal', tl: null, eur: 30 }]);
  assert.deepStrictEqual(on('2027-02-01').map(x => x.id), ['gal'], 'the museum is closed on Monday');
  const s = world(); await s.ctx.openTourWalk('beyoglu'); await settle(); s.money('open'); assert.match(s.html(), /€37/, 'the euro tickets are not in the day total');
});

test('walk screen: opening shows the first stop and the map look; closing gives back the view, the lines and the pins', async () => {
  const w = world(); await w.ctx.openTourWalk(); await settle();
  assert.ok(w.log.includes('fetch transit_data/walks.json?v=1') && w.log.includes('sheet walk') && w.log.includes('leaveTrip'));
  assert.ok(w.body.has('walk-on'));
  assert.match(w.html(), /Hippodrome/); assert.match(w.html(), /Start here/); assert.match(w.html(), /2,250 ₺/);
  w.log.length = 0; w.ctx.twClose();
  assert.ok(!w.body.has('walk-on') && !w.ctx.W().on);
  assert.strictEqual(w.log.filter(x => x === 'setTab active').length, 1, 'the lines were not put back once: ' + w.log.join(' | '));
  assert.ok(w.log.includes('view 41.05,29.01 z12'), 'the view was not put back'); assert.ok(w.log.includes('layer off'));
});

test('walk screen: opening another sheet or another tab ends the walk; progress stays', async () => {
  for (const go of [c => c.openSheet('layers'), c => c.setTab('bus')]) {
    const w = world(); await w.ctx.openTourWalk(); await settle(); w.click('been');
    go(w.ctx);
    assert.ok(!w.body.has('walk-on'), 'the walk stayed on the map');
    assert.ok(w.log.lastIndexOf('sheet walk') < Math.max(w.log.lastIndexOf('sheet null'), w.log.lastIndexOf('sheet layers')), 'its empty panel stayed open');
    assert.deepStrictEqual(JSON.parse(w.store.irn_tourwalk).done, ['hip']);
    assert.strictEqual(w.ctx.currentTab, go.toString().includes('bus') ? 'bus' : 'active');
  }
});

test('walk screen: ticking and skipping move on, are saved, and can be undone', async () => {
  const w = world(); await w.ctx.openTourWalk(); await settle();
  w.click('been'); assert.match(w.html(), /Blue Mosque/); assert.match(w.html(), /about 2[0-9]0 m/);
  w.click('skip'); let p = JSON.parse(w.store.irn_tourwalk);
  assert.deepStrictEqual([p.done, p.skip, p.day], [['hip'], ['blue'], '2027-02-03']);
  assert.match(w.html(), /Skipped/);
  w.click('open', 'blue'); w.click('putback', 'blue'); w.click('open', 'hip'); w.click('notyet', 'hip');
  p = JSON.parse(w.store.irn_tourwalk); assert.deepStrictEqual([p.done, p.skip], [[], []]);
  assert.doesNotMatch(w.html(), /data-wk="again"/, 'nothing ticked, so nothing to start again');
  w.click('been'); w.click('again'); assert.match(w.html(), /Tap again/);
  assert.deepStrictEqual(JSON.parse(w.store.irn_tourwalk).done, ['hip'], 'start again wiped the ticks at the first tap');
  w.click('again'); assert.deepStrictEqual(JSON.parse(w.store.irn_tourwalk).done, []);
});

test('walk screen: Tuesday offers the Tuesday walk and says Topkapı is closed, with a phone in New York', async () => {
  const was = process.env.TZ; process.env.TZ = 'America/New_York';
  try {
    const w = world({ now: ist('2027-02-02', '01:00') }); await w.ctx.openTourWalk(); await settle();
    assert.match(w.html(), /Topkapı Palace is closed today/); assert.match(w.html(), /Use the Tuesday walk/);
    w.click('route', 'tue'); assert.match(w.html(), /Grand Bazaar/); assert.doesNotMatch(w.html(), /Topkapı Palace/);
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

test('walk screen: a price past its date is replaced by "check at the door"', async () => {
  const w = world({ now: ist('2027-04-07', '10:00') }); await w.ctx.openTourWalk(); await settle();
  assert.doesNotMatch(w.html(), /2,250|3,300|09:00/); assert.match(w.html(), /Check at the door/);
});

test('walk screen: a later day asks whether to carry on or start again', async () => {
  const saved = () => ({ irn_tourwalk: JSON.stringify({ walk: 'old-city', route: 'main', day: '2027-02-01', done: ['hip'], skip: [] }) });
  let w = world({ store: saved() }); await w.ctx.openTourWalk(); await settle();
  assert.match(w.html(), /You started this walk on/); w.click('carry'); assert.match(w.html(), /Blue Mosque/); assert.doesNotMatch(w.html(), /You started/);
  assert.deepStrictEqual(JSON.parse(w.store.irn_tourwalk).done, ['hip']);
  w = world({ store: saved() }); await w.ctx.openTourWalk(); await settle(); w.click('fresh'); assert.deepStrictEqual(JSON.parse(w.store.irn_tourwalk).done, []);
});

test('walk screen: with no file and no internet it says so and leaves the map alone', async () => {
  for (const fail of [true, 'code']) {
  const w = world({ fail }); await w.ctx.openTourWalk(); await settle();
  assert.ok(w.log.some(x => x === 'toast walkFail')); assert.ok(!w.body.has('walk-on')); assert.ok(!w.log.some(x => /^(sheet|fit|setTab)/.test(x)), w.log.join(' | '));
  }
  const w = world(); await Promise.all([w.ctx.openTourWalk(), w.ctx.openTourWalk()]); await settle();
  assert.strictEqual(w.log.filter(x => x.startsWith('load transit_data/walk.js')).length, 1, 'two quick taps ran the code twice'); assert.ok(w.body.has('walk-on'));
});

test('walk screen: a link opens it past the picker and the welcome, from any city, once', async () => {
  const link = (search, city) => { const w = world({ search, city }), m = /function navStartUrl\([\s\S]*?\n\}/.exec(APP()); assert.ok(m, 'navStartUrl'); vm.runInContext(m[0] + ';this.start = navStartUrl', w.ctx); const r = w.ctx.start(w.ctx.location.href, w.ctx.CITY_ID); w.ctx.twAsked = r.walk; w.url = r.url; return w; };
  let w = link('?city=istanbul&walk=old-city'); w.els.wcOverlay.classList.add('show'); w.ctx.twFromLink(); await settle();
  assert.ok(w.body.has('walk-on')); assert.ok(!w.els.wcOverlay.classList.contains('show'));
  assert.strictEqual(w.url, 'https://x.test/?city=istanbul', 'a reload would open it again');
  assert.strictEqual(link('?walk=old-city&fav=x#adv=1').url, 'https://x.test/?fav=x&city=istanbul#adv=1', 'the first-run picker stays away because the city is in the address');
  assert.strictEqual(link('?city=istanbul').url, '', 'any other start keeps its address');
  /* the step Back returns to is made before anything can open on top of it: only an address cleaned there stays clean */
  assert.match(APP(), /history\.replaceState\(\{ irnNav:true, d:0 \}, '', start\.url\)/);
  w = link('?walk=old-city', 'izmir'); w.ctx.twFromLink(); await settle();
  assert.ok(w.log.some(x => x.startsWith('city istanbul {"walk":"old-city"}')));
  w = link('?walk=beyoglu'); w.ctx.twFromLink(); await settle(); assert.strictEqual(w.ctx.W().w && w.ctx.W().w.id, 'beyoglu', 'a link to the second walk does not open it');
  assert.deepStrictEqual(JSON.parse(/if\((\[[^\]]+\])\.indexOf\(id\)/.exec(APP())[1].replace(/'/g, '"')), DATA().walks.map(x => x.id), 'a walk has no link');
  w = link('?walk=nope'); w.ctx.twFromLink(); await settle(); assert.ok(!w.body.has('walk-on'));
});

test('walk screen: only İstanbul has the Walks row, and only the sights on the walk have "Walk here"', () => {
  assert.ok(world({ city: 'izmir' }).els.cardWalks.gone); assert.ok(!world().els.cardWalks.gone);
  const m = /function attrPopup\(a,i\)\{[\s\S]*?\n\}/.exec(APP()), c = { t: k => k, svgEsc: String, ATTR_CAT: {}, TW_AT: { 'Hagia Sophia': 'hag' }, WALK: 80, CITY_ID: 'istanbul' }; vm.createContext(c); vm.runInContext(m[0] + ';this.f=attrPopup', c);
  assert.match(c.f({ name: 'Hagia Sophia' }, 3), /data-walk-at="hag"/); assert.doesNotMatch(c.f({ name: 'x' }, 3), /data-walk-at/);
});

test('walk screen: the panel reads in every language, with nothing left in English and no hole unfilled', async () => {
  for (const lang of LANGS) for (const now of [ist('2027-02-02', '16:30'), ist('2027-02-05', '08:00'), ist('2027-01-01', '18:30'), ist('2028-02-01', '10:00')]) for (const walk of DATA().walks) {
    const w = world({ lang, now }); await w.ctx.openTourWalk(walk.id); await settle();
    for (const k of Object.keys(walk.stops)) w.click('open', k);
    assert.doesNotMatch(w.html(), /\{[a-z]\}|undefined|NaN|\[object/, lang + ' ' + now.toISOString());
    if (lang !== 'en') assert.doesNotMatch(w.html(), /Check at the door|Closed|Ticket|I've been/, lang);
  }
});

/* ------------------------------------------------------------------ V6.4: the day total and the way back ---- */
test('day rules: the tickets are the stops they keep; a skipped or closed one is out, an unconfirmed price is named', () => {
  const P = pure(), d = DATA(), w = d.walks[0], on = (day, p) => plain(P.twTickets(d, w, Object.assign({ route: 'main', done: [], skip: [] }, p), P.twClock(ist(day, '10:00')))).map(x => x.id + ' ' + x.tl);
  assert.deepStrictEqual(on('2027-02-03'), ['cis 2250', 'hag null', 'top 3300']);
  assert.deepStrictEqual(on('2027-02-03', { skip: ['top', 'hag'] }), ['cis 2250']);
  assert.deepStrictEqual(on('2027-02-03', { done: ['cis'] }), ['cis 2250', 'hag null', 'top 3300'], 'a visited stop was paid for');
  assert.deepStrictEqual(on('2027-02-02'), ['cis 2250', 'hag null'], 'Topkapı is closed on Tuesday');
  assert.deepStrictEqual(on('2027-02-02', { done: ['top'] }), ['cis 2250', 'hag null', 'top 3300']);
  assert.deepStrictEqual(on('2027-04-07'), ['cis null', 'hag null', 'top null'], 'a price past its date was added up');
});

test('way rules: nothing is asked for when the visitor is too far, badly located, at the stop or on the route', () => {
  const P = pure(), w = DATA().walks[0], leg = w.legs['cis-hag'].p, hag = w.stops.hag.at, mid = leg[Math.floor(leg.length / 2)];
  const north = (at, m) => [at[0] + m / 111195, at[1]];
  assert.strictEqual(P.twWhere([41.05, 29.03], 20, hag, leg), 'far');
  assert.strictEqual(P.twWhere([39.92, 32.85], 2000, hag, leg), 'far', 'in Ankara, even badly located');
  for (const bad of [61, 3000, undefined, NaN]) assert.strictEqual(P.twWhere(north(hag, 200), bad, hag, leg), 'weak', String(bad));
  assert.strictEqual(P.twWhere(north(hag, 39), 20, hag, leg), 'at');
  assert.strictEqual(P.twWhere(mid, 15, hag, leg), 'on');
  assert.strictEqual(P.twWhere(mid, 50, hag, leg), null, 'too weak to say they are on it');
  assert.strictEqual(P.twWhere(north(hag, 200), 20, hag, leg), null);
  assert.strictEqual(P.twWhere(north(hag, 200), 20, hag, null), null, 'the way to the first stop: there is no line yet');
});

test('way rules: how far until the way meets the route', () => {
  const P = pure(), line = [[41.0100, 28.9700], [41.0100, 28.9800]], from = [41.0118, 28.9750];
  assert.ok(Math.abs(P.twOff2(from, line) - 200) < 2);
  assert.ok(Math.abs(P.twOff2([41.0100, 28.9820], line) - 168) < 3, 'past its end');
  const j = P.twJoin([from, [41.0100, 28.9750], [41.0100, 28.9790]], line); assert.ok(j > 180 && j < 195, 'joined after ' + j);
  assert.strictEqual(P.twJoin([from, [41.0118, 28.9790]], line), null);
});

test('day screen: the total, the rides and the food add up, and are kept', async () => {
  const w = world(); await w.ctx.openTourWalk(); await settle();
  assert.match(w.html(), /5,642\.40 ₺/); assert.match(w.html(), /no confirmed price: Hagia Sophia/);
  assert.doesNotMatch(w.html(), /data-dm="food"/, 'it starts folded');
  w.money('open'); w.money('more'); assert.match(w.html(), /5,688\.60 ₺/);
  w.money('food', '1.250', 'input'); w.money('less'); assert.match(w.html(), /6,892\.40 ₺/);
  w.click('open', 'top'); w.click('skip', 'top'); assert.match(w.html(), /3,592\.40 ₺/, 'the skipped ticket stayed in');
  assert.deepStrictEqual(JSON.parse(w.store.irn_daymoney), { rides: 2, food: 1250, cur: '' });
  assert.ok(!w.log.some(x => x.includes('frankfurter')), 'rates were fetched without a currency');
  const free = world({ card: { base: 0, unlimited: true, label: 'Mavi Kart' } }); await free.ctx.openTourWalk(); await settle(); free.money('open');
  assert.match(free.html(), /5,550 ₺/); assert.match(free.html(), /Covered by Mavi Kart/);
});

test('day screen: another currency is asked for once a day, with the same request for everyone, and carries its date', async () => {
  const w = world(); await w.ctx.openTourWalk(); await settle(); w.money('open'); assert.ok(!w.log.some(x => x.includes('frankfurter')));
  w.money('cur', 'EUR', 'change'); await settle();
  assert.match(w.html(), /≈ €102/); assert.match(w.html(), /Reference rate of 3 Feb 2027/);
  w.money('cur', 'KWD', 'change'); await settle(); w.money('open'); w.money('open'); await settle();
  const asked = w.log.filter(x => x.includes('frankfurter')); assert.strictEqual(asked.length, 1);
  assert.ok(DATA().money.currencies.every(c => asked[0].includes(c)) && !/5642|46/.test(asked[0]));
  assert.match(w.html(), /KWD.34/);
});

test('day screen: no internet: the last rate with its date, an old one not at all, and ₺ always', async () => {
  const saved = on => ({ irn_daymoney: '{"rides":2,"food":null,"cur":"EUR"}', irn_rates: JSON.stringify({ got: on, r: { EUR: [0.018, on] } }) });
  let w = world({ rates: 'off', store: saved('2027-01-20') }); await w.ctx.openTourWalk(); await settle(); w.money('open'); await settle();
  assert.match(w.html(), /≈ €102/); assert.match(w.html(), /20 Jan 2027/);
  w = world({ rates: 'off', store: saved('2026-12-20') }); await w.ctx.openTourWalk(); await settle(); w.money('open'); await settle();
  assert.doesNotMatch(w.html(), /≈/); assert.match(w.html(), /No recent exchange rate/); assert.match(w.html(), /5,642\.40 ₺/);
  for (const broken of ['{oops', 'null', '7', '{"r":{"EUR":"x"}}', '{"r":{"EUR":[-1,"2027-02-03"]}}']) {
    w = world({ rates: 'off', store: { irn_daymoney: '{"rides":-4,"food":"x","cur":"EUR"}', irn_rates: broken } }); await w.ctx.openTourWalk(); await settle(); w.money('open'); await settle();
    assert.match(w.html(), /5,642\.40 ₺/, broken); assert.doesNotMatch(w.html(), /NaN|≈/, broken);
  }
});

test('way screen: the location is asked for and sent only after they are told and agree; the way is then drawn', async () => {
  const w = world({ store: { irn_tourwalk: JSON.stringify({ walk: 'old-city', route: 'main', day: '2027-02-03', done: ['hip', 'blue', 'cis'], skip: [] }) }, at: [41.0098, 28.9779] });
  await w.ctx.openTourWalk(); await settle(); w.click('back'); await settle();
  assert.match(w.html(), /Your location goes to a routing service/); assert.ok(!w.log.some(x => /^(locate|SENT)/.test(x)), 'before they agreed');
  w.click('backoff'); await settle(); assert.ok(!w.log.some(x => /^(locate|SENT)/.test(x)));
  w.click('back'); w.click('backgo'); await settle();
  assert.deepStrictEqual(w.log.filter(x => /^SENT/.test(x)), ['SENT 41.0098,28.9779 41.00842,28.98085 true']);
  assert.match(w.html(), /Hagia Sophia: 260 m on foot/); assert.match(w.html(), /fixthemap/); assert.match(w.html(), /OpenStreetMap contributors/);
  w.click('been'); assert.doesNotMatch(w.html(), /on foot, along/, 'the way to the last stop stayed');
  w.ctx.twClose(); assert.ok(w.log.includes('dot off')); assert.strictEqual(w.ctx.geoPos, null, 'the location was kept');
});

test('way screen: every way it can fail says so, and sends nothing it need not', async () => {
  const day = { irn_tourwalk: JSON.stringify({ walk: 'old-city', route: 'main', day: '2027-02-03', done: ['hip', 'blue', 'cis'], skip: [] }) };
  const run = async o => { const w = world(Object.assign({ store: Object.assign({}, day) }, o)); await w.ctx.openTourWalk(); await settle(); w.click('back'); w.click('backgo'); await settle(); return [w.html(), w.log.filter(x => /^SENT/.test(x)).length, w]; };
  for (const [o, says, sent] of [
    [{ geo: false }, /could not find your location/, 0], [{ geoFail: 1 }, /does not let this app/, 0], [{ geoFail: 3 }, /could not find your location/, 0],
    [{ acc: 900 }, /only knows where you are to about/, 0], [{ at: [41.05, 29.03] }, /too far away to walk/, 0], [{ at: [41.00842, 28.9809] }, /already close to this stop/, 0],
    [{ way: () => null }, /could not be loaded/, 1], [{ way: (a, b) => ({ pts: [[a[0] + .002, a[1]], b], dist: 300 }) }, /no footpath close to you/, 1]]) {
    const [html, n] = await run(o); assert.match(html, says, JSON.stringify(o)); assert.strictEqual(n, sent, says + ' sent ' + n); assert.match(html, /google\.com\/maps\/dir\/\?api=1&amp;destination=41\.00842%2C28\.98085/);
  }
  const [, , w] = await run({ way: () => null }); w.ctx.footCache.x = null; w.ctx.footCache.y = { dist: 1 }; w.click('backgo'); await settle();
  assert.deepStrictEqual(Object.keys(w.ctx.footCache), ['y'], 'a failed try would answer the next one');
});

test('way screen: an answer that comes after they moved on is dropped', async () => {
  let ok; const w = world({ way: () => new Promise(r => { ok = r; }) }); w.ctx.setTimeout = () => 1; await w.ctx.openTourWalk(); await settle(); w.click('back'); w.click('backgo'); await settle();
  assert.match(w.html(), /Finding you/); w.click('been'); ok({ pts: [[41, 28.97], [41.006, 28.9754]], dist: 700 }); await settle();
  assert.doesNotMatch(w.html(), /on foot, along/); assert.strictEqual(w.ctx.W().way, null);
});

test('day and way: every language is complete on every one of their screens', async () => {
  for (const lang of LANGS) for (const o of [{}, { acc: 900 }, { at: [41.05, 29.03] }, { geoFail: 1 }, { geoFail: 2 }, { way: () => null }]) {
    const w = world(Object.assign({ lang, store: { irn_daymoney: '{"rides":3,"food":90,"cur":"EUR"}' } }, o)); await w.ctx.openTourWalk(); await settle();
    w.money('open'); w.click('back'); const ask = w.html(); w.click('backgo'); const wait = w.html(); await settle();
    for (const h of [ask, wait, w.html()]) { assert.doesNotMatch(h, /\{[a-z]\}|undefined|NaN|\[object/, lang + JSON.stringify(o)); if (lang !== 'en') assert.doesNotMatch(h, /Your day|Rides|routing service|Try again|Not now|Reference rate/, lang); }
  }
});

test('walk wiring: the sheet, Back, the tab switch, the map labels and the storage list all know about it', () => {
  const s = APP(), fn = n => { const m = new RegExp('function ' + n + '\\([\\s\\S]*?\\n\\}').exec(s); assert.ok(m, n); return m[0]; };
  assert.match(fn('openSheet'), /name\s*!==\s*'walk'\)\s*twOff\(\)/);
  assert.ok(s.length && !s.includes('function twPaint'), 'the walk is back in the start page');
  assert.match(fn('setTab'), /twOff\(true\)/);
  assert.match(fn('renderOverlay'), /twShown\(\)/);
  assert.match(fn('setupMobile'), /mSheets\.walk\s*=\s*mkSheet\('walk'\)/);
  assert.match(s, /\{ id:'walk',\s*open:\(\) => !IS_MOBILE && twShown\(\),\s*close:\(\) => twClose\(\) \}/);
  assert.match(H.read('transit_data/legal-content.cjs'), /key: 'irn_tourwalk'/);
  const pages = fs.readdirSync(path.join(__dirname, '../../legal')).filter(f => /irn_favplaces/.test(H.read('legal/' + f)));
  assert.ok(pages.length, 'no legal page lists what is stored');
  for (const f of pages) assert.match(H.read('legal/' + f), /irn_tourwalk/, f);
  /* Leaflet names a pane's class after the pane without the word Pane */
  const css = H.read('transit_data/walk.css'), panes = [...(s + CODE()).matchAll(/createPane\('(\w+)'\)/g)].map(m => 'leaflet-' + m[1].replace('Pane', '') + '-pane').concat('leaflet-vecLabel-pane', 'leaflet-tile-pane', 'leaflet-overlay-pane', 'leaflet-marker-pane');
  for (const m of css.matchAll(/body\.walk-on \.(leaflet-[\w-]+)/g)) assert.ok(panes.includes(m[1]), m[1] + ' is no pane on this map');
});

test('walk wiring: none of its names is already taken in the app (one page, one scope: a second function of the same name replaces the first)', () => {
  const s = APP(), a = s.indexOf('/* ==WALK-START== */'), b = s.indexOf('/* ==WALK-END== */'), rest = s.slice(0, a) + s.slice(b);
  const mine = [...(s.slice(a, b) + '\n' + CODE() + '\n' + MONEY()).matchAll(/^(?:async )?(?:function|const|let|var) (\w+)/gm)].map(m => m[1]);
  assert.ok(mine.length > 20); assert.strictEqual(new Set(mine).size, mine.length, 'a name is used twice');
  for (const n of mine) assert.ok(!new RegExp('^\\s*(?:async )?(?:function|const|let|var) ' + n + '\\b', 'm').test(rest), n + ' already exists');
  assert.ok(!/'irn_tour(?!ist')/.test(rest), 'the storage key is used elsewhere');
});

test('walk wiring: the app asks about the walk while it starts, before this file has run', () => {
  const s = APP(), a = s.indexOf('/* ==WALK-START== */'), b = s.indexOf('/* ==WALK-END== */');
  const c = { out: [] }; vm.createContext(c);
  try { vm.runInContext("'use strict'; twOff(true); twOff(); out.push(twShown()); throw 'enough';\n" + s.slice(a, b), c); } catch (e) { assert.strictEqual(e, 'enough', String(e)); }
  assert.deepStrictEqual(plain(c.out), [false]);
});

test('bottom bar: in Arabic the marker counts from the right, like the buttons', () => {
  const css = H.html();
  assert.match(css, /\[dir="rtl"\] \.mnav-ind\{left:auto;right:6px;\}/);
  for (const n of [1, 2, 3]) assert.ok(css.includes('[dir="rtl"] .mnav[data-on="' + n + '"] .mnav-ind{transform:translateX(-' + n + '00%);}'), 'button ' + n);
});
