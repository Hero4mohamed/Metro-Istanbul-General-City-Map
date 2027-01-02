'use strict';
/* V6.5: Tourist mode (tourist.json, tourist.js, tourist.css and src/22j-tourist.js). It fails a visitor if a fact on it has no official page or
 * is too old, if it sends them to a closed place, or if switching it off does not give the normal map back. The walk inside it: walk.test.cjs. */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const lf = s => s.replace(/\r\n/g, '\n');
const APP = () => lf(H.appScript()), CODE = () => lf(H.read('transit_data/tourist.js')), CSS = () => H.read('transit_data/tourist.css');
const D = H.json('tourist.json'), B = H.json('boats.json'), W = H.json('walks.json'), SIGHTS = H.json('attractions.json'), CITY = H.json('city-istanbul.json').city;
const LANGS = ['en', 'tr', 'ar', 'fr'], plain = v => JSON.parse(JSON.stringify(v)), day = 864e5;
const ist = (d, t) => new Date(d + 'T' + t + ':00+03:00');
const OFFICIAL = /^https:\/\/([a-z0-9-]+\.)*(gov\.tr|bel\.tr|ibb\.istanbul)\/|^https:\/\/visit\.istanbul\/|^https:\/\/www\.istanbulmodern\.org\/|^https:\/\/miniaturk\.com\.tr\/|^https:\/\/www\.panoramikmuze\.com\/|^https:\/\/www\.zorlucenter\.com\.tr\//;
const eachText = (o, f, path = '') => { if (o && typeof o === 'object') { if ('en' in o && 'tr' in o && typeof o.en === 'string') f(o, path); else for (const k in o) eachText(o[k], f, path + '/' + k); } };

/* ---- the data ---- */
test('tourist data: every sight on the map is a place in one of the six areas, and every kind finds something', () => {
  const ps = Object.values(D.places);
  assert.deepStrictEqual(ps.map(p => p.sight).sort(), SIGHTS.map(a => a.name).sort());
  for (const p of ps) { assert.ok(D.areas.some(a => a.id === p.area), p.sight); assert.ok(p.kinds.length && p.kinds.every(k => D.kinds.some(x => x.id === k)), p.sight); }
  assert.strictEqual(D.areas.length, 6); assert.strictEqual(D.areas.filter(a => !a.at).map(a => a.id).join(), 'out');
  for (const k of D.kinds) assert.ok(ps.filter(p => p.kinds.includes(k.id)).length >= 3, k.id);
});

test('tourist data: a price, an hour or a closed day names an official page, the day it was read, and runs out 90 days later', () => {
  const facts = [];
  for (const [id, p] of Object.entries(D.places)) {
    for (const k of ['price', 'hours', 'closed']) if (p[k]) facts.push([id + '.' + k, p[k]]);
    if (p.about) assert.match(p.about, OFFICIAL, id);
    if (p.shutDays || p.shutHol) assert.ok(p.hours || p.closed, id + ': who says it is closed?');
    if (p.price) assert.ok((p.price.tl > 0) !== (p.price.eur > 0), id + ': lira or euros, as the page gives it');
    if (p.hours) assert.ok(/^\d\d:\d\d$/.test(p.hours.o) && /^\d\d:\d\d$/.test(p.hours.c) && p.hours.o < p.hours.c, id);
  }
  D.sos.forEach(s => facts.push([s.n, s]));
  assert.ok(facts.length >= 16);                                   // Galata Tower's two moved to walks.json in V6.6
  for (const [n, f] of facts) { assert.match(f.src, OFFICIAL, n); assert.ok(f.on <= '2026-12-24' || f.on > '2026-12-24' && f.on <= new Date().toISOString().slice(0, 10), n); assert.strictEqual((Date.parse(f.by) - Date.parse(f.on)) / day, 90, n); }
});

test('tourist data: the places on the walk keep their facts in one file only', () => {
  const on = Object.entries(D.places).filter(([, p]) => p.walk);
  assert.deepStrictEqual(on.map(([, p]) => p.walk).sort(), [...new Set(W.walks.flatMap(w => Object.keys(w.stops)))].sort());
  for (const [id, p] of on) assert.deepStrictEqual(Object.keys(p).sort(), ['area', 'kinds', 'sight', 'walk'], id);
});

test('tourist data: every word is there in four languages, and nothing is called free', () => {
  let n = 0; eachText(D, (o, at) => { n++; for (const l of LANGS) assert.ok(typeof o[l] === 'string' && o[l].trim(), at + ' ' + l); assert.match(o.ar, /[\u0600-\u06ff]|Miniatürk|İstanbul Modern|Zorlu/, at); });
  assert.ok(n > 60);
  const keys = Object.keys(D.ui.en);
  for (const l of LANGS) { assert.deepStrictEqual(Object.keys(D.ui[l]), keys); for (const k of keys) assert.deepStrictEqual((D.ui[l][k].match(/\{\w\}/g) || []).sort(), (D.ui.en[k].match(/\{\w\}/g) || []).sort(), l + ' ' + k); }
  for (const p of Object.values(D.places)) if (p.text) for (const [l, bad] of [['en', /\bfree\b|no charge/i], ['tr', /ücretsiz|bedava/i], ['ar', /مجان/], ['fr', /gratuit/i]]) assert.doesNotMatch(p.text[l] + (p.kind ? p.kind[l] : ''), bad, p.sight);
});

