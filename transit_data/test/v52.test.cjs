'use strict';
/* TurkMaps V5.2 (route-planner follow-ups after V5.0). One shared test file: each V5.2 task appends its own section.
 * Each test runs the REAL built code: the ROUTERULES-PURE block is lifted out of the built page and run in vm. */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');

const APP = H.appScript().replace(/\r\n/g, '\n');
function region(name) {
  const a = APP.indexOf('/* ==' + name + '-PURE-START== */'), b = APP.indexOf('/* ==' + name + '-PURE-END== */');
  assert.ok(a >= 0 && b > a, 'the ' + name + '-PURE block is missing');
  return APP.slice(a, b);
}
const k = (() => {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(region('ROUTERULES') + '\nthis.f = { WALK_DETOUR, hubOf, changeMin };', ctx);
  return ctx.f;
})();

function live(ref, name) {
  const line = H.cities().istanbul.lines.find(l => l.ref === ref && l.scope !== 'planned');
  assert.ok(line, 'live İstanbul line ' + ref + ' is in the data');
  const s = (line.stations || []).find(x => x.name === name);
  assert.ok(s, ref + ' has a station called "' + name + '" in the data');
  return { ref, kind: line.kind, name: s.name, lat: s.lat, lng: s.lng };
}
function metres(a, b) {
  const rad = d => d * Math.PI / 180, R = 6371000, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat/2)**2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng/2)**2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* ===================== Task 1 (A1): a hub change never shows less than its walk ===================== */

test('v5.2: a hub change is never shorter than its street walk', () => {
  const a = live('M7', 'Kağıthane'), b = live('M11', 'Kağıthane');
  const m = metres(a, b);
  assert.ok(m > 250 && m < 350, 'Kağıthane M7 and M11 are about 299 m apart in the data (got ' + Math.round(m) + ')');
  const at = pace => k.changeMin(a.name, a.kind, a.ref, b.name, b.kind, b.ref, m, pace);
  assert.ok(Math.abs(at(80) - m * 1.35 / 80) < 1e-9, 'pace 80: the walk, not the 3.0 hub estimate');
  assert.ok(at(80) > 3.0, 'pace 80 is longer than the hub estimate');
  assert.ok(at(65) > at(80), 'a slower walker gets the longer walk');
  assert.ok(Math.abs(at(65) - m * 1.35 / 65) < 1e-9, 'pace 65 uses the rider\'s pace');
  // the floor lowers nothing: a close pair at Yenikapı keeps the hub minutes
  assert.strictEqual(k.changeMin('Yenikapı', 'marmaray', 'Marmaray', 'Yenikapı', 'subway', 'M2', 50, 80), 3.0);
  assert.strictEqual(k.changeMin('Sirkeci', 'marmaray', 'Marmaray', 'Sirkeci', 'tram', 'T1', 50, 80), 4.5);
});
