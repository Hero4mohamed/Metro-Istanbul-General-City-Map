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

/* ===================== engineKit: the real routing engine over a hand-built graph =====================
 * Lifts MinHeap, routeXY, nearbyNodes (and buildItinerary) out of the BUILT page and runs them in vm
 * against stub globals, so a test drives the real search without booting the app or its data.
 * Later route-planner-b tasks reuse this, so extend it, do not copy it.
 *
 *   const kit = engineKit({ nodes, edges, waits });
 *     nodes: { id: { ref, kind, lat, lng, name, idx, refId? } }   kind 'bus' | 'subway' | 'brt' | ...
 *     edges: { id: [ { to, w } ] }                                w in minutes; add BOTH directions yourself
 *     waits: { ref: minutes }                                     waitAt(ref) returns this (default 5)
 *   kit.routeXY(o, d, penalty, startMin)     o, d = { lat, lng }   -> { path:[ids], total, ... } or null
 *   kit.nearbyNodes(lat, lng, radius, cap)   -> [[id, metres], ...]
 *   kit.buildItinerary(res)                  -> itinerary { steps, walkOnly, ... }
 * Stubs are only what the run demanded; they are set on kit.ctx (a vm context) and can be overridden
 * there (for example kit.ctx.tripAvoidLines.add('10')). The engine code is never changed to suit a test. */
function fnSrcAll(name) {
  const i = APP.indexOf('function ' + name + '(');
  assert.ok(i >= 0, 'function ' + name + ' not found');
  let depth = 0;
  for (let j = APP.indexOf('{', APP.indexOf(')', i)); j < APP.length; j++) {
    if (APP[j] === '{') depth++; else if (APP[j] === '}' && --depth === 0) return APP.slice(i, j + 1);
  }
  throw new Error('unbalanced ' + name);
}
function minHeapSrc() {   // the constructor AND its prototype methods, which live outside the function body
  const a = APP.indexOf('function MinHeap('), b = APP.indexOf('function dijkstra(');
  assert.ok(a >= 0 && b > a, 'MinHeap block not found');
  return APP.slice(a, b);
}
function engineKit(graph) {
  const R = 6371000, rad = d => d * Math.PI / 180;
  const metersBetween = (a, b) => {
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]), la1 = rad(a[0]), la2 = rad(b[0]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const GCELL = 0.0022, nodeGrid = new Map(), nodeMeta = {}, G = {};
  for (const id in graph.nodes) {
    nodeMeta[id] = { refId: graph.nodes[id].ref, ...graph.nodes[id] };
    G[id] = (graph.edges && graph.edges[id]) || [];
    const m = nodeMeta[id], ck = Math.round(m.lat / GCELL) + '_' + Math.round(m.lng / GCELL);
    let a = nodeGrid.get(ck); if (!a) { a = []; nodeGrid.set(ck, a); } a.push(id);
  }
  const waits = graph.waits || {};
  const ctx = {
    Map, Set, Math, Infinity, performance, nodeMeta, G, nodeGrid, GCELL, metersBetween,
    WALK: 80, FASTEST_KMH: 60, ACCESS: 1100,
    avoidModes: new Set(), tripAvoidLines: new Set(), ensureRefIds() {}, suspendedRefs: () => new Set(),
    markBlocked: () => false, searchStartMin: () => 600, stepFreePref: false, routePref: 'fast',
    waitAt: ref => (ref in waits ? waits[ref] : 5),
    // V4.9 notice routing: nothing closed (routeXY reads .edges, .lines, .nodes)
    noticeRoutingNow: () => ({ edges: new Set(), lines: new Set(), nodes: new Set() }),
    accByStation: new Map(), fold: s => s,
    // buildItinerary's helpers: not under test here
    siblingBuses: () => [], legTerminus: () => null,
  };
  vm.createContext(ctx);
  vm.runInContext([region('ROUTERULES'), minHeapSrc(), fnSrcAll('nearbyNodes'), fnSrcAll('routeXY'),
    fnSrcAll('buildItinerary'), 'this.api = { routeXY, nearbyNodes, buildItinerary };'].join('\n'), ctx);
  return { ctx, ...ctx.api };
}
const BASE = [41.0, 29.0];
const pointAt = (n, e) => ({ lat: BASE[0] + n / 111195, lng: BASE[1] + e / (111195 * Math.cos(BASE[0] * Math.PI / 180)) });
const stop = (ref, kind, n, e, idx, name) => ({ ref, kind, name: name || ref + ' stop', idx: idx || 0, ...pointAt(n, e) });

function nearBusGraph() {
  const nodes = {}, edges = {};
  // the stop is at 45 m (line 10) / 60 m (line 522); 12 filler lines sit at 50 m, so 522 is the 14th nearest
  nodes.a10 = stop('10', 'bus', 45, 0, 0); nodes.a522 = stop('522', 'bus', 60, 0, 0); nodes.b522 = stop('522', 'bus', 3000, 0, 5);
  edges.a10 = [{ to: 'a522', w: 1 }]; edges.a522 = [{ to: 'a10', w: 1 }, { to: 'b522', w: 10 }]; edges.b522 = [{ to: 'a522', w: 10 }];
  for (let i = 0; i < 12; i++) { nodes['f' + i] = stop('F' + i, 'bus', 50, 0.3 * i, 0); edges['f' + i] = []; }
  return { nodes, edges };
}