test('tourist data: the lines shown are open lines of the map, and a place far from all of them says how to get there', () => {
  const by = Object.fromEntries(CITY.lines.map(l => [l.ref, l]));
  for (const r of D.lines) assert.ok(by[r] && !by[r].phase && by[r].stations.length, r);
  const m = (a, b) => Math.hypot((a.lat - b.lat) * 111195, (a.lng - b.lng) * 111195 * .7547), stops = D.lines.flatMap(r => by[r].stations);
  for (const [id, p] of Object.entries(D.places)) { const s = SIGHTS.find(a => a.name === p.sight), d = Math.min(...stops.map(x => m(s, x))); if (d >= 890) assert.ok(p.reach, id + ' is ' + Math.round(d) + ' m from the nearest stop shown and does not say how to reach it'); }
});

test('tourist data: white numbers read on every area colour', () => {
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  for (const a of D.areas) assert.ok(1.05 / (lum(a.color) + .05) >= 4.5, a.id);
});

test('tourist: its three files are kept for offline use and asked for by build', () => {
  const pre = H.bootFiles().precache, re = new RegExp(/const BOOT_FILE = \/(.+)\/;/.exec(H.read('sw.js'))[1]);
  for (const f of ['json', 'js', 'css']) { assert.ok(pre.includes('transit_data/tourist.' + f), f); assert.ok(re.test('/x/transit_data/tourist.' + f), f); }
  for (const f of ['boats.json', 'boat-trips.js']) { assert.ok(pre.includes('transit_data/' + f), f); assert.ok(re.test('/x/transit_data/' + f), f); }      // V6.8
  assert.ok(!re.test('/x/transit_data/touristxjs'));
});

/* ---- the rules ---- */
const RULES = () => { const s = CODE(), c = {}; vm.createContext(c); vm.runInContext(s.slice(s.indexOf('/* ==TOUR-PURE-START== */'), s.indexOf('/* ==TOUR-PURE-END== */')) + '\nthis.f = { tmPlus, tmOn, tmSaved, tmList, tmBest };', c); return c.f; };

test('tourist rules: My day that is broken, foreign or in the past starts again without losing the good part', () => {
  const R = RULES(), s = (raw, today = '2027-02-03') => plain(R.tmSaved(raw, D.places, today));
  for (const bad of [null, '', '7', 'null', '[]', '{', '{"ids":7,"day":3}']) assert.deepStrictEqual(s(bad), { day: '2027-02-03', ids: [] }, String(bad));
  assert.deepStrictEqual(s('{"day":"2027-02-05","ids":["gal","gal","nope","__proto__",4,"dol"]}'), { day: '2027-02-05', ids: ['gal', 'dol'] });
  assert.strictEqual(s('{"day":"2027-02-02","ids":["gal"]}').day, '2027-02-03'); assert.strictEqual(s('{"day":"2027-02-10"}').day, '2027-02-03', 'a day over a week away');
});

test('tourist rules: the kinds add up, areas with nothing left are not listed', () => {
  const R = RULES(), n = k => R.tmList(D, k).reduce((s, x) => s + x.ids.length, 0);
  assert.strictEqual(n([]), 40); assert.ok(n(['mosque']) < n(['mosque', 'park'])); assert.ok(R.tmList(D, ['mosque']).every(x => x.ids.length)); assert.ok(!R.tmList(D, ['mosque']).some(x => x.a.id === 'out'));
});

