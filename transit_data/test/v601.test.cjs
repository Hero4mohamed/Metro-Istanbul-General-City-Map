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
