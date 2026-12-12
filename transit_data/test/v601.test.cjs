'use strict';
/* V6.0.1: fixes, clarity and honesty (plan docs/superpowers/plans/2026-12-12-v6-0-1.md). */
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const SRC = f => H.read('transit_data/src/' + f);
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
  assert.match(f, /0\.25/);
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