/* ---- the screens: the page part, the walk's files and the mode, on a page that is not there ---- */
function world({ mobile = true, store = {}, lang = 'en', city = 'istanbul', now = ist('2027-02-03', '10:00'), asked = null, fail = '', welcomed = true } = {}) {
  const s = APP(), cut = n => s.slice(s.indexOf('/* ==' + n + '-START== */'), s.indexOf('/* ==' + n + '-END== */')), log = [], els = {}, body = new Set(), on = new Set(), fns = {};
  if (welcomed) store.irn_welcomed = '1';
  const mk = (id, cls = new Set()) => ({ id, innerHTML: '', textContent: '', hidden: false, scrollTop: 0, offsetHeight: 200, style: {}, dataset: {}, attrs: {}, on: {}, kids: [],
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, v) => ((v === undefined ? !cls.has(c) : v) ? cls.add(c) : cls.delete(c)) },
    addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); }, click() { (this.on.click || []).forEach(f => f({ target: this })); }, setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') { this.id = v; els[v] = this; } }, getAttribute(k) { return this.attrs[k] ?? null; }, hasAttribute(k) { return k in this.attrs; },
    querySelector: () => null, querySelectorAll: () => [], contains: () => false, remove() { this.gone = true; }, focus() {}, append() {}, appendChild(e) { this.kids.push(e); if (e.id) els[e.id] = e; }, getBoundingClientRect: () => ({ bottom: 100 }), scrollIntoView() {} });
  ['walkRow', 'cardWalks', 'wcOverlay', 'tourBtn', 'tourRow', 'swTourist', 'wcAsk', 'wcGo', 'wcTour'].forEach(i => { els[i] = mk(i); });
  if (!welcomed) els.wcOverlay.classList.add('show');
  const layer = name => { const x = { name, items: [], addTo(m) { if (m.items) m.items.push(x); else on.add(x); return x; }, clearLayers() { x.items = []; return x; }, on(t, f) { x.tap = f; return x; }, remove() { on.delete(x); return x; }, setStyle() { return x; }, setLatLngs() { return x; }, setIcon() { return x; } }; return x; };
  const refs = CITY.lines.filter(l => !l.phase && l.stations.length), lineLayers = Object.fromEntries(refs.map(l => [l.ref, { on: true, group: layer(l.ref) }])), st = new Map();
  refs.forEach(l => l.stations.forEach(x => { const k = x.name + x.lat.toFixed(3); if (!st.has(k)) st.set(k, { name: x.name, lat: x.lat, lng: x.lng, lines: new Set() }); st.get(k).lines.add(l.ref); }));
  class RealDate extends Date { constructor(...q) { super(...(q.length ? q : [now])); } static now() { return +now; } }
  const stationGroup = layer('stations'), ghostGroup = layer('ghost');
  const ctx = {
    Intl, JSON, Math, Date: RealDate, console, URL, URLSearchParams, Promise, setTimeout: () => 1, clearTimeout() {}, setInterval() {}, AbortController, isFinite, parseFloat,
    location: { search: '', href: 'https://x.test/', pathname: '/', hash: '' }, history: { replaceState() {} }, window: { innerWidth: 360, innerHeight: 740, addEventListener() {} }, matchMedia: () => ({ matches: false }), performance: { now: () => 0 }, requestAnimationFrame: () => 1,
    document: { getElementById: i => els[i] || null, querySelector: () => null, addEventListener() {}, activeElement: null, documentElement: { style: { setProperty() {} } }, createElement: () => mk(''),
      body: { appendChild(e) { if (e.id) els[e.id] = e; }, classList: { add: c => body.add(c), remove: (...c) => c.forEach(x => body.delete(x)), contains: c => body.has(c), toggle: (c, v) => ((v === undefined ? !body.has(c) : v) ? body.add(c) : body.delete(c)) } },
      head: { appendChild(e) { const u = e.src || e.href; log.push('load ' + u); if (fail === 'code') return e.onerror(); if (e.src) vm.runInContext(H.read(e.src.split('?')[0]), ctx); e.onload(); } } },
    fetch: async u => { log.push('fetch ' + u); if (fail === 'net') throw new Error('offline'); return { ok: true, json: async () => plain(/tourist/.test(u) ? D : /boats/.test(u) ? B : W) }; },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } }, lsStr: k => store[k] ?? null, t: k => k, lang, lineNotices: () => [], ferryGeneralNotices: () => [], LOCALE: { en: 'en-GB', tr: 'tr-TR', ar: 'ar-u-nu-latn', fr: 'fr-FR' },
    svgEsc: v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), distStr: km => km.toFixed(1) + ' km', BUILD: '1', CITY_ID: city, IS_MOBILE: mobile, twAsked: null, modeAsked: asked, currentTab: 'active', focusRefs: null, attractionsOn: false, goState: null,
    showToast: m => log.push('toast ' + m), switchCity: (id, x) => log.push('city ' + id + ' ' + JSON.stringify(x)), leaveTrip() { log.push('leaveTrip'); if (ctx.focusRefs) { ctx.focusRefs = null; ctx.setTab('active'); } }, clearRouteFocus() {}, closeAllPanels() {}, navReconcile() {}, renderOverlay() {}, applyZoomStyling() {}, renderDisruptionMarkers() {}, toggleAttractions() {},
    setDragDetent() {}, dragHeights: () => ({ low: 340, high: 600 }), setPlannerTab: m => log.push('tab ' + m), openPlannerCard: () => log.push('card'), setPoint: (w, p) => log.push('point ' + w + ' ' + p.name), goToAttraction: i => { log.push('to ' + SIGHTS[i].name); ctx.focusRefs = ['T1']; ctx.tmSync(); }, setFareCard: v => { ctx.fareCard = v; },
    mSheets: { walk: mk('sheet_walk') }, mkSheet: n => mk('sheet_' + n), openSheet: n => { log.push('sheet ' + n); if (n !== 'walk') ctx.twOff(); if (ctx.tmShown()) ctx.tmBar(n); },
    /* what setTab() in 15-ui-wiring.js does with the layers of the Map tab */
    setTab: x => { ctx.currentTab = x; ctx.twOff(true); on.clear(); if (x === 'active') { refs.forEach(l => on.add(lineLayers[l.ref].group)); on.add(stationGroup); } ctx.tmSync(); },
    ATTRACTIONS: SIGHTS, FARE: { base: 46.2, cards: { anonim: { base: 46.2 }, bank: { base: 66 } } }, fareCard: 'tam', cardDef: () => ({ base: 46.2 }), AIRPORTS: { IST: { label: 'İstanbul (IST)', name: 'IST', lat: 41.25, lng: 28.74 }, SAW: { label: 'SAW', name: 'SAW', lat: 40.9, lng: 29.3 } },
    stationList: [...st.values()], stationGroup, ghostGroup, lineLayers, liveLines: refs, STOP_MIN_ZOOM: 12, STATION_MIN_ZOOM: 12, footCache: {}, geoActive: false, geoPos: null, geoLayer: layer('geo'), renderGeo() {}, geoSupported: () => true, fetchFoot: async () => null, navigator: {}, timeOpts: o => Object.assign({ timeZone: 'Europe/Istanbul', hour12: false }, o), unitSystem: 'metric',
    stationMarkersArr: [...st.values()].map(x => ({ m: Object.assign(layer(x.name), { refs: x.lines }), refs: x.lines, group: stationGroup })),
    map: { z: 11, getZoom() { return this.z; }, getCenter: () => ({ lat: 41, lng: 29 }), hasLayer: x => on.has(x), removeLayer: x => on.delete(x), addLayer: x => on.add(x), createPane: () => ({ style: {} }), getPane: () => null, on(t, f) { fns[t] = f; }, off() {}, closePopup() {}, setView() {}, fitBounds: () => log.push('fit'), getBounds: () => ({ getWest: () => 28.9, getEast: () => 29.1, getNorth: () => 41.1, getSouth: () => 41 }) },
    L: { layerGroup: () => layer('group'), polyline: () => layer('line'), marker: (p, o) => Object.assign(layer('pin'), { p, o }), divIcon: o => o, svg: o => o, latLngBounds: p => p },
  };
  vm.createContext(ctx);
  vm.runInContext(cut('WALK') + '\n' + cut('TOUR') + '\nthis.T = () => tourist; this.W = () => tourWalk;', ctx);
  const tap = (box, attrs) => { const el = { getAttribute: k => attrs[k] ?? null, hasAttribute: k => k in attrs, closest: q => (Object.keys(attrs).some(k => q.includes('[' + k + ']')) ? el : null) }; (els[box].on.click || []).forEach(f => f({ target: el })); };
  return { ctx, els, log, store, body, on, lineLayers, stationGroup, ghostGroup, html: () => els.tourPanel.innerHTML, nav: () => els.tourNav, zoom: z => { ctx.map.z = z; fns.zoomend(); },
    tab: k => tap(mobile ? 'tourNav' : 'tourPanel', { 'data-tm-tab': k }), act: (a, id) => tap('tourPanel', { 'data-tm': a, ...(id ? { 'data-tm-id': id } : {}) }), walkAct: (a, id) => tap('walkPanel', { 'data-tm': a, 'data-tm-id': id }) };
}
const settle = () => new Promise(r => setTimeout(r, 10));
const open = async o => { const w = world(o); w.els.tourBtn.click(); await settle(); assert.ok(w.ctx.tmShown(), 'the mode did not open: ' + w.log.join(' | ')); return w; };

