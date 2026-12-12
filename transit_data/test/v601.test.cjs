'use strict';
/* V6.0.1: fixes, clarity and honesty (plan docs/superpowers/plans/2026-12-12-v6-0-1.md). */
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const SRC = f => H.read('transit_data/src/' + f);
const cityFile = id => JSON.parse(H.read('transit_data/city-' + id + '.json'));
/* the source of one top-level function in a src file */
function fnOf(file, name) {
  const s = SRC(file), at = s.search(new RegExp('(async )?function ' + name + '\\('));
  assert.ok(at >= 0, name + ' not in ' + file);
  let i = s.indexOf('{', at), d = 0;
  for (; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) break; }
  return s.slice(at, i + 1);
}

/* ---- Task 1: clear when done ---- */
test('v601: clearTrip clears the route, the A/B pins, the focus and the half-finished search, as the Clear button does', () => {
  const calls = [];
  const layer = n => ({ clearLayers: () => calls.push(n + '.clear') });
  const el = { classList: { remove: c => calls.push('rout.hide ' + c) } };
  const ctx = { routeLayer: layer('route'), endpointLayer: layer('pins'), routeToken: 0, calls,
    abandonSearch: () => calls.push('abandon'), dropTrip: () => calls.push('drop'), clearRouteFocus: () => calls.push('focus'),
    setPoint: (k, v) => calls.push('point ' + k + ' ' + v), document: { getElementById: id => (id === 'rout' || id === 'advOut' ? el : null) } };
  vm.createContext(ctx);
  vm.runInContext(fnOf('16-intercity.js', 'clearTrip') + '\nclearTrip();', ctx);
  for (const c of ['route.clear', 'pins.clear', 'abandon', 'drop', 'focus', 'point O null', 'point D null']) assert.ok(calls.includes(c), c);
  assert.strictEqual(ctx.routeToken, 1, 'a route still being drawn is dropped');
});
test('v601: the Clear button, closing the planner (card or sheet) and switching tab all use clearTrip', () => {
  assert.match(SRC('16-intercity.js'), /getElementById\('clear'\)\.addEventListener\('click', clearTrip\)/);
  /* leaving the trip view (Active), not any tab change: a deep link that opens on another tab and then the trip must keep its points */
  assert.match(fnOf('15-ui-wiring.js', 'setTab'), /if\(prevTab === 'active' && t !== 'active' && typeof clearTrip === 'function'\) clearTrip\(\);/);
  assert.match(SRC('18-mobile-shell.js'), /if\(save && !open && headId === "plannerHead" && typeof clearTrip === "function"\) clearTrip\(\);/);
  /* on a phone: only when the rider dismisses the planner (drag it down, or tap the planner button again); the Map button and opening a line from a step keep the route on screen */
  assert.match(SRC('18-mobile-shell.js'), /if\(to===null\)\{ s\.style\.height=''; openSheet\(null\); if\(typeof clearTrip === 'function'\) clearTrip\(\); \}/);
  assert.match(SRC('18b-sheet-drag.js'), /if\(mSheets\.planner && mSheets\.planner\.classList\.contains\('open'\)\)\{ openSheet\(null\); if\(typeof clearTrip === 'function'\) clearTrip\(\); return; \}/);
});