test('routing-b: you are never told to board a bus and get off at the same stop', () => {
  const kit = engineKit(nearBusGraph());
  const o = pointAt(0, 0), d = pointAt(3000, 0);
  const res = kit.routeXY(o, d, null, 600);
  assert.ok(res, 'a route exists');
  assert.strictEqual(res.path[0], 'a522', 'the ride starts on 522, not on 10 followed by a change');
  const it = kit.buildItinerary(res);
  const rides = it.steps.filter(s => s.type === 'ride');
  assert.ok(rides.length >= 1 && rides.every(s => s.stops > 0), 'no ride of 0 stops: ' + JSON.stringify(rides.map(s => [s.ref, s.stops])));
});
test('routing-b: you are never told to board a bus and get off at the same stop (a starting stop cannot change)', () => {
  // 522 is beyond the 400 m door zone AND behind 12 nearer lines, so it is not a starting node by snapping; line 10 is,
  // and its stop is a change-walk from 522's. The route must exist as "walk, then 522": the change walk is part of the
  // access walk, never a 0-stop ride on 10.
  const g = nearBusGraph();
  g.nodes.a522 = stop('522', 'bus', 700, 0, 0);
  for (let i = 0; i < 12; i++) g.nodes['f' + i] = stop('F' + i, 'bus', 500, 0.3 * i, 0);
  const kit = engineKit(g);
  const res = kit.routeXY(pointAt(0, 0), pointAt(3000, 0), null, 600);
  assert.ok(res, 'the 522 route exists');
  assert.strictEqual(res.path[0], 'a522');
  assert.ok(Math.abs(res.oWalk - (45 / 80 + 1)) < 0.05, 'the access walk includes the change walk: ' + res.oWalk);
  const it = kit.buildItinerary(res), rides = it.steps.filter(s => s.type === 'ride');
  assert.ok(rides.length === 1 && rides[0].ref === '522' && rides[0].stops > 0, 'one ride on 522, no 0-stop leg');
  assert.ok(Math.abs(it.steps[0].mins - res.oWalk) < 1e-9, 'the first walk step shows the full walk');
});
test('routing-b: a line one change-walk past a starting stop is reachable even when beyond the cap', () => {
  // A's stop at 350 m is a starting node; B's stop is 170 m further (520 m), behind 12 other lines at 450 m.
  const nodes = { sA: stop('A', 'bus', 350, 0, 0), sB: stop('B', 'bus', 520, 0, 0), dB: stop('B', 'bus', 3000, 0, 6) };
  const edges = { sA: [{ to: 'sB', w: 2 }], sB: [{ to: 'sA', w: 2 }, { to: 'dB', w: 10 }], dB: [{ to: 'sB', w: 10 }] };
  for (let i = 0; i < 12; i++) { nodes['f' + i] = stop('F' + i, 'bus', 450, 0.3 * i, 0); edges['f' + i] = []; }
  const kit = engineKit({ nodes, edges });
  const res = kit.routeXY(pointAt(0, 0), pointAt(3000, 0), null, 600);
  assert.ok(res, 'the route on B exists');
  assert.strictEqual(res.path[0], 'sB');
  const rides = kit.buildItinerary(res).steps.filter(s => s.type === 'ride');
  assert.ok(rides.length === 1 && rides[0].ref === 'B' && rides[0].stops > 0, 'no 0-stop leg');
  assert.ok(Math.abs(res.oWalk - (350 / 80 + 2)) < 0.05, 'access walk = walk to the first stop + change walk: ' + res.oWalk);
});
test('routing-b: a route whose only ride is 0 stops is a walk', () => {
  const kit = engineKit({ nodes: { m4: stop('M4', 'subway', 30, 0, 7, 'Kadıköy') }, edges: { m4: [] } });
  const o = pointAt(0, 0), d = pointAt(60, 0);
  const it = kit.buildItinerary(kit.routeXY(o, d, null, 600));
  assert.strictEqual(it.steps.filter(s => s.type === 'ride').length, 1);
  assert.strictEqual(it.walkOnly, true);
  // and a real ride is not flagged
  const k2 = engineKit(nearBusGraph());
  const r2 = k2.buildItinerary(k2.routeXY(pointAt(0, 0), pointAt(3000, 0), null, 600));
  assert.ok(!r2.walkOnly);
});
test('routing-b: every bus line within 400 m of the door is a candidate', () => {
  const nodes = {};
  for (let i = 0; i < 30; i++) nodes['b' + i] = stop('B' + i, 'bus', 50 + i * 12, 0, 0);   // 50 .. 398 m
  nodes.mb = stop('34', 'brt', 900, 0, 0, 'Metrobüs');
  const kit = engineKit({ nodes, edges: {} });
  const got = kit.nearbyNodes(BASE[0], BASE[1], 1100, 12);
  assert.strictEqual(got.filter(e => nodes[e[0]].kind === 'bus').length, 30);
  assert.ok(got.some(e => e[0] === 'mb'), 'the Metrobüs stop is kept');
  // beyond 400 m the cap still applies
  const far = {}; for (let i = 0; i < 20; i++) far['x' + i] = stop('X' + i, 'bus', 500 + i * 20, 0, 0);
  assert.strictEqual(engineKit({ nodes: far, edges: {} }).nearbyNodes(BASE[0], BASE[1], 1100, 12).length, 12);
});