test('tourist screen: the button switches it on and off, and off gives the whole map back', async () => {
  const w = await open(); assert.ok(w.body.has('tm-on')); assert.strictEqual(w.els.tourBtn.attrs['aria-pressed'], 'true'); assert.strictEqual(w.els.swTourist.attrs['aria-checked'], 'true');
  assert.match(w.html(), /What do you like/); assert.strictEqual(w.store.irn_tourist, '1');
  assert.ok(w.on.has(w.lineLayers.T1.group) && !w.on.has(w.lineLayers.T4.group) && !w.on.has(w.stationGroup) && w.on.has(w.ghostGroup), 'the map does not show the tourist lines only');
  const pins = w.ctx.T().pins; assert.ok(w.on.has(pins));
  w.els.tourBtn.click(); assert.ok(!w.ctx.tmShown() && !w.body.has('tm-on') && !w.body.has('tm-map')); assert.strictEqual(w.store.irn_tourist, '0');
  assert.ok(w.on.has(w.lineLayers.T4.group) && w.on.has(w.stationGroup) && !w.on.has(w.ghostGroup) && !w.on.has(pins) && !w.on.has(w.ctx.T().dots), 'something of the mode stayed on the map');
  w.els.swTourist.click(); await settle(); assert.ok(w.ctx.tmShown()); assert.strictEqual(w.log.filter(x => /^load .*tourist\.js/.test(x)).length, 1, 'its code ran twice');
});

test('tourist screen: it comes back after a reload, opens from a link in any city, and is for İstanbul only', async () => {
  let w = world({ store: { irn_tourist: '1' } }); await settle(); assert.ok(w.ctx.tmShown());
  w = world({ store: { irn_tourist: '0' } }); await settle(); assert.ok(!w.ctx.tmShown() && !w.log.some(x => x.startsWith('fetch')), 'its files were fetched though it is off');
  w = world({ asked: 'tourist', welcomed: false }); await settle(); assert.ok(w.ctx.tmShown() && !w.els.wcOverlay.classList.contains('show'));
  w = world({ asked: 'nope' }); await settle(); assert.ok(!w.ctx.tmShown());
  w = world({ city: 'izmir', store: { irn_tourist: '1' } }); await settle(); assert.ok(w.els.tourBtn.gone && w.els.tourRow.gone && !w.ctx.tmShown() && !w.log.length);
  w = world({ city: 'izmir', asked: 'tourist' }); assert.deepStrictEqual(w.log, ['city istanbul {"mode":"tourist"}']);
});

test('tourist screen: a link is read once and other addresses are left alone', () => {
  const c = { URL }; vm.createContext(c); vm.runInContext(/function navStartUrl\([\s\S]*?\n\}/.exec(APP())[0] + ';this.f = navStartUrl', c);
  assert.deepStrictEqual(plain(c.f('https://x.test/?mode=tourist&fav=a#b', 'istanbul')), { walk: null, mode: 'tourist', url: 'https://x.test/?fav=a&city=istanbul#b' });
  assert.deepStrictEqual(plain(c.f('https://x.test/?city=izmir', 'izmir')), { walk: null, mode: null, url: '' });
});

test('tourist screen: the first welcome asks "Visiting İstanbul?" once; no leaves the normal map', async () => {
  let w = world({ welcomed: false }); assert.ok(!w.els.wcAsk.hidden); assert.strictEqual(w.els.wcGo.textContent, 'tmNo');
  w.els.wcGo.click(); await settle(); assert.ok(!w.ctx.tmShown()); assert.ok(w.els.wcAsk.hidden); assert.strictEqual(w.els.wcGo.attrs['data-i18n'], 'wcGo', 'the Guide would ask again');
  w = world({ welcomed: false }); w.els.wcTour.click(); await settle(); assert.ok(w.ctx.tmShown());
  assert.match(H.html(), /id="wcAsk" hidden/, 'the Guide of someone who was welcomed long ago would ask');
});