/* ---- Task 1: the Intercity tab, centred on the province ---- */
test('v601: intercity lines through the province come first; the rest follow after a divider', () => {
  const s = SRC('16-intercity.js');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fnOf('16-intercity.js', 'icThrough') + '\n' + fnOf('16-intercity.js', 'intercityOrder') + '\nthis.o = intercityOrder;', ctx);
  const box = { s: 40.8, n: 41.3, w: 27.0, e: 28.2 };                       // around Tekirdağ
  const L = (ref, ...st) => ({ ref, stations: st.map(([lat, lng]) => ({ lat, lng })) });
  const r = ctx.o([L('ANK-KON', [39.9, 32.8], [37.9, 32.5]), L('IST-EDI', [41.0, 28.9], [41.1, 27.5], [41.7, 26.6]), L('ANK-IST', [39.9, 32.8], [41.0, 29.0])], box);
  assert.strictEqual(JSON.stringify([r.here.map(l => l.ref), r.other.map(l => l.ref)]), JSON.stringify([['IST-EDI'], ['ANK-KON', 'ANK-IST']]));
  assert.match(fnOf('16-intercity.js', 'renderIntercityList'), /intercityOrder\(icRows\(\), CITY\.box\)/);
  assert.match(fnOf('16-intercity.js', 'renderIntercityList'), /class="ic-sep"/);
  for (const l of ['en', 'tr', 'ar', 'fr']) { const V = H.i18nValues()[l]; assert.ok(V.icHere && V.icHere.includes('{p}') && V.icOtherLines, l); }
});
test('v601: in the Intercity tab the other lines are faint, the province\'s markers step aside, and both come back after', () => {
  const tab = fnOf('15-ui-wiring.js', 'setTab');
  assert.match(tab, /icFocusProvince\(true\)/);
  assert.match(tab, /icFocusProvince\(false\)/);
  const f = fnOf('16-intercity.js', 'icFocusProvince');
  assert.match(f, /provPoiLayer/);
  assert.match(f, /pl\._baseOp = faint\(l\.ref\) \? pl\._icFull \* 0\.25 : pl\._icFull;/);   // the lines themselves fade, not only the dots
  assert.match(fnOf('16-intercity.js', 'fitIntercity'), /intercityOrder\(intercityLines, CITY\.box\)\.here/);
});

/* ---- Task 2: zooming out never jumps to the Türkiye map (owner, 12 Dec 2026) ---- */
test('v601: no zoom gesture opens the Türkiye picker; the city name and the second Map tap still do', () => {
  const pick = SRC('24d-province-picker.js');
  assert.ok(!/reason: 'pull'/.test(pick), 'a zoom-out gesture still opens the picker');
  assert.ok(!/map\.getContainer\(\)/.test(pick), 'the picker still listens to the city map\'s wheel or pinch');   // its own map's zoom (Wave 1a.2) stays
  assert.ok(!/function provPullOpens/.test(SRC('24c-province-search.js')));
  assert.match(SRC('18-mobile-shell.js'), /if\(mapIsDefault\(\)\)\{ openProvincePicker\(\{ reason: 'map' \}\); return; \}/);
  assert.match(H.appScript(), /openProvincePicker\(\{ reason: 'pill' \}\)|openProvincePicker\(\{ reason: 'city' \}\)/);
});

