'use strict';
/* Route planner B, task 1: the route rules as pure functions (search costs and honest shown times).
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
  vm.runInContext(region('ROUTERULES') + '\nthis.f = { WALK_DETOUR, xferPenalty, stationAccessMin, hubOf, changeMin, isPeakRail, shortBusWalkWins, sameOption };', ctx);
  return ctx.f;
})();

test('routing-b: bus-to-bus changes cost more in the search than rail-to-rail', () => {
  assert.strictEqual(k.xferPenalty('subway','marmaray'), 2);
  assert.strictEqual(k.xferPenalty('subway','bus'), 4);
  assert.strictEqual(k.xferPenalty('bus','subway'), 4);
  assert.strictEqual(k.xferPenalty('bus','bus'), 7); });
test('routing-b: getting to a deep platform takes time, a surface stop little', () => {
  assert.strictEqual(k.stationAccessMin('Marmaray','marmaray','Yenikapı'), 4);
  assert.strictEqual(k.stationAccessMin('Marmaray','marmaray','Bostancı'), 1);
  assert.strictEqual(k.stationAccessMin('M11','subway','Gayrettepe'), 4);
  assert.strictEqual(k.stationAccessMin('M2','subway','Levent'), 2.5);
  assert.strictEqual(k.stationAccessMin('T1','tram','Sirkeci'), 1);
  assert.strictEqual(k.stationAccessMin('500T','bus','Zincirlikuyu'), 0);
  assert.strictEqual(k.stationAccessMin('X9','unknownkind',''), 1); });          // thin-data city: a default, never a throw
test('routing-b: a change inside a big hub uses the hub time, elsewhere the street walk', () => {
  assert.strictEqual(k.changeMin('Yenikapı','marmaray','Marmaray','Yenikapı','subway','M2', 50, 80), 3);
  assert.ok(Math.abs(k.changeMin('Kabataş','funicular','F1','Kabataş','ferry','Kabataş–Kadıköy', 120, 80) - 2.025) < 1e-9);  // same hub, both surface: the street walk
  assert.strictEqual(k.changeMin('Sirkeci','marmaray','Marmaray','Sirkeci','tram','T1', 100, 80), 4.5);
  assert.strictEqual(k.changeMin('Levent','subway','M2','Levent','bus','29', 40, 80), 2);
  assert.ok(Math.abs(k.changeMin('A','bus','1','B','bus','2', 300, 80) - 300*1.35/80) < 1e-9); });
test('routing-b: hub and deep-station names match without regard to accents or case', () => {
  assert.strictEqual(k.hubOf('Yenikapı'), k.hubOf('YENIKAPI'));
  assert.ok(k.hubOf('Ayrılık Çeşmesi') && k.hubOf('Ayrılık Çeşmesi') === k.hubOf('Ayrilik Cesmesi'));
  assert.strictEqual(k.hubOf('Levent'), null);
  assert.strictEqual(k.stationAccessMin('Marmaray','marmaray','YENIKAPI'), 4); });
test('routing-b: rail runs at peak frequency only in the weekday rush', () => {
  assert.strictEqual(k.isPeakRail(8*60+30,'wd'), true);  assert.strictEqual(k.isPeakRail(14*60,'wd'), false);
  assert.strictEqual(k.isPeakRail(17*60,'wd'), true);    assert.strictEqual(k.isPeakRail(20*60,'wd'), false);
  assert.strictEqual(k.isPeakRail(8*60+30,'sat'), false); });
test('routing-b: a short bus hop that walking beats becomes a walk, unless step-free is on', () => {
  const hop = { bus:true, stops:1, waitMin:4, rideMin:2, metres:350 };      // walk 350*1.35/80 = 5.9 ≤ 4+2+2
  assert.strictEqual(k.shortBusWalkWins(hop, 80, false), true);
  assert.strictEqual(k.shortBusWalkWins(hop, 80, true), false);
  assert.strictEqual(k.shortBusWalkWins({ ...hop, stops:3 }, 80, false), false);
  assert.strictEqual(k.shortBusWalkWins({ ...hop, metres:900 }, 80, false), false);   // 15.2 min walk: the bus is sane
  assert.strictEqual(k.shortBusWalkWins({ ...hop, bus:false }, 80, false), false); });
test('routing-b: two options on the same street or between the same piers are one option', () => {
  const a = [{ mode:'bus', fromLat:41.0430, fromLng:29.0055, toLat:41.0474, toLng:29.0270 }];
  assert.strictEqual(k.sameOption(a, [{ ...a[0], fromLat:41.0435 }]), true);      // ~55 m apart
  assert.strictEqual(k.sameOption(a, [{ ...a[0], toLat:41.0500 }]), false);       // ~290 m apart
  assert.strictEqual(k.sameOption(a, [{ ...a[0], mode:'ferry' }]), false); });