test('tourist screen: with no internet and no file it says so, stays on the normal map, and can be tried again', async () => {
  for (const fail of ['net', 'code']) { const w = world({ fail }); w.els.tourBtn.click(); await settle(); assert.ok(w.log.includes('toast tmFail')); assert.ok(!w.ctx.tmShown() && !w.body.has('tm-on') && w.store.irn_tourist !== '1'); assert.strictEqual(w.ctx.T().code, null); }
});

test('tourist screen: far out there is a bubble per area, closer a number per place, and a kind leaves only its own', async () => {
  const w = await open(), pins = () => w.ctx.T().pins.items.map(x => x.o.alt);
  assert.strictEqual(pins().length, 5 + 4); assert.ok(pins().includes('Old City, 11 places'));
  w.zoom(14); assert.strictEqual(pins().length, 40); assert.ok(w.on.has(w.ctx.T().dots)); w.zoom(11); assert.ok(!w.on.has(w.ctx.T().dots), 'the stops cover the overview');
  w.act('kind', 'mosque'); w.zoom(14); assert.ok(pins().includes('Blue Mosque') && !pins().includes('Grand Bazaar')); assert.doesNotMatch(w.html(), /Grand Bazaar/);
  w.act('kind', 'mosque'); assert.strictEqual(pins().length, 40);
  w.ctx.T().pins.items.find(x => x.o.alt === 'Galata Tower').tap(); assert.match(w.html(), /A Genoese tower/);
});

test('tourist screen: a place says its price, hours, page, nearest stop and how to get there', async () => {
  const w = await open(); w.act('open', 'dol');
  assert.match(w.html(), /2,500 ₺/); assert.match(w.html(), /09:00–17:00/); assert.match(w.html(), /Monday/); assert.match(w.html(), /Checked 2 Jan 2027/); assert.match(w.html(), /millisaraylar\.gov\.tr\/Lokasyon\/3/); assert.match(w.html(), /Nearest stop: /);
  w.act('open', 'gal'); assert.match(w.html(), /€30/); w.act('open', 'kiz'); assert.match(w.html(), /Boats leave from the piers/, 'it stands in the sea: the nearest stop alone sends them to the shore');
  w.act('go', 'dol'); assert.ok(w.log.includes('to Dolmabahçe Palace')); assert.strictEqual(w.log.filter(x => x === 'sheet planner').length, 1, 'the trip was found behind a closed sheet');
  assert.ok(!w.on.has(w.ctx.T().pins), 'the places cover the trip'); w.tab('explore'); assert.ok(w.on.has(w.ctx.T().pins) && !w.ctx.focusRefs, 'Explore did not bring the places back');
  const late = await open({ now: ist('2027-04-07', '10:00') }); late.act('open', 'dol'); assert.doesNotMatch(late.html(), /2,500/); assert.match(late.html(), /Check at the door/); assert.match(late.html(), /Monday/, 'an old page still warns about the closed day');
});

test('tourist screen: My day warns about a closed place, offers a day when all are open, and adds up lira and euros apart', async () => {
  const w = await open({ now: ist('2027-02-01', '10:00') });               // a Monday
  for (const id of ['dol', 'gal', 'cho']) w.act('add', id); w.act('add', 'gal'); w.tab('day');
  assert.deepStrictEqual(JSON.parse(w.store.irn_tourday), { day: '2027-02-01', ids: ['dol', 'gal', 'cho'] });
  assert.match(w.html(), /Dolmabahçe Palace is closed that day/); assert.match(w.html(), /Everything is open on Tuesday,? 2 February/);
  assert.doesNotMatch(w.html(), /2,\d\d\d/, 'a ticket for a closed place was counted');
  w.act('when', '2027-02-02'); assert.doesNotMatch(w.html(), /is closed that day/); assert.match(w.html(), /2,\d\d\d(\.\d+)? ₺ \+ €30/); assert.match(w.html(), /Chora/);
  w.act('when', '2027-02-05'); assert.match(w.html(), /Chora[^<]* is closed that day/);
  w.act('out', 'cho'); w.act('clear'); assert.strictEqual(JSON.parse(w.store.irn_tourday).ids.length, 2, 'emptied at the first tap'); w.act('clear'); assert.match(w.html(), /Nothing here yet/);
});

test('tourist screen: a day that is over is not offered, a holiday is named, and Friday warns about mosques', async () => {
  let w = await open({ now: ist('2027-02-03', '19:30') }); w.act('add', 'pan'); w.act('add', 'dol'); w.act('when', '2027-02-08'); w.tab('day');
  assert.match(w.html(), /Everything is open on Thursday,? 4 February/, 'today, after closing time, was offered');
  w.act('when', '2027-02-05'); w.act('add', 'sul'); assert.match(w.html(), /mosques stop visits around the midday prayer/);
  w = await open({ now: ist('2026-12-31', '10:00') }); w.act('add', 'dol'); w.act('when', '2027-01-01'); w.tab('day'); assert.match(w.html(), /Dolmabahçe Palace is closed that day: New Year/);
});