/* ---- Task 3: borders (the picker's simplified polygons, owner's note 12 Dec 2026) ---- */
const PSRC = () => new Function(SRC('24c-province-search.js') + '\nreturn { provProject, provUnproject, provNeighbours, provMaskOpacity, provNeighbourLabelAt };')();
test('v601: borders — unproject undoes project; neighbours share an edge; the mask fades out by zoom 12', () => {
  const P = PSRC(), topo = H.json('province-map.json');
  for (const ll of [[41.01, 28.98], [36.2, 36.16], [39.92, 44.03]]) {
    const back = P.provUnproject(P.provProject(ll));
    assert.ok(Math.abs(back[0] - ll[0]) < 1e-6 && Math.abs(back[1] - ll[1]) < 1e-6, String(ll));
  }
  const n = P.provNeighbours(topo, 'istanbul');
  /* the polygons are administrative and run out to sea, so İstanbul also meets Yalova and Bursa in the Sea of Marmara */
  assert.deepStrictEqual(n.slice().sort(), ['bursa', 'kirklareli', 'kocaeli', 'tekirdag', 'yalova']);
  const op = [4, 6, 8, 10, 11, 12, 14, 17].map(z => P.provMaskOpacity(z));
  for (let i = 1; i < op.length; i++) assert.ok(op[i] <= op[i - 1], 'never darker as you zoom in');
  assert.ok(op[0] > 0.3 && op[5] === 0 && op[7] === 0);
  /* a neighbour's name sits inside the neighbour, near the shared edge */
  const at = P.provNeighbourLabelAt(topo, 'istanbul', 'kocaeli');
  const rings = new Function(SRC('24c-province-search.js') + '\nreturn provRings;')()(topo, 'kocaeli');
  const inR = new Function(SRC('24c-province-search.js') + '\nreturn provInRings;')();
  assert.ok(inR(rings, P.provProject(at)), 'the Kocaeli label lies in Kocaeli');
});
test('v601: borders — the overlay is drawn from province-map.json with themeable classes, fades on zoom, and steps aside for the 3D Environment', () => {
  const b = SRC('24g-borders.js');
  assert.match(b, /ppLoad\(\)\.then\(/);   // the picker's own fetch and cache of province-map.json (works offline)
  assert.match(b, /className: 'tm-mask'/); assert.match(b, /className: 'tm-prov'/);
  assert.match(b, /fillRule: 'evenodd'/);
  assert.match(b, /map\.on\('zoomend', bordersZoom\)/);
  assert.match(fnOf('15-ui-wiring.js', 'setTab'), /bordersShow\(t !== 'env'\)/);
  assert.match(H.appStyle(), /\.tm-mask\{[^}]*fill:var\(--bd-mask\)/);
  assert.match(H.appStyle(), /--bd-mask:/);
});
test('v601: borders — the base map draws country borders as a clear solid line, and province borders more clearly', () => {
  const v = SRC('08-basemap-vector.js');
  assert.match(v, /id: 'boundary-country'[^]*?\['==', \['get', 'admin_level'\], 2\]/);
  assert.match(v, /id: 'boundary'[^]*?\['==', \['get', 'admin_level'\], 4\]/);
});
test('v601: borders — setTab may call bordersShow while the page starts, before 24g runs: its state is var, not let (no TDZ crash)', () => {
  assert.match(SRC('24g-borders.js'), /^var bordersGroup = null, bordersMask = null, bordersWanted = true;/m);
});

/* ---- Task 4: the Airports tab always shows the province's airports, or the nearest ones (owner, 12 Dec 2026) ---- */
const AIR = () => {
  const APP = H.appScript().replace(/\r\n/g, '\n');
  const PURE = APP.slice(APP.indexOf('/* ==AIRPORTS-PURE-START== */'), APP.indexOf('/* ==AIRPORTS-PURE-END== */'));
  return new Function(PURE + '\nreturn { airportsList, airportBoards };')();
};
const ALL = () => { const m = /const AIRPORTS_TR = (\[[^\n]*\]);/.exec(H.appScript()); assert.ok(m, 'AIRPORTS_TR is not in the page'); return JSON.parse(m[1]); };
test('v601: airports — every province shows its own airports; a checked live board only where there is one', () => {
  const A = AIR(), all = ALL(), city = id => cityFile(id).city;
  assert.ok(all.length >= 50 && all.every(a => a.code && a.name && typeof a.lat === 'number' && a.p), 'the list of Türkiye\'s airports');
  const konya = A.airportsList('konya', city('konya').airports, all, city('konya').center);
  assert.deepStrictEqual(konya.map(r => [r.code, r.board]), [['KYA', true]]);
  const adana = A.airportsList('adana', city('adana').airports, all, city('adana').center);
  assert.deepStrictEqual(adana.map(r => [r.code, r.board]), [['ADA', false]], 'ADA as published, no board until DHMİ is checked (V6.0.2)');
  const bursa = A.airportsList('bursa', city('bursa').airports || [], all, city('bursa').center);
  assert.deepStrictEqual(bursa.map(r => [r.code, r.board]), [['YEI', true]]);
});
test('v601: airports — a province with none lists the three nearest, nearest first, with the distance and their province', () => {
  const A = AIR(), all = ALL(), c = cityFile('bilecik').city;
  const r = A.airportsList('bilecik', c.airports || [], all, c.center);
  assert.strictEqual(r.length, 3);
  assert.ok(r.every(x => x.nearest && typeof x.km === 'number' && x.p && x.p !== 'bilecik'));
  assert.ok(r[0].km <= r[1].km && r[1].km <= r[2].km);
  const yei = r.find(x => x.code === 'YEI');
  if (yei) assert.strictEqual(yei.board, true, 'a nearest airport with a checked board keeps it');
  for (const l of ['en', 'tr', 'ar', 'fr']) { const V = H.i18nValues()[l]; assert.ok(V.airNearest && V.airNearest.includes('{p}') && V.airNoBoard && V.airKm, l); }
  assert.match(fnOf('16d-airports.js', 'renderAirports'), /airportsList\(CITY_ID, CITY\.airports \|\| \[\], AIRPORTS_TR, CITY\.center\)/);
});
test('v601: airports — a name never repeats its own code ("Bursa Yenişehir Havalimanı (YEI)")', () => {
  for (const a of ALL()) assert.ok(!new RegExp('\\(' + a.code + '\\)\\s*$').test(a.name), a.name);
});

/* ---- Task 5: the Türkiye picker (Neon's audit, section 1A/1B) ---- */
const PS5 = () => new Function(SRC('24c-province-search.js') + '\nreturn { provRings, provInRings, provLabelPoint, provRegionLabelAt, provDeclutter };')();
test('v601: picker — every province\'s name and dot sit inside the province, at its visual centre', () => {
  const P = PS5(), topo = H.json('province-map.json');
  for (const s of Object.keys(topo.provinces)) {
    const rings = P.provRings(topo, s), pt = P.provLabelPoint(rings);
    assert.ok(P.provInRings(rings, pt), s + ' label outside its province');
  }
  /* Kayseri's name no longer hangs on its western edge (its capital): the visual centre is well east of it */
  const k = P.provLabelPoint(P.provRings(topo, 'kayseri')), cap = new Function(SRC('24c-province-search.js') + '\nreturn provProject;')()(topo.meta.kayseri.center);
  assert.ok(k[0] - cap[0] > 8, 'Kayseri label still at its capital');
});
test('v601: picker — each region\'s name sits inside that region (the Mediterranean label left Central Anatolia)', () => {
  const P = PS5(), topo = H.json('province-map.json');
  for (const r of Object.keys(topo.regions)) {
    const at = P.provRegionLabelAt(topo, r);
    const home = Object.keys(topo.provinces).find(s => P.provInRings(P.provRings(topo, s), at));
    assert.strictEqual(topo.meta[home].region, r, r + ' label lies in ' + home);
  }
});
test('v601: picker — overlapping names: the more important stays, the other hides (its dot stays)', () => {
  const P = PS5();
  const hide = P.provDeclutter([{ x0: 0, y0: 0, x1: 50, y1: 12 }, { x0: 40, y0: 5, x1: 90, y1: 17 }, { x0: 100, y0: 0, x1: 140, y1: 12 }]);
  assert.deepStrictEqual([...hide], [1]);
  const d = SRC('24d-province-picker.js');
  assert.match(d, /provLabelPoint\(/);
  assert.match(fnOf('24d-province-picker.js', 'ppShowRegion'), /ppDeclutter\(/);
});
test('v601: picker — a status line, a coverage legend, a clearer search box, region colour dots, a fading pill strip', () => {
  const d = SRC('24d-province-picker.js'), css = H.appStyle();
  assert.match(d, /id="ppSub"/); assert.match(d, /id="ppLegend"/);
  assert.match(fnOf('24d-province-picker.js', 'ppShowCountry'), /class="pp-rdot"/);
  assert.match(css, /\.pp-strip\{[^}]*mask-image/);
  assert.match(css, /\.pp-search input\{[^}]*padding-inline-start:40px/);
  for (const l of ['en', 'tr', 'ar', 'fr']) { const V = H.i18nValues()[l]; for (const k of ['ppSubFirst', 'ppSubCurrent', 'ppLegend1', 'ppLegend2', 'ppLegend3', 'ppLegend4']) assert.ok(V[k], l + '.' + k); assert.ok(V.ppSubCurrent.includes('{p}'), l); }
});
test('v601: picker — at region level − and ⤢ step back out to the whole of Türkiye', () => {
  const ua = fnOf('24d-province-picker.js', 'ppUserApply');
  assert.match(ua, /o\.disabled = ppZ\.k <= 1 && ppLevel !== 'region'/);
  assert.match(ua, /r\.disabled = ppZ\.k <= 1 && ppLevel !== 'region'/);
  const zc = fnOf('24d-province-picker.js', 'ppZoomControls');
  assert.match(zc, /if \(ppZ\.k <= 1 && ppLevel === 'region'\) \{ ppShowCountry\(\); return; \}/);
});
test('v601: picker — the region view records its level before it resets the zoom, so − and ⤢ are live there', () => {
  const r = fnOf('24d-province-picker.js', 'ppShowRegion');
  assert.ok(r.indexOf("ppLevel = 'region'") >= 0 && r.indexOf("ppLevel = 'region'") < r.indexOf('ppUserReset()'), 'ppUserReset runs before the level is region');
});

/* ---- Task 6: the province screen (Neon's audit, section 1C) ---- */
const PS6 = () => new Function(SRC('24c-province-search.js') + '\nreturn { provHubStats, provHubKinds, provShowsLine };')();
test('v601: a shell province\'s stats card counts its hubs (train stations, bus terminals, airports), never 0 / 0 / 0', () => {
  const P = PS6(), e = cityFile('eskisehir').city;
  const s = P.provHubStats(e);
  assert.deepStrictEqual(s.map(x => x[0]), ['hubRail', 'hubTerm', 'hubAir']);
  assert.deepStrictEqual(s.map(x => x[1]), [e.pois.rail.length, e.pois.terminals.length, e.airports.length]);
  assert.strictEqual(P.provHubStats(cityFile('konya').city), null, 'a city with lines keeps its line counts');
  assert.match(SRC('18-mobile-shell.js'), /const hubs = provHubStats\(CITY\);/);
  for (const l of ['en', 'tr', 'ar', 'fr']) { const V = H.i18nValues()[l]; for (const k of ['hubsTitle', 'hubRail', 'hubTerm', 'hubAir']) assert.ok(V[k], l + '.' + k); }
});
test('v601: the province note names only the kinds of hub it has (no "piers" inland)', () => {
  const P = PS6(), W = { poiRailN: 'train stations', poiAirN: 'airports', poiPierN: 'piers', poiTermN: 'bus terminals', provNoteShowsList: 'Shown here: {list}.' };
  assert.deepStrictEqual(P.provHubKinds(cityFile('eskisehir').city), ['rail', 'airport', 'terminal']);
  assert.strictEqual(P.provShowsLine(cityFile('eskisehir').city, W, 'en'), 'Shown here: train stations, airports and bus terminals.');
  assert.ok(P.provHubKinds(cityFile('canakkale').city).includes('pier'));
  assert.match(SRC('24e-province-shell.js'), /provShowsLine\(CITY, W, lang\)/);
  for (const l of ['en', 'tr', 'ar', 'fr']) { const V = H.i18nValues()[l]; for (const k of ['poiRailN', 'poiAirN', 'poiPierN', 'poiTermN', 'provNoteShowsList']) assert.ok(V[k], l + '.' + k); }
});
test('v601: the Boats tab is hidden where a city has no ferry line; the tab row never clips; Ana Hat stays on one line; a compact signed-out Friends card', () => {
  assert.match(SRC('15-ui-wiring.js'), /if\(!\(CITY\.lines \|\| \[\]\)\.some\(l => l\.kind === 'ferry'\)\)\{ const bt=document\.querySelector\('#tabs button\[data-tab="boat"\]'\); if\(bt\) bt\.style\.display='none'; \}/);
  const css = H.appStyle();
  assert.match(css, /\.tabs button\[data-tab="env"\]\{flex-grow:2/);
  assert.match(css, /#icModeSeg button\{white-space:nowrap/);
  assert.match(css, /#cardFriends \.sh-signin\{display:flex/);
});

/* ---- Task 7: honesty and data ---- */
test('v601: Bozüyük publishes a fare (bozuyuk.bel.tr/profil/ucret-tarifesi, no date given): Tam 7.50, Öğrenci 3.50; no more "publishes no fare"', () => {
  const c = cityFile('bilecik').city;
  assert.strictEqual(c.noFare, undefined);
  assert.strictEqual(c.fare.base, 7.5);
  assert.strictEqual(c.fare.cards.ogrenci.base, 3.5);
  assert.match(c.fare.source, /bozuyuk\.bel\.tr\/profil\/ucret-tarifesi/);
  assert.strictEqual(c.fare.undated, true);
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(H.i18nValues()[l].fareNoteBoz, l);
});
function fareFn(FARE, fareCard) {
  const s = SRC('02-settings.js');
  const ctx = { FARE, fareCard, lineByRef: {}, cardDef: () => (FARE.cards && FARE.cards[fareCard]) || FARE, cardScale: () => 1, fareKnown: () => true };
  vm.createContext(ctx);
  vm.runInContext(['bandFare', 'tierFare', 'estimateFare'].filter(n => s.includes('function ' + n + '(')).map(n => fnOf('02-settings.js', n)).join('\n'), ctx);
  return ctx.estimateFare;
}
const ride = (ref, n) => ({ type: 'ride', ref, stops: Array.from({ length: n + 1 }, () => ({})) });
test('v601: Samsun — 30 ₺ up to 24 stations, 39 ₺ beyond; a transfer within the hour pays only the difference to a dearer ride', () => {
  const F = cityFile('samsun').city.fare, est = fareFn(F, 'tam');
  assert.strictEqual(est({ steps: [ride('1', 10)] }).tl, 30);
  assert.strictEqual(est({ steps: [ride('1', 30)] }).tl, 39);
  assert.strictEqual(est({ steps: [ride('1', 10), ride('2', 30)] }).tl, 39, '30 + the 9 ₺ difference');
  assert.strictEqual(est({ steps: [ride('1', 30), ride('2', 10)] }).tl, 39, 'to a cheaper ride: free');
  assert.strictEqual(fareFn(F, 'egitim')({ steps: [ride('1', 30)] }).tl, 23);
  assert.ok(F.xferDiff === true);
});
test('v601: the trip strip says "estimated: no published timetable" where a city has none, "from published frequencies" only where it has them', () => {
  assert.match(SRC('13-planner.js'), /: t\(HAS\.lineTiming \? 'ttEst' : 'ttEstNone'\);/);
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(H.i18nValues()[l].ttEstNone, l);
});
test('v601: a coverage dot reflects shipped lines only (unchecked OSM rail no longer lifts the tier): Eskişehir is grey', () => {
  const O = require('../osm-transit.cjs');
  assert.strictEqual(O.tierFor({ drawable: 0, routable: 0, railUnchecked: 3 }), 4);
  assert.strictEqual(H.json('provinces.json').provinces.find(p => p.slug === 'eskisehir').tier, 4);
});
test('v601: Konya\'s bus list has no route without trips (no empty from/to rows)', () => {
  const dir = H.json('konya-bus-directory.json'), graph = H.json('konya-bus-graph.json');
  const withTrips = new Set(graph.map(g => g.ref));
  assert.deepStrictEqual(dir.filter(d => !withTrips.has(d.ref)).map(d => d.ref), []);
  assert.deepStrictEqual(dir.filter(d => !d.from && !d.to).map(d => d.ref), []);
});

/* ---- Task 9: the break-check in 8 parallel parts on CI (about 40 min instead of 5 h) ---- */
test('v601: the break-check splits into shards that cover every row exactly once, and CI runs 8 of them', () => {
  const v = H.read('transit_data/testkit/verify-suite.cjs');
  assert.match(v, /const SHARD = \/\^\(\\d\+\)\\\/\(\\d\+\)\$\/\.exec\(process\.env\.MUT_SHARD \|\| ''\);/);
  assert.match(v, /MUTATIONS\.filter\(\(x, idx\) => \(!ONLY \|\| x\.name\.includes\(ONLY\)\) && inShard\(idx\)\)/);
  /* the real rule, run as written in verify-suite.cjs */
  const code = v.slice(v.lastIndexOf('const SHARD = '), v.indexOf('\n', v.lastIndexOf('const inShard = ')));   // last: a break-check row quotes the line too
  const inShard = (n, i) => new Function('process', code + '\nreturn inShard;')({ env: { MUT_SHARD: i + '/' + n } });
  const rows = Array.from({ length: 823 }, (_, k) => k), seen = new Map();
  for (let i = 0; i < 8; i++) for (const r of rows.filter(inShard(8, i))) seen.set(r, (seen.get(r) || 0) + 1);
  assert.ok(rows.every(r => seen.get(r) === 1));
  const y = H.read('.github/workflows/test.yml');
  assert.match(y, /shard: \[0, 1, 2, 3, 4, 5, 6, 7\]/);
  assert.match(y, /MUT_SHARD: \$\{\{ matrix\.shard \}\}\/8/);
  assert.match(y, /needs: test/);
});