test('tourist screen: the walk opens in the mode, offers its stops for My day instead of a second total, and keeps to what is not skipped', async () => {
  const w = await open(); w.tab('walks'); assert.match(w.html(), /Old City walk/); w.act('start', 'old-city'); await settle();
  assert.ok(w.body.has('walk-on')); assert.strictEqual(w.nav().dataset.on, '1'); assert.match(w.els.walkPanel.innerHTML, /Add these stops to My day/); assert.doesNotMatch(w.els.walkPanel.innerHTML, /class="dm"/);
  w.ctx.W().p.skip = ['top']; w.walkAct('today', 'old-city'); assert.deepStrictEqual(JSON.parse(w.store.irn_tourday).ids, ['hip', 'blue', 'cis', 'hag', 'gul', 'spi']);
  w.ctx.twClose(); assert.ok(w.on.has(w.ctx.T().pins) && !w.on.has(w.lineLayers.T4.group), 'after the walk the normal map came back instead of the mode');
});

test('tourist screen: both walks are listed, each place opens its own, and the Walks row in Layers leads to the list', async () => {
  const w = await open(); w.tab('walks'); assert.match(w.html(), /Old City walk/); assert.match(w.html(), /Beyoğlu and Galata walk/); w.act('start', 'beyoglu'); await settle();
  assert.strictEqual(w.ctx.W().w.id, 'beyoglu'); w.walkAct('today', 'beyoglu'); assert.deepStrictEqual(JSON.parse(w.store.irn_tourday).ids, ['tak', 'ist', 'ant', 'mev', 'gal', 'kam', 'brg']);
  const z = await open(); z.tab('walks'); assert.match(z.html(), /Bazaars walk/); assert.match(z.html(), /5 stops/); z.act('start', 'bazaars'); await settle(); z.walkAct('today', 'bazaars'); assert.deepStrictEqual(JSON.parse(z.store.irn_tourday).ids, ['baz', 'sah', 'sul', 'rus', 'spi']);
  w.ctx.twClose(); w.tab('explore'); if (!w.html().includes('data-tm="open"')) w.tab('explore'); w.act('walk', 'kam'); await settle(); assert.strictEqual(w.ctx.W().w.id, 'beyoglu'); assert.strictEqual(w.ctx.W().sel, 'kam');
  for (const mobile of [true, false]) { const r = world({ mobile }); r.els.walkRow.click(); await settle(); assert.ok(r.ctx.tmShown()); assert.match(r.html(), /Old City walk[\s\S]*Beyoğlu and Galata walk/); }
  /* the mode was left on, and a link to a walk is opened: the walk stays, in the mode */
  const k = world(); await k.ctx.openTourWalk('beyoglu', 'gal'); await settle(); k.els.tourBtn.click(); await settle(); assert.ok(k.ctx.tmShown() && k.body.has('walk-on'), 'the mode closed the walk'); assert.deepStrictEqual([k.ctx.W().w.id, k.ctx.W().sel], ['beyoglu', 'gal']);
  const no = world({ fail: 'net' }); no.els.walkRow.click(); await settle(); assert.ok(no.log.includes('toast tmFail') && !no.ctx.tmShown());
});

test('tourist screen: Help has the card, the airports, the emergency numbers and the notices', async () => {
  const w = await open(); w.tab('help'); const h = w.html();
  assert.match(h, /anonymous İstanbulkart/); assert.match(h, /46\.20 ₺/); assert.match(h, /165 ₺/); assert.match(h, /href="tel:112"/); assert.match(h, /href="tel:157"/);
  w.act('card'); assert.strictEqual(w.ctx.fareCard, 'anonim'); assert.match(w.html(), /counted with this card/);
  w.act('air', 'SAW'); assert.ok(w.log.includes('point O SAW') && w.log.includes('sheet planner')); w.act('alerts'); assert.ok(w.log.includes('sheet alerts'));
});

test('tourist screen: a tab opens its page, and tapping it again closes it; on a computer the card stays', async () => {
  const w = await open(); w.tab('help'); assert.strictEqual(w.nav().dataset.on, '3'); w.tab('help'); assert.strictEqual(w.log.at(-1), 'sheet null'); assert.strictEqual(w.nav().dataset.on, '-1');
  const d = await open({ mobile: false }); d.tab('help'); d.tab('help'); assert.match(d.html(), /tel:112/); assert.ok(!d.log.some(x => x.startsWith('sheet'))); d.act('alerts'); assert.ok(d.body.has('tm-alerts')); d.tab('day'); assert.ok(!d.body.has('tm-alerts'));
});

test('tourist screen: every page reads in every language, with nothing missing', async () => {
  for (const lang of LANGS) for (const mobile of [true, false]) {
    const w = await open({ lang, mobile, now: ist('2027-02-01', '10:00') }); for (const id of Object.keys(D.places)) w.act('add', id);
    for (const k of ['explore', 'walks', 'day', 'help']) { w.tab(k); if (k === 'explore' && !w.html().includes('data-tm="kind"')) w.tab(k); assert.doesNotMatch(w.html(), /undefined|\[object|NaN|\{\w\}|null/, lang + ' ' + k); assert.ok(w.html().length > 300); }
    for (const id of Object.keys(D.places)) { w.act('open', id); assert.doesNotMatch(w.html(), /undefined|\[object|NaN|\{\w\}|null/, lang + ' ' + id); if (lang !== 'en') assert.doesNotMatch(w.html(), /How do I get there|Nearest stop|Add to my day/, id); }
  }
});

/* ---- how it is tied to the page ---- */
test('tourist wiring: none of its names is taken, and the app may ask about it while it starts', () => {
  const s = APP(), a = s.indexOf('/* ==TOUR-START== */'), b = s.indexOf('/* ==TOUR-END== */'), rest = s.slice(0, a) + s.slice(b) + '\n' + lf(H.read('transit_data/walk.js')) + '\n' + lf(H.read('transit_data/day-money.js'));
  const mine = [...(s.slice(a, b) + '\n' + CODE()).matchAll(/^(?:async )?(?:function|const|let|var) (\w+)/gm)].map(m => m[1]);
  assert.ok(mine.length > 25); assert.strictEqual(new Set(mine).size, mine.length, 'a name is used twice');
  for (const n of mine) assert.ok(!new RegExp('^\\s*(?:async )?(?:function|const|let|var) ' + n + '\\b', 'm').test(rest), n + ' already exists');
  const c = { out: [], document: new Proxy({}, { get() { throw 'enough'; } }) }; vm.createContext(c);
  try { vm.runInContext("'use strict'; tmSync(); out.push(tmShown());\n" + s.slice(a, b), c); } catch (e) { assert.strictEqual(e, 'enough', String(e)); }
  assert.deepStrictEqual(plain(c.out), [false]);
});

test('tourist wiring: tabs, sheets, labels, warnings and the trip know about it', () => {
  const s = APP(), fn = n => { const m = new RegExp('function ' + n + '\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}').exec(s); assert.ok(m, n); return m[0]; };
  assert.match(fn('setTab'), /tmSync\(\);\s*\}$/); assert.match(fn('setRouteFocus'), /tmSync\(\)/); assert.match(fn('openSheet'), /if\(tmShown\(\)\) tmBar\(name\);\s*\}$/);
  assert.match(fn('drawLabels'), /tmShown\(\) \? tourist\.stops : stationList/); assert.match(fn('renderDisruptionMarkers'), /tmShown\(\) && !tourist\.refs\.has\(d\.ref\)/); assert.match(fn('renderOverlay'), /showTrains && currentTab==='active' && !tmShown\(\)/);
  /* Leaflet names a pane's class after the pane without the word Pane */
  for (const m of CSS().matchAll(/\.leaflet-(\w+)-pane/g)) assert.ok(['tile', 'tour'].includes(m[1]), m[0]);
  assert.match(CODE(), /createPane\('tourPane'\)/);
});

test('walking routes: the shared OSRM server is asked at most once a second', async () => {
  const s = APP(), src = /async function fetchFoot\([\s\S]*?\n\}/.exec(s)[0]; let t = 1e6; const at = [];
  const c = { onlineSearchPref: true, footCache: {}, Date: { now: () => t }, Math, setTimeout: (f, ms) => { t += ms; f(); }, fetch: async () => { at.push(t); return { json: async () => ({ code: 'Ok', routes: [{ geometry: { coordinates: [[29, 41], [29.01, 41]] }, distance: 9 }] }) }; } };
  vm.createContext(c); vm.runInContext(src + ';this.f = fetchFoot', c);
  for (let i = 0; i < 4; i++) await c.f([41, 29], [41 + i / 100, 29]);
  assert.strictEqual(at.length, 4); for (let i = 1; i < 4; i++) assert.ok(at[i] - at[i - 1] >= 1000, 'two requests ' + (at[i] - at[i - 1]) + ' ms apart');
  const was = t; await c.f([41, 29], [41, 29]); assert.strictEqual(t, was, 'an answer it already has waited too'); assert.strictEqual(at.length, 4);
  const till = []; c.setTimeout = (f, ms) => { till.push(t + ms); f(); };
  await Promise.all([c.f([40, 29], [40, 28]), c.f([40, 29], [40, 27])]); assert.ok(till[1] - till[0] >= 1000, 'two asked together went together');
});

/* ---- V6.8: by boat (the data and the rules: boats.test.cjs) ---- */
const times = h => [...h.matchAll(/<ul class="bt-times">([\s\S]*?)<\/ul>/g)].map(m => [...m[1].matchAll(/<b>(\d\d:\d\d)<\/b> – (\d\d:\d\d)/g)].map(x => x[1] + '-' + x[2]));

test('boats screen: the islands show the real boats of the day, there and back, and the last one home', async () => {
  const w = await open(); w.tab('walks'); assert.match(w.html(), /data-tm="trip" data-tm-id="islands"/); w.act('trip', 'islands');
  let [go, back] = times(w.html()); assert.strictEqual(go[0], '10:05-11:50', 'Wednesday 10:00, from Kabataş'); assert.ok(!go.some(x => x.startsWith('21:40')), 'a boat that arrives after the last one home');
  assert.match(w.html(), /Last boat back: 21:45, arrives 23:35/); assert.match(w.html(), /151\.23 ₺ each way[^<]*302\.46 ₺/); assert.match(w.html(), /Monday to Saturday/); assert.match(w.html(), /iptal-seferler/);
  assert.ok(w.ctx.T().pins.items.length === 8 && w.ctx.T().pins.items.filter(x => x.name === 'pin').length === 6, 'two lines and six piers on the map');
  w.act('when', '2027-02-07'); [go, back] = times(w.html()); assert.strictEqual(go[0], '07:30-09:15', 'Sunday has its own times, from the morning'); assert.match(w.html(), /Sunday and public holiday/);
  w.act('pier', 'Bostancı'); w.act('isle', 'Kınalıada'); assert.match(w.html(), /Boats to Kınalıada/); assert.match(w.html(), /Boats back to Bostancı/); assert.notDeepStrictEqual(times(w.html())[0], go);
  w.act('pier', 'Nowhere'); assert.match(w.html(), /Boats back to Bostancı/);
  w.act('topier', 'isl'); assert.ok(w.log.includes('point D Bostancı'), 'the way to the pier starts at the pier that was picked');
  w.act('tripoff'); assert.match(w.html(), /data-tm="trip" data-tm-id="long"/);
});

test('boats screen: the tours say when, where, for how much and what they pass; one that left says so', async () => {
  let w = await open(); w.tab('walks'); w.act('trip', 'long'); const h = w.html();
  for (const x of ['Every day at 10:35', '640 ₺ there and back for visitors', 'You have from 12:25 to 15:00 at Anadolu Kavağı', '16:40', 'Maiden’s Tower', 'Rumeli Fortress']) assert.ok(h.includes(x), x);
  assert.doesNotMatch(h, /has left/); w.act('sight', 'dol'); assert.strictEqual(w.ctx.T().tab, 'explore'); assert.strictEqual(w.ctx.T().sel, 'dol'); assert.strictEqual(w.ctx.T().trip, null);
  w = await open({ now: ist('2027-02-03', '11:06') }); w.tab('walks'); w.act('trip', 'long'); assert.match(w.html(), /has left/);
  w = await open({ now: ist('2027-02-03', '15:09') }); w.tab('walks'); w.act('trip', 'short'); assert.doesNotMatch(w.html(), /has left/); assert.match(w.html(), /340 ₺ for visitors/); assert.match(w.html(), /not how far it sails|but not how far/);
});

test('boats screen: the ordinary Bosphorus ferry shows its boats there and back, and who gets money back', async () => {
  const w = await open(); w.tab('walks'); assert.match(w.html(), /Bosphorus by ordinary ferry[\s\S]*76\.9\d? ₺ each way/); w.act('trip', 'long'); w.act('trip', 'ferry');
  let [go, back] = times(w.html()); assert.deepStrictEqual(go, ['10:15-12:00', '11:10-12:55', '12:15-13:55', '13:35-15:15', '14:10-15:50', '15:10-16:50', '16:10-17:50'], 'Eminönü to Sarıyer from 10:00; later ones land after the last one back');
  assert.match(w.html(), /Last boat back: 18:40, arrives 20:10/); assert.strictEqual(back[0], '10:30-12:05'); assert.match(w.html(), /76\.90? ₺ each way[^<]*153\.80? ₺/); assert.match(w.html(), /A card without a name gets nothing back/, 'most visitors have such a card'); assert.match(w.html(), /same timetable every day/);
  w.act('isle', 'Büyükada'); assert.match(w.html(), /Boats to Sarıyer/, 'an island is not on this line'); w.act('isle', 'Bebek'); w.act('pier', 'Beşiktaş'); assert.match(w.html(), /Boats to Bebek/); w.act('topier', 'bt-ferry'); assert.ok(w.log.includes('point D Beşiktaş'));
  w.act('add', 'bt-ferry'); w.tab('day'); assert.match(w.html(), /246\.20 ₺/, '153.80 and two rides of 46.20');
  w.tab('walks'); w.act('trip', 'islands'); assert.match(w.html(), /Boats to Büyükada/, 'each screen keeps its own choice');
});

test('boats screen: times and prices too old to trust are not shown, the official page is', async () => {
  const w = await open({ now: ist('2027-04-03', '09:00') }); w.tab('walks'); assert.doesNotMatch(w.html(), /340 ₺|14:40/);
  for (const t of ['islands', 'short', 'long', 'ferry']) { w.act('trip', t); assert.match(w.html(), /too old to show/, t); assert.match(w.html(), /no confirmed price/, t); assert.doesNotMatch(w.html(), /\d\d:\d\d|₺/, t); assert.match(w.html(), /sehirhatlari\.istanbul\/tr\/seferler/, t); }
});

test('boats screen: a trip joins My day with its price, the islands as the boat there and back', async () => {
  const w = await open(); w.act('area', 'bosphorus'); assert.match(w.html(), /data-tm-id="bt-short"/, 'the tours belong to the Bosphorus in Explore');
  w.act('add', 'bt-long'); w.act('add', 'isl'); assert.deepStrictEqual(JSON.parse(w.store.irn_tourday).ids, ['bt-long', 'isl']); w.tab('day'); assert.match(w.html(), /1,034\.86 ₺/, '302.46 + 640 + two rides of 46.20'); vm.runInContext('dayMoney.open = true; tmPaint();', w.ctx);
  assert.match(w.html(), /Princes’ Islands \(boat there and back\)/); assert.match(w.html(), /942\.46 ₺/, 'tickets: the islands there and back, and the tour');
  const again = await open({ store: w.store }); again.tab('day'); assert.match(again.html(), /Long Bosphorus tour/, 'the tour was forgotten after a reload');
});

test('boats screen: service notices are counted, every language is complete, and off takes the line away', async () => {
  for (const lang of LANGS) { const w = await open({ lang }); w.ctx.lineNotices = r => r === 'Adalar (Kabataş)' ? ['a'] : []; w.ctx.ferryGeneralNotices = () => ['b']; w.tab('walks'); for (const t of ['islands', 'short', 'long', 'ferry']) { w.act('trip', t); assert.doesNotMatch(w.html(), /undefined|\{\w\}|null/, lang + ' ' + t); } w.act('trip', 'islands'); assert.match(w.html(), /data-tm="alerts"[^>]*>⚠ [^<]*2/, lang); w.els.tourBtn.click(); assert.ok(!w.on.has(w.ctx.T().pins)); assert.strictEqual(w.ctx.T().trip, null); }
});
