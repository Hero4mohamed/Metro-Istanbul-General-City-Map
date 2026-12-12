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
 *     edges: { id: [ { to, w } ] }                                w in minutes; add BOTH directions yourself.
 *                                                                 A CHANGE edge built like the app's has its metres too:
 *                                                                 { to, w: 4 + m/80, xm: m } (use xfer(to, m) below);
 *                                                                 the engine then times it with changeMin at the rider's pace.
 *     waits: { ref: minutes | { exp, start, end } }               waitAt(ref) returns the number (default 5). The object form
 *                                                                 is time-dependent like the app's waitAt: exp while the line
 *                                                                 runs (start <= clock < end, minutes of the day), otherwise
 *                                                                 the minutes until the next start (at most 360).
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
    depDayType: () => 'wd',
    // V5.2 (B5): routeXY sets its day through useRouteDay (lifted below when the build has it); the default day is a weekday
    searchDay: () => 'wd', planDay: () => 'wd', _waitFacts: [], _routeDay: null, useRouteDay: d => d,
    waitAt: (ref, isBus, atMin) => {
      const w = ref in waits ? waits[ref] : 5;
      if (typeof w === 'number') return w;
      const now = ((atMin % 1440) + 1440) % 1440;
      const running = w.start <= w.end ? (now >= w.start && now < w.end) : (now >= w.start || now < w.end);
      if (running) return w.exp;
      let until = w.start - now; if (until < 0) until += 1440;
      return Math.min(360, until);
    },
    // V4.9 notice routing: nothing closed (routeXY reads .edges, .lines, .nodes)
    noticeRoutingNow: () => ({ edges: new Set(), lines: new Set(), nodes: new Set() }),
    accByStation: new Map(), fold: s => s,
    // buildItinerary's helpers: not under test here
    siblingBuses: () => [], legTerminus: () => null,
  };
  /* task 7e: routeXY's A* estimate for a bus stop reads BUS_SPEED. By default buses run at the top speed, so the estimate is the
     plain straight line at FASTEST_KMH, as before (these graphs' buses are not all at 18 km/h); a test sets it itself. */
  ctx.BUS_SPEED = ctx.FASTEST_KMH / 1.05;
  vm.createContext(ctx);
  // edgeMin (task 4) is lifted when the build has it, so the older tests still run against an older build
  const edgeMinSrc = APP.includes('function edgeMin(') ? fnSrcAll('edgeMin') : '';
  /* task 5: the option rules (applyShortBusRule, mergeDuplicates, walkOption and their helpers) live in the PLANOPTS block of
     13-planner.js; lifted when the build has it, so an older build fails only the tests that use them */
  const a5 = APP.indexOf('/* ==PLANOPTS-START== */'), b5 = APP.indexOf('/* ==PLANOPTS-END== */');
  const optsSrc = (a5 >= 0 && b5 > a5) ? APP.slice(a5, b5) +
    '\nthis.opts = { applyShortBusRule, mergeDuplicates, walkOption };' : '';
  ctx.lineByRef = {};
  const dayFnSrc = APP.includes('function useRouteDay(') ? fnSrcAll('useRouteDay') : '';
  vm.runInContext([region('ROUTERULES'), minHeapSrc(), edgeMinSrc, dayFnSrc, fnSrcAll('nearbyNodes'), fnSrcAll('routeXY'),
    fnSrcAll('buildItinerary'), 'this.api = { routeXY, nearbyNodes, buildItinerary };', optsSrc].join('\n'), ctx);
  return { ctx, ...ctx.api, ...(ctx.opts || {}) };
}
const xfer = (to, m) => ({ to, w: 4 + m / 80, xm: m });   // a change edge as the app builds it (TRANSFER_MIN + m/80 for old readers)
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
  // task 4: the street walk carries the 1.35 detour; the change edge here has no metres, so it keeps its graph minute
  assert.ok(Math.abs(res.oWalk - (45 * 1.35 / 80 + 1)) < 0.05, 'the access walk includes the change walk: ' + res.oWalk);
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
  assert.ok(Math.abs(res.oWalk - (350 * 1.35 / 80 + 2)) < 0.05, 'access walk = walk to the first stop + change walk: ' + res.oWalk);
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

/* ===================== task 4: honest costs =====================
 * Shown times are real minutes only (walks x1.35, station access, rides, change minutes, waits); the mode-pair change
 * penalty is search cost only. Waits are read on the REAL clock, at the moment you reach the boarding stop. */

test('routing-b: a bus-to-bus change must save real time to beat waiting for the direct bus', () => {
  // Direct: bus 22 from a stop 200 m away, wait 6, ride 10. Alternative: bus 30M from a stop 30 m away, 1 stop (wait 3,
  // ride 2), a 0 m change onto the same 22, wait 6, ride the last 1.5. The change saves about 4 real minutes, less than the
  // 7 a bus-to-bus change costs the search, so the direct bus wins.
  const nodes = {
    s22: stop('22', 'bus', 200, 0, 0), m22: stop('22', 'bus', 3500, 0, 1), d22: stop('22', 'bus', 5000, 0, 2),
    s30: stop('30M', 'bus', 30, 0, 0), t30: stop('30M', 'bus', 3500, 0, 1),
  };
  const edges = {
    s22: [{ to: 'm22', w: 8.5 }], m22: [{ to: 's22', w: 8.5 }, { to: 'd22', w: 1.5 }, xfer('t30', 0)], d22: [{ to: 'm22', w: 1.5 }],
    s30: [{ to: 't30', w: 2 }], t30: [{ to: 's30', w: 2 }, xfer('m22', 0)],
  };
  const kit = engineKit({ nodes, edges, waits: { '22': 6, '30M': 3 } });
  const res = kit.routeXY(pointAt(0, 0), pointAt(5000, 0), null, 600);
  assert.ok(res, 'a route exists');
  assert.deepStrictEqual([...res.path], ['s22', 'm22', 'd22'], 'the direct 22, not 30M and a change: ' + res.path.join('>'));
});

test('routing-b: the shown time contains no search penalty', () => {
  // walk 100 m to tram T9 "Alpha" (surface, 1 min access), ride 5, change 50 m to bus 77 (changeMin = 2), ride 4, walk 80 m.
  // Bus 77's first departure is 10:16, so the wait at the bus stop depends on WHEN you reach it.
  const nodes = {
    r0: stop('T9', 'tram', 100, 0, 0, 'Alpha'), r1: stop('T9', 'tram', 2000, 0, 1, 'Beta'),
    b1: stop('77', 'bus', 2000, 50, 0, 'Gamma'), b2: stop('77', 'bus', 4000, 50, 1, 'Delta'),
  };
  const edges = {
    r0: [{ to: 'r1', w: 5 }], r1: [{ to: 'r0', w: 5 }, xfer('b1', 50)],
    b1: [xfer('r1', 50), { to: 'b2', w: 4 }], b2: [{ to: 'b1', w: 4 }],
  };
  const kit = engineKit({ nodes, edges, waits: { T9: 3, '77': { exp: 6, start: 616, end: 1380 } } });
  const res = kit.routeXY(pointAt(0, 0), pointAt(4080, 50), null, 600);
  assert.ok(res, 'a route exists');
  assert.deepStrictEqual([...res.path], ['r0', 'r1', 'b1', 'b2']);
  const walkO = 100 * 1.35 / 80, walkD = 80 * 1.35 / 80, change = 2;
  const moving = walkO + 1 + 5 + change + 4 + walkD + 0;
  assert.ok(Math.abs(res.total - moving) < 1e-4, 'total = walks x1.35 + access + rides + changeMin, no +4: ' + res.total + ' vs ' + moving);
  assert.ok(Math.abs(res.oWalk - walkO) < 1e-4 && Math.abs(res.dWalk - walkD) < 1e-4, 'both walks carry the detour');
  assert.deepStrictEqual([...res.accessMin], [1, 0], 'tram 1 minute in, bus stop 0 out');
  // (1e-4: the test's metres-per-degree and the haversine differ by a few millimetres)
  // the real clock: at the bus stop at 600 + walkO + 1 + 3 (wait) + 5 + 2 (change walk) = 612.6875; first bus 616
  const busWait = 616 - (600 + walkO + 1 + 3 + 5 + change);
  assert.ok(Math.abs(res.waitTotal - (3 + busWait)) < 1e-4, 'the change wait is read when you reach the bus stop: ' + res.waitTotal);
  assert.ok(Math.abs(res.doorTotal - (moving + 3 + busWait)) < 1e-4);
});

test('routing-b: the search reads a change wait when you reach the stop, after the change walk', () => {
  // As above, but at Beta two buses go on: X (ride 4) runs only until 10:11.5, Y (ride 9) runs all day. You step off the tram
  // at 10:10.7 and reach X's stop at 10:12.7, after its last bus, so the trip must take Y. Asking about X at 10:10.7 (before
  // the change walk) would see it still running and pick it.
  const nodes = {
    r0: stop('T9', 'tram', 100, 0, 0, 'Alpha'), r1: stop('T9', 'tram', 2000, 0, 1, 'Beta'),
    x1: stop('X', 'bus', 2000, 50, 0, 'Gamma'), x2: stop('X', 'bus', 4000, 50, 1, 'Delta'),
    y1: stop('Y', 'bus', 2000, -50, 0, 'Epsilon'), y2: stop('Y', 'bus', 4000, -50, 1, 'Zeta'),
  };
  const edges = {
    r0: [{ to: 'r1', w: 5 }], r1: [{ to: 'r0', w: 5 }, xfer('x1', 50), xfer('y1', 50)],
    x1: [xfer('r1', 50), { to: 'x2', w: 4 }], x2: [{ to: 'x1', w: 4 }],
    y1: [xfer('r1', 50), { to: 'y2', w: 9 }], y2: [{ to: 'y1', w: 9 }],
  };
  const kit = engineKit({ nodes, edges, waits: { T9: 3, X: { exp: 6, start: 360, end: 611.5 }, Y: 6 } });
  const res = kit.routeXY(pointAt(0, 0), pointAt(4080, 0), null, 600);
  assert.ok(res, 'a route exists');
  assert.deepStrictEqual([...res.path], ['r0', 'r1', 'y1', 'y2'], 'Y, not the X that has stopped by then: ' + res.path.join('>'));
});

test('routing-b: a seeded start pays its own station access, after a plain street walk', () => {
  // Bus A's stop (1,080 m) is a starting node; Marmaray Yenikapı (1,120 m, beyond the 1,100 m door radius) is not, so it is
  // seeded through the 40 m change edge. The rider walks along the street past the bus stop and goes down into Yenikapı:
  // 1,120 m of street walk x1.35 (no 2-minute change floor), then Yenikapı's own 4 minutes, never the bus stop's 0.
  // Marmaray's first train is at 10:22: you reach the platform at 600 + 18.9 + 4 = 10:22.9, so the wait is the typical 6.
  // Reading it before the access minutes (10:18.9) would wait 3.1 for the first train.
  const nodes = { a: stop('A', 'bus', 1080, 0, 0, 'Bus stop'), y: stop('Marmaray', 'marmaray', 1120, 0, 0, 'Yenikapı'),
                  k: stop('Marmaray', 'marmaray', 6000, 0, 1, 'Bostancı') };
  const edges = { a: [xfer('y', 40)], y: [xfer('a', 40), { to: 'k', w: 6 }], k: [{ to: 'y', w: 6 }] };
  const kit = engineKit({ nodes, edges, waits: { A: 0, Marmaray: { exp: 6, start: 622, end: 1380 } } });
  const res = kit.routeXY(pointAt(0, 0), pointAt(6050, 0), null, 600);
  assert.ok(res, 'a route exists');
  assert.deepStrictEqual([...res.path], ['y', 'k'], 'the trip starts on the seeded Marmaray stop: ' + res.path.join('>'));
  const walk = 1080 * 1.35 / 80 + 40 * 1.35 / 80;
  assert.ok(Math.abs(res.oWalk - walk) < 1e-3, 'oWalk is the street walk x1.35, no change floor: ' + res.oWalk + ' vs ' + walk);
  assert.deepStrictEqual([...res.accessMin], [4, 1], "the seeded station's own access (deep Yenikapı 4), not the bus stop's 0");
  assert.ok(Math.abs(res.waitTotal - 6) < 1e-6, 'the wait is read at t0 + walk + access: ' + res.waitTotal);
  assert.ok(Math.abs(res.total - (walk + 4 + 6 + 1 + 50 * 1.35 / 80)) < 1e-3, 'total: ' + res.total);
  // The SEARCH reads that wait at the same moment. Add bus Q from a stop 30 m from the door, due now, riding 34.5 to the
  // door at the far end: 35.0 minutes door to door against Marmaray's 36.7, so Q wins. A search that read the Marmaray
  // wait before the access minutes would see 33.8 and wrongly pick Marmaray.
  const kit2 = engineKit({
    nodes: { ...nodes, q1: stop('Q', 'bus', 30, 0, 0, 'Q stop'), q2: stop('Q', 'bus', 6050, 0, 1, 'Q end') },
    edges: { ...edges, q1: [{ to: 'q2', w: 34.5 }], q2: [{ to: 'q1', w: 34.5 }] },
    waits: { A: 0, Q: 0, Marmaray: { exp: 6, start: 622, end: 1380 } },
  });
  const res2 = kit2.routeXY(pointAt(0, 0), pointAt(6050, 0), null, 600);
  assert.ok(res2, 'a route exists');
  assert.deepStrictEqual([...res2.path], ['q1', 'q2'], 'bus Q, door to door 35.0 against 36.7: ' + res2.path.join('>'));
});

test('routing-b: Marmaray at Yenikapı costs 4 minutes to reach from the street', () => {
  const nodes = { y: stop('Marmaray', 'marmaray', 100, 0, 0, 'Yenikapı'), k: stop('Marmaray', 'marmaray', 5000, 0, 1, 'Bostancı') };
  const kit = engineKit({ nodes, edges: { y: [{ to: 'k', w: 6 }], k: [{ to: 'y', w: 6 }] }, waits: { Marmaray: 4 } });
  const res = kit.routeXY(pointAt(0, 0), pointAt(5050, 0), null, 600);
  assert.ok(res, 'a route exists');
  assert.deepStrictEqual([...res.accessMin], [4, 1], 'deep Yenikapı 4 minutes down, surface Bostancı 1 minute up');
  assert.ok(Math.abs(res.total - (100 * 1.35 / 80 + 4 + 6 + 1 + 50 * 1.35 / 80)) < 1e-4, 'and the minutes are in the total: ' + res.total);
});

test("routing-b: a starting stop never changes vehicle, even just before a line's first departure", () => {
  // Bus A's stop is 30 m from the door and its bus is due now (wait 0); subway B's platform is 100 m away (2.5 min down).
  // B's first train is at 10:03. Walking straight to B you reach the platform at 10:04.2, after it starts: a typical wait.
  // "Board A, ride 0 stops, change to B" reaches B at 10:02.5 and waits half a minute for the first train, so it LOOKS
  // cheaper, but it is a walk dressed up as a ride. The source rule forbids it.
  const nodes = { u: stop('A', 'bus', 30, 0, 0, 'Bus stop'), v: stop('B', 'subway', 100, 0, 0, 'Platform'),
                  w: stop('B', 'subway', 3000, 0, 1, 'Far') };
  const edges = { u: [xfer('v', 70)], v: [xfer('u', 70), { to: 'w', w: 5 }], w: [{ to: 'v', w: 5 }] };
  const kit = engineKit({ nodes, edges, waits: { A: 0, B: { exp: 10, start: 603, end: 1380 } } });
  const res = kit.routeXY(pointAt(0, 0), pointAt(3000, 0), null, 600);
  assert.ok(res, 'a route exists');
  assert.strictEqual(res.path[0], 'v', 'the trip starts on B: ' + res.path.join('>'));
  const rides = kit.buildItinerary(res).steps.filter(s => s.type === 'ride');
  assert.ok(rides.every(s => s.stops > 0), 'no 0-stop ride: ' + JSON.stringify(rides.map(s => [s.ref, s.stops])));
});

/* waitKit: the app's own waitFacts / waitAt with the real İstanbul timing table (LINE_TIMING_IST), lineTiming and lineHours,
 * lifted from the built page. Only the day type is stubbed (a weekday), so the test does not depend on today's date. */
function waitKit() {
  const lt = /const LINE_TIMING_IST = (\{[\s\S]*?\n\});/.exec(APP);
  assert.ok(lt, 'LINE_TIMING_IST not found');
  const cap = /const WAIT_CAP_MIN = (\d+);/.exec(APP);
  assert.ok(cap, 'WAIT_CAP_MIN not found');
  const ctx = {
    Math, Object, Date, HAS: { lineTiming: true }, lineByRef: { M2: { kind: 'subway' } }, DISRUPTIONS: [],
    disruptionActive: () => true, SCHEDULE: {}, HW_FALLBACK: {}, KIND: {}, _routeDay: null,
    depDayType: () => 'wd', WAIT_HORIZON: 360, WAIT_CAP_MIN: +cap[1], _waitFacts: [],
    _lineTimingMemo: Object.create(null), _lineHoursMemo: Object.create(null),
  };
  vm.createContext(ctx);
  const keySrc = APP.includes('function waitKey(') ? fnSrcAll('waitKey') : '';
  vm.runInContext(['const LINE_TIMING_IST = ' + lt[1] + ';', 'const LINE_TIMING = LINE_TIMING_IST;', region('ROUTERULES'),
    fnSrcAll('expectedWaitFor'), fnSrcAll('lineTiming'), fnSrcAll('lineHours'), keySrc, fnSrcAll('waitFacts'), fnSrcAll('waitAt'),
    'this.api = { waitAt, LINE_TIMING_IST };'].join('\n'), ctx);
  return ctx.api;
}
test('routing-b: rail waits follow the rush hour', () => {
  const w = waitKit();
  const peak = w.waitAt('M2', false, 8 * 60 + 30, 0), off = w.waitAt('M2', false, 14 * 60, 0);
  assert.ok(peak < off, 'M2 at 08:30 (' + peak + ') waits less than at 14:00 (' + off + ')');
  assert.strictEqual(peak, w.LINE_TIMING_IST.M2.peak / 2, 'half the peak headway');
  assert.strictEqual(off, w.LINE_TIMING_IST.M2.off / 2, 'half the off-peak headway');
  assert.strictEqual(w.waitAt('M2', false, 8 * 60 + 30, 0), peak, 'and the cached answer is the peak one again');
});

test('routing-b: the hub and deep-station names, as the data spells them, are recognised', () => {
  /* Every name is read OUT OF the built page's İstanbul lines (H.cities()), by line and station, and that string is what goes
   * through hubOf / stationAccessMin. Checked 23 Nov 2026: M2's station at Mecidiyeköy is called "Şişli" in the data. */
  const ist = H.cities().istanbul.lines;
  const named = (ref, name) => {
    const line = ist.find(l => l.ref === ref);
    assert.ok(line, 'İstanbul line ' + ref + ' is in the data');
    const s = (line.stations || []).find(x => x.name === name);
    assert.ok(s, ref + ' has a station called "' + name + '" in the data');
    return s;
  };
  const hubs = {
    yenikapi:    [['M1A', 'Yenikapı'], ['M1B', 'Yenikapı'], ['M2', 'Yenikapı'], ['Marmaray', 'Yenikapı'], ['T6', 'Yenikapı']],
    uskudar:     [['M5', 'Üsküdar'], ['Marmaray', 'Üsküdar'], ['Üsküdar–Kabataş', 'Üsküdar']],
    ayrilik:     [['M4', 'Ayrılık Çeşmesi'], ['Marmaray', 'Ayrılık Çeşmesi']],
    gayrettepe:  [['M2', 'Gayrettepe'], ['M11', 'Gayrettepe']],
    mecidiyekoy: [['M7', 'Mecidiyeköy'], ['M2', 'Şişli'], ['Metrobüs', 'Mecidiyeköy']],
    taksim:      [['M2', 'Şişhane'], ['M2', 'Taksim'], ['F1', 'Taksim'], ['T2', 'Taksim']],
    kabatas:     [['T1', 'Kabataş'], ['F1', 'Kabataş'], ['Kadıköy–Kabataş', 'Kabataş']],
    sirkeci:     [['Marmaray', 'Sirkeci'], ['T1', 'Sirkeci'], ['T6', 'Sirkeci']],
    zeytinburnu: [['M1A', 'Zeytinburnu'], ['T1', 'Zeytinburnu'], ['Metrobüs', 'Zeytinburnu']],
    mahmutbey:   [['M3', 'Mahmutbey'], ['M7', 'Mahmutbey']],
  };
  for (const key in hubs) for (const [ref, name] of hubs[key]) {
    const s = named(ref, name);
    assert.strictEqual(k.hubOf(s.name), key, ref + ' "' + s.name + '" is in the ' + key + ' hub');
  }
  // Marmaray: exactly the five tunnel stations are deep (4 minutes), every other Marmaray station in the data is surface (1)
  const deep = ['Kazlıçeşme', 'Yenikapı', 'Sirkeci', 'Üsküdar', 'Ayrılık Çeşmesi'];
  for (const n of deep) assert.strictEqual(k.stationAccessMin('Marmaray', 'marmaray', named('Marmaray', n).name), 4, n + ' is deep');
  const marmaray = ist.find(l => l.ref === 'Marmaray').stations;
  assert.deepStrictEqual(marmaray.filter(s => k.stationAccessMin('Marmaray', 'marmaray', s.name) === 4).map(s => s.name).sort(),
    deep.slice().sort(), 'no other Marmaray station is deep');
  // the M7 <-> M2 change at Mecidiyeköy is a hub change between two underground lines
  assert.strictEqual(k.changeMin(named('M7', 'Mecidiyeköy').name, 'subway', 'M7', named('M2', 'Şişli').name, 'subway', 'M2', 220, 80), 220 * 1.35 / 80);  // V5.2 (A1): 3.0 is floored by the 220 m street walk
  // Marmaray's Zeytinburnu-Fişekhane is about 2 km from the Zeytinburnu interchange: a surface stop, not part of it
  const fis = named('Marmaray', 'Zeytinburnu-Fişekhane');
  assert.strictEqual(k.hubOf(fis.name), null);
  assert.strictEqual(k.stationAccessMin('Marmaray', 'marmaray', fis.name), 1);
});

/* ===================== task 7f2: the missing hubs (Neon's list, owner "go all out") ===================== */

/* Every station is read OUT OF the built page's live İstanbul lines (planned lines are not routed), by line and name, as in the
 * Task 4 test above. Checked 29 Nov 2026: M4's station is "Ünalan" and the Metrobüs stop beside it "Uzunçayır" (313 m); M1A's
 * is "Bakırköy-İncirli" and M3's "İncirli"; M3's station at Bakırköy is "Özgürlük Meydanı" (M3 "Bakırköy Sahil" is about 0.9 km away
 * and is not part of it); M11's and M7's are both "Kağıthane"; B2 shares Marmaray's "Halkalı" platform point. */
const HUBS_7F2 = {
  unalan:       [['M4', 'Ünalan'], ['Metrobüs', 'Uzunçayır']],
  altunizade:   [['M5', 'Altunizade'], ['Metrobüs', 'Altunizade']],
  incirli:      [['M1A', 'Bakırköy-İncirli'], ['M3', 'İncirli'], ['Metrobüs', 'İncirli']],
  bakirkoy:     [['Marmaray', 'Bakırköy'], ['M3', 'Özgürlük Meydanı']],
  kagithane:    [['M7', 'Kağıthane'], ['M11', 'Kağıthane']],
  halkali:      [['Marmaray', 'Halkalı'], ['M11', 'Halkalı'], ['B2', 'Halkalı']],
  sogutlucesme: [['Marmaray', 'Söğütlüçeşme'], ['Metrobüs', 'Söğütlüçeşme']],
};
function live7f2(ref, name) {
  const line = H.cities().istanbul.lines.find(l => l.ref === ref && l.scope !== 'planned');
  assert.ok(line, 'live İstanbul line ' + ref + ' is in the data');
  const s = (line.stations || []).find(x => x.name === name);
  assert.ok(s, ref + ' has a station called "' + name + '" in the data');
  return { ref, kind: line.kind, name: s.name, lat: s.lat, lng: s.lng };
}
const walk7f2 = (a, b) => Math.max(2, metres7f2(a, b) * 1.35 / 80);   // V5.2 (A1): the street walk at pace 80
function metres7f2(a, b) {
  const rad = d => d * Math.PI / 180, R = 6371000, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat/2)**2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng/2)**2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

test('routing-b: (7f2) the missing hubs, as the data spells them, are recognised', () => {
  for (const key in HUBS_7F2) {
    const members = HUBS_7F2[key].map(([ref, name]) => live7f2(ref, name));
    for (const s of members) assert.strictEqual(k.hubOf(s.name), key, s.ref + ' "' + s.name + '" is in the ' + key + ' hub');
    // every pair is close enough for the graph's change edge (TRANSFER_M 400 m), so the hub time is actually used
    for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++)
      assert.ok(metres7f2(members[i], members[j]) < 400, key + ': ' + members[i].ref + ' and ' + members[j].ref + ' are within 400 m');
  }
  // two Bakırköy names that are NOT the Özgürlük Meydanı interchange: M1A's Bakırköy-İncirli is the İncirli hub, M3's Bakırköy
  // Sahil is no hub
  assert.strictEqual(k.hubOf(live7f2('M1A', 'Bakırköy-İncirli').name), 'incirli');
  assert.strictEqual(k.hubOf(live7f2('M3', 'Bakırköy Sahil').name), null);
});

test('routing-b: (7f2) a change at a missing hub is timed by its hub class', () => {
  const ch = (a, b) => k.changeMin(a.name, a.kind, a.ref, b.name, b.kind, b.ref, metres7f2(a, b), 80);
  const s = (ref, name) => live7f2(ref, name);
  // underground <-> underground: 3.0 (ESTIMATE)
  assert.ok(Math.abs(ch(s('M7', 'Kağıthane'), s('M11', 'Kağıthane')) - walk7f2(s('M7', 'Kağıthane'), s('M11', 'Kağıthane'))) < 1e-9, 'Kağıthane M7 <-> M11: V5.2 (A1) floors the 3.0 hub time at its ~299 m walk');
  /* V5.2 Task 8: at its real ~299 m the walk (5.05 min) is shown hub or no hub, so the line above cannot tell whether Kağıthane is
     a hub at all. Timed as if 100 m apart (a 1.7-minute walk), the class shows: the hub's 3.0, not the street walk's 2-minute floor. */
  const k7 = s('M7', 'Kağıthane'), k11 = s('M11', 'Kağıthane');
  assert.strictEqual(k.changeMin(k7.name, k7.kind, k7.ref, k11.name, k11.kind, k11.ref, 100, 80), 3, 'Kağıthane M7 <-> M11 is the 3.0 underground hub class');
  assert.strictEqual(ch(s('M1A', 'Bakırköy-İncirli'), s('M3', 'İncirli')), 3, 'İncirli M1A <-> M3');
  // underground <-> surface: 4.5 (ESTIMATE); the Gebze-Halkalı Marmaray stops and the Metrobüs are surface (Task 4 list)
  assert.ok(Math.abs(ch(s('M4', 'Ünalan'), s('Metrobüs', 'Uzunçayır')) - walk7f2(s('M4', 'Ünalan'), s('Metrobüs', 'Uzunçayır'))) < 1e-9, 'Ünalan M4 <-> Uzunçayır Metrobüs: V5.2 (A1) floors the 4.5 hub time at its ~313 m walk');
  assert.ok(Math.abs(ch(s('Metrobüs', 'Uzunçayır'), s('M4', 'Ünalan')) - walk7f2(s('M4', 'Ünalan'), s('Metrobüs', 'Uzunçayır'))) < 1e-9, 'and the other way');
  assert.strictEqual(ch(s('M5', 'Altunizade'), s('Metrobüs', 'Altunizade')), 4.5, 'Altunizade M5 <-> Metrobüs');
  assert.strictEqual(ch(s('M3', 'İncirli'), s('Metrobüs', 'İncirli')), 4.5, 'İncirli M3 <-> Metrobüs');
  assert.strictEqual(ch(s('M1A', 'Bakırköy-İncirli'), s('Metrobüs', 'İncirli')), 4.5, 'İncirli M1A <-> Metrobüs');
  assert.strictEqual(ch(s('M3', 'Özgürlük Meydanı'), s('Marmaray', 'Bakırköy')), 4.5, 'Özgürlük Meydanı M3 <-> Marmaray Bakırköy');
  assert.strictEqual(ch(s('M11', 'Halkalı'), s('Marmaray', 'Halkalı')), 4.5, 'Halkalı M11 <-> Marmaray');
  assert.strictEqual(ch(s('M11', 'Halkalı'), s('B2', 'Halkalı')), 4.5, 'Halkalı M11 <-> B2');
  // surface <-> surface inside a hub: the street walk x1.35, 2-minute floor (Söğütlüçeşme: both surface today)
  const mar = s('Marmaray', 'Söğütlüçeşme'), mb = s('Metrobüs', 'Söğütlüçeşme');
  assert.ok(Math.abs(ch(mar, mb) - Math.max(2, metres7f2(mar, mb) * 1.35 / 80)) < 1e-9, 'Söğütlüçeşme Marmaray <-> Metrobüs');
  // two different hubs are not one hub: M1A's Bakırköy-İncirli and Marmaray's Bakırköy (about 1.8 km apart) timed as if 100 m
  // apart get the street walk's 2-minute floor, not a hub time
  const bi = s('M1A', 'Bakırköy-İncirli'), bm = s('Marmaray', 'Bakırköy');
  assert.strictEqual(k.changeMin(bi.name, bi.kind, bi.ref, bm.name, bm.kind, bm.ref, 100, 80), 2, 'İncirli and Bakırköy are two hubs');
});

/* ===================== task 5: short hops, door-to-door order, one card per street, a walk option ===================== */

test('routing-b: an option with missing coordinates or no legs is never the same as another', () => {
  const a = [{ mode:'bus', fromLat:41.0430, fromLng:29.0055, toLat:41.0474, toLng:29.0270 }];
  assert.strictEqual(k.sameOption(a, [{ ...a[0], fromLat:NaN }]), false, 'NaN boarding coordinates');
  assert.strictEqual(k.sameOption(a, [{ ...a[0], toLat:undefined }]), false, 'missing alighting coordinates');
  assert.strictEqual(k.sameOption([{ mode:'bus' }], [{ mode:'bus' }]), false, 'no coordinates on either side');
  assert.strictEqual(k.sameOption([], []), false, 'two walks (no legs) are not one option');
});

test('routing-b: the default order is door to door', () => {
  const src = fnSrcAll('sortOptsByPref');
  assert.ok(!/a\.it\.total\s*-\s*b\.it\.total/.test(src), 'no branch compares the moving time alone');
  const run = (routePref) => {
    const ctx = { optSort:'pref', routePref, currentOptIdx:3, optWalkMin: () => 0, optFare: () => 0,
                  currentOpts:[{ it:{ total:60, doorTotal:70, transfers:0 } }, { it:{ total:62, doorTotal:66, transfers:0 } }] };
    vm.createContext(ctx);
    vm.runInContext(src + '\nsortOptsByPref();', ctx);
    return ctx;
  };
  const fast = run('fast');
  assert.strictEqual(fast.currentOpts[0].it.doorTotal, 66, 'Best: 66 door to door before 70, although its moving time is longer');
  assert.strictEqual(fast.currentOptIdx, 0);
  assert.strictEqual(run('easy').currentOpts[0].it.doorTotal, 66, 'Fewest changes: same changes, then door to door');
});

/* Hand-built trips for the short-bus rule. The kit's door radius (ACCESS) is cut to 200 m so the hop is the only way on. */
function hopKit(kind, extra) {
  const nodes = {}, edges = {}, waits = {};
  if (kind === 'first') {           // bus H (1 stop, 350 m) then tram T
    Object.assign(nodes, { h1: stop('H', 'bus', 30, 0, 0, 'Hop start'), h2: stop('H', 'bus', 380, 0, 1, 'Hop end'),
                           t1: stop('T', 'tram', 390, 0, 0, 'Tram A'), t2: stop('T', 'tram', 4000, 0, 1, 'Tram B') });
    Object.assign(edges, { h1: [{ to: 'h2', w: 2 }], h2: [{ to: 'h1', w: 2 }, xfer('t1', 10)],
                           t1: [xfer('h2', 10), { to: 't2', w: 8 }], t2: [{ to: 't1', w: 8 }] });
    Object.assign(waits, { H: 4, T: 3 });
  } else if (kind === 'middle') {   // tram A, bus H (2 stops, 300 m), tram B
    Object.assign(nodes, { a1: stop('A', 'tram', 50, 0, 0, 'A start'), a2: stop('A', 'tram', 3000, 0, 1, 'A end'),
                           h1: stop('H', 'bus', 3000, 20, 0, 'Hop start'), h2: stop('H', 'bus', 3300, 20, 2, 'Hop end'),
                           b1: stop('B', 'tram', 3300, 35, 0, 'B start'), b2: stop('B', 'tram', 7000, 35, 1, 'B end') });
    Object.assign(edges, { a1: [{ to: 'a2', w: 6 }], a2: [{ to: 'a1', w: 6 }, xfer('h1', 20)],
                           h1: [xfer('a2', 20), { to: 'h2', w: 3 }], h2: [{ to: 'h1', w: 3 }, xfer('b1', 15)],
                           b1: [xfer('h2', 15), { to: 'b2', w: 7 }], b2: [{ to: 'b1', w: 7 }] });
    Object.assign(waits, { A: 2, H: 6, B: 3 });
  } else if (kind === 'last') {     // tram T then bus H (1 stop, 350 m)
    Object.assign(nodes, { t1: stop('T', 'tram', 50, 0, 0, 'Tram A'), t2: stop('T', 'tram', 4000, 0, 1, 'Tram B'),
                           h1: stop('H', 'bus', 4010, 0, 0, 'Hop start'), h2: stop('H', 'bus', 4360, 0, 1, 'Hop end') });
    Object.assign(edges, { t1: [{ to: 't2', w: 8 }], t2: [{ to: 't1', w: 8 }, xfer('h1', 10)],
                           h1: [xfer('t2', 10), { to: 'h2', w: 2 }], h2: [{ to: 'h1', w: 2 }] });
    Object.assign(waits, { T: 3, H: 4 });
  } else {                          // 'only': one bus, 2 stops, 470 m, wait 8
    Object.assign(nodes, { h1: stop('H', 'bus', 30, 0, 0, 'Hop start'), h2: stop('H', 'bus', 500, 0, 2, 'Hop end') });
    Object.assign(edges, { h1: [{ to: 'h2', w: 3 }], h2: [{ to: 'h1', w: 3 }] });
    Object.assign(waits, { H: 8 });
  }
  const kit = engineKit({ nodes, edges, waits });
  kit.ctx.ACCESS = 200;
  if (extra) extra(kit);
  return kit;
}
const ridesOf = it => [...it.steps.filter(s => s.type === 'ride').map(s => s.ref)];   // spread: the vm realm's arrays are not this realm's
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-3, msg + ': ' + a + ' vs ' + b);
const nodeAt = (kit, id) => { const m = kit.ctx.nodeMeta[id]; return [m.lat, m.lng]; };

test('routing-b: a 1-stop bus hop that walking beats is shown as a walk', () => {
  const W = m => m * 1.35 / 80;
  // FIRST leg: H 1 stop, 350 m (walk 5.9) against wait 4 + ride 2 + 2. The access walk now goes from the door to where the hop
  // ended, then along the street to the tram (390 m x1.35), and the tram's own 1 minute of access.
  { const kit = hopKit('first'), o = pointAt(0, 0), d = pointAt(4050, 0);
    const res = kit.routeXY(o, d, null, 600);
    assert.deepStrictEqual([...res.path], ['h1', 'h2', 't1', 't2'], 'the engine rides the hop');
    const it = kit.applyShortBusRule(res, kit.buildItinerary(res));
    assert.deepStrictEqual(ridesOf(it), ['T'], 'the hop is gone');
    assert.strictEqual(it.transfers, 0);
    assert.strictEqual(it.steps[0].type, 'walk');
    near(it.steps[0].mins, W(380) + W(10) + 1, 'the access walk reaches the tram by the street, plus its 1 minute to the platform (task 6)');
    near(it.total, W(390) + 1 + 8 + 1 + W(50), 'total re-costed: walk + tram access + ride + access + walk');
    near(it.waitTotal, 3, 'only the tram wait');
    near(it.doorTotal, it.total + 3, 'door time recomputed');
    assert.ok(it.doorTotal < res.doorTotal, 'and it is quicker than the hop: ' + it.doorTotal + ' vs ' + res.doorTotal);
    assert.deepStrictEqual([...it.res.path], ['t1', 't2'], 'the drawn path starts at the tram'); }
  // MIDDLE leg: H 2 stops, 300 m (walk 5.1) against wait 6 + ride 3 + 2. The two changes join into one walk A end -> B start.
  { const kit = hopKit('middle'), o = pointAt(0, 0), d = pointAt(7050, 35);
    const res = kit.routeXY(o, d, null, 600);
    assert.deepStrictEqual([...res.path], ['a1', 'a2', 'h1', 'h2', 'b1', 'b2']);
    const it = kit.applyShortBusRule(res, kit.buildItinerary(res));
    assert.deepStrictEqual(ridesOf(it), ['A', 'B']);
    assert.strictEqual(it.transfers, 1, 'one change, A to B');
    assert.strictEqual(it.steps.filter(s => s.type === 'transfer').length, 1, 'one change step between the two trams');
    const ch = Math.max(2, W(kit.ctx.metersBetween(nodeAt(kit, 'a2'), nodeAt(kit, 'b1'))));
    near(it.total, W(50) + 1 + 6 + ch + 7 + 1 + W(50), 'total with the joined change walk');
    near(it.waitTotal, 2 + 3, 'waits for A and B only'); }
  // LAST leg: the egress walk goes from where the tram stops to where the hop would have started, then to the door.
  { const kit = hopKit('last'), o = pointAt(0, 0), d = pointAt(4380, 0);
    const res = kit.routeXY(o, d, null, 600);
    assert.deepStrictEqual([...res.path], ['t1', 't2', 'h1', 'h2']);
    const it = kit.applyShortBusRule(res, kit.buildItinerary(res));
    assert.deepStrictEqual(ridesOf(it), ['T']);
    const last = it.steps[it.steps.length - 1];
    assert.ok(last.type === 'walk' && last.dest, 'ends with the walk to the door');
    near(last.mins, W(10) + W(370) + 1, 'egress walk past the hop start, plus the tram exit minute (task 6)');
    near(it.total, W(50) + 1 + 8 + 1 + W(380), 'total: the tram exit minute stays'); }
  // ONLY leg: a route whose last ride disappears is the walk option, door to door.
  { const kit = hopKit('only'), o = pointAt(0, 0), d = pointAt(520, 0);
    const res = kit.routeXY(o, d, null, 600);
    assert.deepStrictEqual([...res.path], ['h1', 'h2']);
    const it = kit.applyShortBusRule(res, kit.buildItinerary(res));
    assert.strictEqual(it.walkOnly, true);
    assert.deepStrictEqual([...it.steps.map(s => s.type)], ['walk'], 'only a walk');
    near(it.total, W(520), 'door to door x1.35'); }
});

test('routing-b: step-free keeps the short bus', () => {
  const kit = hopKit('first', kk => { kk.ctx.stepFreePref = true; });
  const res = kit.routeXY(pointAt(0, 0), pointAt(4050, 0), null, 600);
  const it = kit.applyShortBusRule(res, kit.buildItinerary(res));
  assert.deepStrictEqual(ridesOf(it), ['H', 'T'], 'the bus stays');
  near(it.doorTotal, res.doorTotal, 'and so does the time');
});

test('routing-b: 46T and 46KT on the same street are one card that names both', () => {
  const kit = engineKit({ nodes: {}, edges: {} });
  const ride = (ref, dLat) => ({ type:'ride', ref, bus:true, stops:4, fromLat:41.0370 + dLat, fromLng:28.9850, toLat:41.0505, toLng:28.9945 });
  const opt = (ref, door, dLat) => ({ it: { steps:[ride(ref, dLat || 0)], total:door - 5, doorTotal:door, transfers:0 }, res:{}, sig:'b' + ref });
  const m = kit.mergeDuplicates([opt('46T', 27), opt('46KT', 28, 0.0004), opt('54K', 29, 0.01)]);
  assert.strictEqual(m.length, 2, 'two cards: 46T (or 46KT) and 54K');
  assert.strictEqual(m[0].it.steps[0].ref, '46T', 'the quicker one is kept');
  assert.deepStrictEqual([...m[0].it.also], ['46KT']);
  assert.ok(!m[1].it.also || !m[1].it.also.length, '54K stands alone');
  const r = kit.mergeDuplicates([opt('46T', 28), opt('46KT', 27)]);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].it.steps[0].ref, '46KT', 'the lower door time wins whichever came first');
  assert.deepStrictEqual([...r[0].it.also], ['46T']);
});

/* Task 7d (C4): the app's real siblingBuses (and the routing skip list it reads) put on a kit, over a hand-made BUS_GRAPH
 * ({ ref, stops:[[lat, lng, name], ...] }), in place of engineKit's "no siblings" stub. */
function withRealSiblings(kit, busGraph, cityId) {
  Object.assign(kit.ctx, { BUS_GRAPH: busGraph, CITY_ID: cityId || 'istanbul', trCmp: (x, y) => (x < y ? -1 : x > y ? 1 : 0) });
  const decl = APP.match(/const ROUTE_SKIP_BUS_REFS = [^\n]*\n/);
  assert.ok(decl, 'the ROUTE_SKIP_BUS_REFS declaration was not found');
  // routeSkipsBus is lifted when the build has it, so an older build fails on the assertions, not on a missing function
  const skipSrc = APP.includes('function routeSkipsBus(') ? fnSrcAll('routeSkipsBus') + '\n' : '';
  vm.runInContext(decl[0] + skipSrc + fnSrcAll('siblingBuses') + '\nthis.siblingBuses = siblingBuses;', kit.ctx);
  return kit;
}
const P2 = (n, e, name) => { const p = pointAt(n, e); return [p.lat, p.lng, name || '']; };
/* a single-bus option, boarding at (n0, e0) and getting off at (n1, e1), metres from BASE */
const busOpt = (ref, door, n0, e0, n1, e1) => { const a = pointAt(n0, e0), b = pointAt(n1, e1);
  return { it: { steps:[{ type:'ride', ref, bus:true, stops:4, fromLat:a.lat, fromLng:a.lng, toLat:b.lat, toLng:b.lng }],
                 total:door - 5, doorTotal:door, transfers:0 }, res:{}, sig:'b' + ref }; };

test('routing-b: parallel buses at neighbouring bays more than 120 m apart are one card (G2: 48N and 46KT)', () => {
  // G2 as measured: the two boarding bays are 264 m apart, both get off at the same stop; each line stops near both ends of
  // the other's ride, so each is among the other's sibling buses
  const kit = withRealSiblings(engineKit({ nodes: {}, edges: {} }), [
    { ref: '48N',  stops: [P2(0, 0), P2(600, 0), P2(1250, 0)] },
    { ref: '46KT', stops: [P2(-264, 0), P2(600, 20), P2(1250, 0)] },
  ]);
  const m = kit.mergeDuplicates([busOpt('48N', 29.3, 0, 0, 1250, 0), busOpt('46KT', 30.2, -264, 0, 1250, 0)]);
  assert.strictEqual(m.length, 1, 'one card, not two: ' + m.map(x => x.sig).join(','));
  assert.strictEqual(m[0].it.steps[0].ref, '48N', 'the quicker one is kept');
  assert.deepStrictEqual([...m[0].it.also], ['46KT'], 'and names the other ("48N or 46KT")');
  const r = kit.mergeDuplicates([busOpt('48N', 31, 0, 0, 1250, 0), busOpt('46KT', 30.2, -264, 0, 1250, 0)]);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].it.steps[0].ref, '46KT', 'the lower door time wins whichever came first');
  assert.deepStrictEqual([...r[0].it.also], ['48N']);
});

test('routing-b: buses on different streets stay separate cards', () => {
  const kit = withRealSiblings(engineKit({ nodes: {}, edges: {} }), [
    { ref: 'A', stops: [P2(0, 0), P2(1000, 0), P2(2000, 0)] },
    { ref: 'B', stops: [P2(0, 1000), P2(1000, 1000), P2(2000, 1000)] },          // a street 1 km east: no stop near A's
    // C passes both of A's stops, but its own ride boards 1.5 km further south, where A never stops: one way only
    { ref: 'C', stops: [P2(-1500, 0), P2(0, 0), P2(2000, 0)] },
  ]);
  const m = kit.mergeDuplicates([busOpt('A', 20, 0, 0, 2000, 0), busOpt('B', 21, 0, 1000, 2000, 1000)]);
  assert.strictEqual(m.length, 2, 'boarding and alighting stops that do not overlap: two cards');
  assert.ok(m.every(x => !x.it.also || !x.it.also.length), 'neither names the other');
  const c = kit.mergeDuplicates([busOpt('A', 20, 0, 0, 2000, 0), busOpt('C', 25, -1500, 0, 2000, 0)]);
  assert.strictEqual(c.length, 2, 'C is among A\'s siblings but A is not among C\'s: two cards');
});

test('routing-b: buses on a parallel avenue 200-350 m away stay separate cards, even when each names the other', () => {
  // task 7d fix round 1: avenue Q runs 200 m east of avenue P, so each line stops within 300 m of both ends of the other's ride
  // (mutual siblings), but neither end is a neighbouring bay: "P or Q" would hide Q's own bay and walk
  const kit = withRealSiblings(engineKit({ nodes: {}, edges: {} }), [
    { ref: 'P', stops: [P2(0, 0), P2(1000, 0), P2(2000, 0)] },
    { ref: 'Q', stops: [P2(0, 200), P2(1000, 200), P2(2000, 200)] },
    { ref: 'R', stops: [P2(0, 330), P2(1000, 330), P2(2000, 330)] },          // a street 330 m east
    { ref: 'S', stops: [P2(150, 160), P2(1000, 160), P2(2100, 280)] },        // ends 218 m and 297 m from P's
  ]);
  const sib = (n0, e0, n1, e1, ex) => [...kit.ctx.siblingBuses(P2(n0, e0).slice(0, 2), P2(n1, e1).slice(0, 2), ex)];
  assert.ok(sib(0, 0, 2000, 0, 'P').includes('Q') && sib(0, 200, 2000, 200, 'Q').includes('P'), 'P and Q do name each other');
  assert.strictEqual(kit.mergeDuplicates([busOpt('P', 20, 0, 0, 2000, 0), busOpt('Q', 21, 0, 200, 2000, 200)]).length, 2,
    'a 200 m avenue, both ends 200 m apart: two cards');
  assert.strictEqual(kit.mergeDuplicates([busOpt('P', 20, 0, 0, 2000, 0), busOpt('R', 21, 0, 330, 2000, 330)]).length, 2,
    'a 330 m street: two cards');
  assert.ok(sib(150, 160, 2100, 280, 'S').includes('P') && sib(0, 0, 2000, 0, 'P').includes('S'), 'P and S name each other');
  assert.strictEqual(kit.mergeDuplicates([busOpt('P', 20, 0, 0, 2000, 0), busOpt('S', 21, 150, 160, 2100, 280)]).length, 2,
    'ends 150-300 m apart: two cards');
});

test('routing-b: once parallel buses are one card, the search goes on to a different route', () => {
  // 48N and 46KT on one street (bays 264 m apart, the same stop at the end), and a slower tram X that is a different route.
  // With room for two cards, the two buses used to fill both and X was never offered.
  const nodes = {
    n1: stop('48N', 'bus', 50, 0, 0, 'Bay 1'), n2: stop('48N', 'bus', 2950, 0, 4, 'End'),
    k1: stop('46KT', 'bus', -214, 0, 0, 'Bay 2'), k2: stop('46KT', 'bus', 2950, 0, 4, 'End'),
    x1: stop('X', 'tram', 60, 30, 0, 'Tram A'), x2: stop('X', 'tram', 2950, 30, 1, 'Tram B'),
  };
  const edges = { n1: [{ to: 'n2', w: 10 }], n2: [{ to: 'n1', w: 10 }], k1: [{ to: 'k2', w: 10.5 }], k2: [{ to: 'k1', w: 10.5 }],
                  x1: [{ to: 'x2', w: 20 }], x2: [{ to: 'x1', w: 20 }] };
  const kit = withRealSiblings(optionsKit({ nodes, edges, waits: { X: 3 } }), [
    { ref: '48N', stops: [P2(50, 0), P2(1500, 0), P2(2950, 0)] },
    { ref: '46KT', stops: [P2(-214, 0), P2(1500, 15), P2(2950, 0)] },
  ]);
  const opts = kit.routeOptions(pointAt(0, 0), pointAt(3000, 0), 2);
  const lines = [...opts.map(x => x.it.steps.filter(s => s.type === 'ride').map(s => s.ref).join('>'))];
  assert.deepStrictEqual(lines, ['48N', 'X'], 'the bus card and the tram: ' + JSON.stringify(lines));
  assert.deepStrictEqual([...opts[0].it.also], ['46KT']);
});

test('routing-b: a short trip offers walking', () => {
  const kit = engineKit({ nodes: {}, edges: {} });
  const o = pointAt(0, 0);
  const w = kit.walkOption(o, pointAt(1000, 0));
  assert.ok(w, '1.0 km: 16.9 minutes on foot');
  near(w.it.total, 1000 * 1.35 / 80, "straight line x1.35 at the rider's pace");
  assert.strictEqual(w.it.walkOnly, true);
  assert.deepStrictEqual([...w.it.steps.map(s => s.type)], ['walk'], 'no station, no ride');
  assert.strictEqual(w.it.waitTotal, 0);
  near(w.it.doorTotal, w.it.total, 'no wait, no access');
  assert.strictEqual(w.it.transfers, 0);
  assert.deepStrictEqual([...w.res.path], [], 'no station on the drawn path');
  assert.strictEqual(kit.walkOption(o, pointAt(1200, 0)), null, '1.2 km at Normal pace is 20.25 min, over 20');
  kit.ctx.WALK = 100;
  assert.ok(kit.walkOption(o, pointAt(1200, 0)), '1.2 km at Fast pace is 16.2 min');
  kit.ctx.WALK = 80;
  assert.strictEqual(kit.walkOption(o, pointAt(3000, 0)), null, '3 km: no walk card');
  assert.strictEqual(kit.walkOption(o, pointAt(1000, 0), 10), null, 'more than 5 minutes slower than the fastest');
  assert.ok(kit.walkOption(o, pointAt(1000, 0), 12), 'within 5 minutes of the fastest');
});

/* optionsKit: engineKit plus the app's own routeOptions (the loop that builds the cards). The clock (performance.now) and
 * siblingBuses can be swapped on kit.ctx; kit.calls counts the searches. */
function optionsKit(graph) {
  const kit = engineKit(graph);
  Object.assign(kit.ctx, { clearWaitCache() {}, planWhen: { mode: 'now', min: null } });
  vm.runInContext(fnSrcAll('routeOptions') + '\nthis.ro = routeOptions;', kit.ctx);
  kit.calls = 0;
  const real = kit.ctx.routeXY;
  kit.ctx.routeXY = function () { kit.calls++; return real.apply(this, arguments); };
  kit.routeOptions = (o, d, n) => kit.ctx.ro(o, d, n);
  return kit;
}
/* A street bundle: eight buses between the same two stops (50 m from each door), and one tram that is slower but different. */
function bundleGraph() {
  const nodes = {}, edges = {}, waits = {}, bundle = [];
  for (let i = 1; i <= 8; i++) {
    const r = 'S' + i; bundle.push(r);
    nodes['a' + i] = stop(r, 'bus', 50, 0, 0, 'Street A'); nodes['b' + i] = stop(r, 'bus', 2950, 0, 4, 'Street B');
    edges['a' + i] = [{ to: 'b' + i, w: 10 + i / 10 }]; edges['b' + i] = [{ to: 'a' + i, w: 10 + i / 10 }]; waits[r] = 5;
  }
  nodes.x1 = stop('X', 'tram', 60, 30, 0, 'Tram A'); nodes.x2 = stop('X', 'tram', 2950, 30, 1, 'Tram B');
  edges.x1 = [{ to: 'x2', w: 20 }]; edges.x2 = [{ to: 'x1', w: 20 }]; waits.X = 3;
  // bus U runs along the same street (so a 300 m sibling list names it) but its own best ride boards 150 m the other way and
  // gets off 250 m short: a different card (G1's U1 beside the DT2)
  nodes.u1 = stop('U', 'bus', -150, 0, 0, 'U start'); nodes.u2 = stop('U', 'bus', 2700, 0, 6, 'U end');
  edges.u1 = [{ to: 'u2', w: 14 }]; edges.u2 = [{ to: 'u1', w: 14 }]; waits.U = 5;
  return { graph: { nodes, edges, waits }, bundle: bundle.concat(['U']) };
}

test('routing-b: a street bundle of parallel buses does not use up the search for other routes', () => {
  const { graph, bundle } = bundleGraph();
  const kit = optionsKit(graph);
  kit.ctx.siblingBuses = (b, a, ex) => bundle.filter(r => r !== ex);
  /* the loop's rounds, read where each result is turned into a trip (routeOptions builds one itinerary per result it gets) */
  let rounds = 0; const build = kit.ctx.buildItinerary;
  kit.ctx.buildItinerary = function () { rounds++; return build.apply(this, arguments); };
  const opts = kit.routeOptions(pointAt(0, 0), pointAt(3000, 0), 4);
  const lines = opts.map(x => [...x.it.steps.filter(s => s.type === 'ride').map(s => s.ref)].join('>'));
  assert.ok(lines.includes('X'), 'the different line is reached: ' + JSON.stringify(lines));
  /* U names the bundle and the bundle names U (300 m), but neither of its ends is a neighbouring bay (200 m and 250 m from the
     bundle's): the task 7d same-street merge needs one end within 120 m, so U stays a card of its own */
  assert.ok(lines.includes('U'), 'and so is the bus that shares the street but is a different card: ' + JSON.stringify(lines));
  const bundleCards = opts.filter(x => x.it.steps.some(s => s.type === 'ride' && /^S/.test(s.ref)));
  assert.strictEqual(bundleCards.length, 1, 'the eight parallel buses are one card');
  assert.deepStrictEqual([...bundleCards[0].it.also].sort(), ['S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'], 'that names the other seven');
  // 8 bundle searches, U, X, then S1 again with nothing new to penalise: the search stops there instead of repeating it
  assert.ok(kit.calls <= 11, 'no search repeated once nothing new can come: ' + kit.calls);
  /* V5.2 Task 8: since C4's reuse rule, a search whose penalty did not change is answered from the stored result without calling
     routeXY, so the count above no longer sees a loop that runs on past the repeat. The loop must still stop there: rounds that
     only replay the stored S1 answer (up to the maxOpts+4 cap) are work that cannot find anything. */
  assert.ok(rounds <= 11, 'the loop stops at the repeat, not even replaying a stored answer: ' + rounds + ' rounds');
});

test('routing-b: the quick box test in siblingBuses keeps every stop within 300 m', () => {
  const kit = engineKit({ nodes: {}, edges: {} });
  const P = (n, e) => { const p = pointAt(n, e); return [p.lat, p.lng]; };
  const ctx = { Math, Set, metersBetween: kit.ctx.metersBetween, trCmp: (x, y) => (x < y ? -1 : x > y ? 1 : 0),
    routeSkipsBus: () => false,   // the routing skip list (task 7d) has its own test; this one is the box test
    BUS_GRAPH: [
      { ref: 'N', stops: [P(290, 0), P(2000, 290)] },     // 290 m north of boarding, 290 m east of alighting: a sibling
      { ref: 'E', stops: [P(0, 295), P(2000, -295)] },    // 295 m east / west: a sibling
      { ref: 'F', stops: [P(320, 0), P(2000, 0)] },       // boarding stop 320 m away: not
      { ref: 'X', stops: [P(0, 0), P(2000, 0)] },         // the leg's own line: excluded
    ] };
  vm.createContext(ctx);
  vm.runInContext(fnSrcAll('siblingBuses') + '\nthis.sib = siblingBuses;', ctx);
  assert.deepStrictEqual([...ctx.sib(P(0, 0), P(2000, 0), 'X')], ['E', 'N']);
});

/* The engine's answer is a walk: the only station is 1 km from both ends, so its best "route" is a single node (a 0-stop ride). */
const walkGraph = () => ({ nodes: { m: stop('M4', 'subway', 1000, 0, 3, 'Midway') }, edges: { m: [] } });

test("routing-b: when the engine's answer is walking, a walk card is always offered", () => {
  const kit = optionsKit(walkGraph());
  const opts = kit.routeOptions(pointAt(0, 0), pointAt(2000, 0), 4);
  assert.strictEqual(opts.length, 1, 'one card, not "no route"');
  assert.strictEqual(opts[0].it.walkOnly, true);
  assert.deepStrictEqual([...opts[0].it.steps.map(s => s.type)], ['walk'], 'door to door, no station');
  near(opts[0].it.total, 2000 * 1.35 / 80, 'a 33.75-minute walk is offered although it is over 20 minutes');
  assert.strictEqual(kit.calls, 2, 'the second identical walk answer ends the search: ' + kit.calls);
});

test("routing-b: a walk the search falls back to once the good lines are penalised is not forced onto the cards", () => {
  // Bus B is the engine's own answer. Search 2 penalises B (+45) and the engine falls back to a 0-stop "walk" through
  // station M. That walk is no answer of the engine's own: the walk card is judged by the normal rule (<= 20 min and
  // <= fastest + 5), and here it fails it.
  const trip = (len, ride) => ({
    nodes: { b1: stop('B', 'bus', 30, 0, 0, 'B start'), b2: stop('B', 'bus', len - 20, 0, 5, 'B end'),
             m: stop('M4', 'subway', len / 2, 0, 3, 'Midway') },
    edges: { b1: [{ to: 'b2', w: ride }], b2: [{ to: 'b1', w: ride }], m: [] },
    waits: { B: 2 },
  });
  // 1.7 km: the walk is 28.7 min, over 20
  { const kit = optionsKit(trip(1700, 8));
    const opts = kit.routeOptions(pointAt(0, 0), pointAt(1700, 0), 4);
    assert.ok(kit.calls >= 2, 'the penalised search ran: ' + kit.calls);
    assert.ok(opts.length >= 1 && !opts.some(x => x.it.walkOnly), 'no 28.7-minute walk card: ' + opts.map(x => x.it.walkOnly ? 'walk' : 'ride').join(',')); }
  // 1.1 km: the walk is 18.6 min (under 20) but the bus is 7.8 door to door, so the walk is over fastest + 5
  { const kit = optionsKit(trip(1100, 5));
    const opts = kit.routeOptions(pointAt(0, 0), pointAt(1100, 0), 4);
    assert.ok(!opts.some(x => x.it.walkOnly), 'no walk card more than 5 minutes slower than the bus'); }
});

test('routing-b: the time budget still stops extra searches when the only card so far is a walk', () => {
  const kit = optionsKit(walkGraph());
  let clock = 0;
  kit.ctx.performance = { now: () => (clock += 2000) };     // every look at the clock: 2 s later, so the budget is spent
  const opts = kit.routeOptions(pointAt(0, 0), pointAt(2000, 0), 4);
  assert.strictEqual(kit.calls, 1, 'one search, then the budget stops the extras: ' + kit.calls);
  assert.strictEqual(opts.length, 1);
});

test('routing-b: "or" and "Walk" are written in all four languages', () => {
  const v = H.i18nValues();
  const want = { optOr: { en:'or {l}', tr:'veya {l}', ar:'أو {l}', fr:'ou {l}' },
                 optWalkOnly: { en:'Walk', tr:'Yürüyerek', ar:'سيرًا', fr:'À pied' } };
  for (const key in want) for (const lang in want[key]) assert.strictEqual(v[lang][key], want[key][lang], lang + '.' + key);
  const lines = fnSrcAll('renderOptChips') + APP.slice(APP.indexOf('const optLines'), APP.indexOf('function renderOptChips('));
  assert.ok(/t\('optOr'\)/.test(lines) && /\.also/.test(lines), 'the chip text names the merged lines through optOr');
  assert.ok(/t\('optWalkOnly'\)/.test(lines), 'the walk option is labelled through optWalkOnly');
});

/* ===================== task 6: one honest number everywhere ===================== */
/* itinKit: engineKit plus the app's own itinPlan (the timeline). The timetable side (departureInfo, checkTransfer, legArrival) is
 * stubbed to "frequency only": no exact departures, so the timeline must live on the engine's own waits. */
function itinKit(graph, o) {
  o = o || {};
  const kit = engineKit(graph);
  Object.assign(kit.ctx, {
    lineByRef: o.lineByRef || {},
    expectedWaitFor: h => h / 2,
    lineTiming: () => ({ hwMin: 12 }),                               // the AVERAGE headway: the rush-hour answer is NOT this
    transferBuffer: () => (o.buffer != null ? o.buffer : 1),
    departureInfo: () => ({ exact: false, next: null, waitMin: 6, headwayMin: 12, source: 'frequency', confidence: 'low' }),
    checkTransfer: (arr) => ({ walkM: 0, walkMin: 0, bufferMin: 1, readyMin: arr + 1, verdict: 'frequency', waitMin: 6, lines: 1 }),
    legArrival: () => null,
    journeyConfidence: () => ({ level: 'low', exactLegs: 0, legs: 0, allExact: false }),
  });
  // V5.2 (final review): the change minutes live in changeWalkMin, shared with Go
  vm.runInContext(fnSrcAll('changeWalkMin') + '\n' + fnSrcAll('itinPlan') + '\nthis.plan = itinPlan;', kit.ctx);
  kit.itinPlan = (it, start) => kit.ctx.plan(it, start);
  return kit;
}
/* Two subway lines: 200 m to A, ride, change (30 m) to B, ride, 200 m to the door. */
function railTrip() {
  const nodes = {
    a1: stop('A', 'subway', 200, 0, 0, 'Alpha'),    a2: stop('A', 'subway', 2200, 0, 6, 'Hubname'),
    b1: stop('B', 'subway', 2230, 0, 0, 'Hubname'), b2: stop('B', 'subway', 4200, 0, 5, 'Omega'),
  };
  const edges = { a1: [{ to: 'a2', w: 8 }], a2: [{ to: 'a1', w: 8 }, { to: 'b1', w: 4 + 30 / 80, xm: 30 }],
                  b1: [{ to: 'b2', w: 7 }, { to: 'a2', w: 4 + 30 / 80, xm: 30 }], b2: [{ to: 'b1', w: 7 }] };
  return { nodes, edges };
}
const peakWaits = (ref, isBus, atMin) => { const m = ((atMin % 1440) + 1440) % 1440; return (m >= 420 && m < 600) ? 3 : 9; };
const railLines = { A: { kind: 'subway' }, B: { kind: 'subway' } };

test('routing-b: the card shows door-to-door minutes', () => {
  // the option chip, the headline and the timeline strip all quote waiting-included minutes
  assert.ok(/function itDoor\(/.test(APP), 'one helper names the door-to-door minutes');
  const chips = fnSrcAll('renderOptChips');
  assert.ok(/itDoor\(o\.it\)/.test(chips) && !/o\.it\.total/.test(chips), 'the chip shows door to door, not moving time');
  const show = fnSrcAll('showItinerary');
  assert.ok(/getElementById\('rEta'\)\.textContent=Math\.round\(itDoor\(it\)\)/.test(show), 'the headline starts from door to door');
  assert.ok(/upgradeRoute\(legs, token, itDoor\(it\),/.test(show), 'and the geometry upgrade refines THAT number');
  const tt = fnSrcAll('timetableHTML');
  assert.ok(/p\.end - p\.start/.test(tt) && !/p\.travelMin/.test(tt), 'the timeline writes its own span (waiting included) into the headline');
  assert.ok(/retimeOption\(it, p\)/.test(tt) && /reRankOptions\(\)/.test(tt) && !/\.shown/.test(tt + chips), 'exact departures re-time the option and re-rank the cards; no per-chip patch');
  assert.ok(/total:itDoor\(it\)/.test(fnSrcAll('buildGoPlan')), 'Go mode arrives when the card said');
  assert.ok(/itDoor\(it\)/.test(fnSrcAll('shareTrip')), 'the shared text quotes the card');
  assert.ok(/itDoor\(it\)/.test(fnSrcAll('remindLeave')) && /itDoor\(best\)/.test(fnSrcAll('runRoute')), 'the reminder and the history row too');
});

test('routing-b: the timeline matches the engine at rush hour, so chip = headline = last arrival - first departure', () => {
  const g = railTrip(), kit = itinKit(g, { lineByRef: railLines });
  kit.ctx.waitAt = peakWaits;
  const o = pointAt(0, 0), d = pointAt(4400, 0);
  const res = kit.routeXY(o, d, null, 510);                                // 08:30
  assert.ok(res && res.path.length === 4, 'the two-line route');
  const it = kit.buildItinerary(res);
  const p = kit.itinPlan(it, 510);
  assert.ok(Math.abs((p.end - p.start) - res.doorTotal) < 0.01, 'timeline span ' + (p.end - p.start) + ' = engine door-to-door ' + res.doorTotal);
  assert.ok(Math.abs(p.wait - res.waitTotal) < 0.01, 'the waits are the rush-hour ones (3 + 3), not half the average headway (6 + 6): ' + p.wait);
  assert.ok(Math.abs(it.doorTotal - res.doorTotal) < 1e-9, 'the itinerary carries the engine door total');
  // off-peak the same trip waits longer, and the timeline follows
  kit.ctx.waitAt = () => 9;
  const res2 = kit.routeXY(o, d, null, 700), p2 = kit.itinPlan(kit.buildItinerary(res2), 700);
  assert.ok(Math.abs((p2.end - p2.start) - res2.doorTotal) < 0.01, 'off-peak: ' + (p2.end - p2.start) + ' vs ' + res2.doorTotal);
});

test('routing-b: the timeline never shows a hub change shorter than the hub time', () => {
  // V5.2 (final review): the timeline's change minutes are changeWalkMin's, the helper Go shares
  const src = fnSrcAll('changeWalkMin');
  assert.ok(/changeWalkMin\(/.test(fnSrcAll('itinPlan')), 'the timeline times its changes with changeWalkMin');
  assert.ok(/Math\.max\(transferBuffer\(/.test(src) && /changeMin\(/.test(src), 'the change takes at least the hub time (changeMin) and the interchange buffer');
  // Yenikapı is a hub: two deep platforms = 3 minutes, though the interchange buffer says 1
  const g = railTrip(); g.nodes.a2.name = 'Yenikapı'; g.nodes.b1.name = 'Yenikapı';
  const kit = itinKit(g, { lineByRef: railLines, buffer: 1 });
  kit.ctx.waitAt = () => 0;                                                // no waiting: the gap is the change itself
  const res = kit.routeXY(pointAt(0, 0), pointAt(4400, 0), null, 510);
  const it = kit.buildItinerary(res), p = kit.itinPlan(it, 510);
  const rides = p.rows.filter(r => r.s.type === 'ride');
  const gap = rides[1].board - rides[0].off;
  assert.ok(gap >= 3 - 1e-9, 'the change is at least the 3 minute hub time, got ' + gap);
  assert.ok(Math.abs((p.end - p.start) - res.doorTotal) < 0.01, 'and the span still equals the engine: ' + (p.end - p.start) + ' vs ' + res.doorTotal);
});

test('routing-b: getting to the platform is a visible step, in minutes, at both ends', () => {
  const g = railTrip(), kit = engineKit({ nodes: g.nodes, edges: g.edges });
  kit.ctx.waitAt = peakWaits;
  const res = kit.routeXY(pointAt(0, 0), pointAt(4400, 0), null, 510);
  const it = kit.buildItinerary(res);
  const w = it.steps.filter(s => s.type === 'walk');
  assert.strictEqual(w.length, 2, 'a walk at each end');
  assert.deepStrictEqual([...res.accessMin], [2.5, 2.5], 'subway access, both ends');
  assert.ok(Math.abs(w[0].mins - (res.oWalk + 2.5)) < 1e-9 && w[0].accessMin === 2.5, 'the first walk carries its platform minutes: ' + w[0].mins);
  assert.ok(Math.abs(w[1].mins - (res.dWalk + 2.5)) < 1e-9 && w[1].accessMin === 2.5, 'and so does the last: ' + w[1].mins);
  const html = fnSrcAll('stepsHTML');
  assert.ok(/accessMin/.test(html) && /'walkInclAccess'\)/.test(html), 'the card says how much of the walk is the platform');
  const v = H.i18nValues();
  const want = { en: 'incl. {n} min to the platform', tr: '{n} dk peron yürüyüşü dahil', ar: 'تشمل {n} دقيقة للوصول إلى الرصيف', fr: 'dont {n} min pour rejoindre le quai' };
  for (const lang in want) assert.strictEqual(v[lang].walkInclAccess, want[lang], lang + '.walkInclAccess');
});

test('routing-b: online walking paths use their distance at your pace', () => {
  const up = fnSrcAll('upgradeRoute'), foot = fnSrcAll('fetchFoot');
  assert.ok(/\.dist\s*\/\s*WALK/.test(up), 'the walk minutes are the router distance over the rider pace');
  assert.ok(!/dur/i.test(up), 'upgradeRoute never reads a router duration');
  assert.ok(!/\.duration|dur\s*:/.test(foot) && /\.distance/.test(foot), 'fetchFoot keeps the distance and drops the duration');
  // behaviour: an 800 m path at 80 m/min is 10 minutes, whatever the server's own clock said
  const text = {}, doc = { getElementById: id => (text[id] || (text[id] = { textContent: '', remove() {} })) };
  const ctx = { Math, WALK: 80, routeToken: 1, document: doc, routeLayer: { removeLayer() {} }, drawWalkPath: () => ({}),
    drawBusPath: () => [{}], fetchBusGeom: async () => null, _busPortion: () => null, updatePlanEta(v) { ctx.eta = v; }, eta: null,
    fetchFoot: async () => ({ pts: [[0, 0], [1, 1]], dist: 800, dur: 9999 }) };
  vm.createContext(ctx);
  vm.runInContext('async ' + up + '\nthis.up = upgradeRoute;', ctx);
  const leg = { kind: 'walk', a: [0, 0], b: [1, 1], estWalkMin: 6, placeholders: [] };
  return ctx.up([leg], 1, 20).then(async () => {
    assert.strictEqual(text.rEta.textContent, 24, 'base 20, the walk was guessed at 6 and is really 10: 24 (not 20 + 9999/60)');
    assert.strictEqual(ctx.eta, 24);
    // the walk a card shows is a step; opening the same card again must not count the same refinement twice
    const step = { type: 'walk', mins: 6 + 2.5, accessMin: 2.5 }, got = [];
    const leg2 = () => ({ kind: 'walk', a: [0, 0], b: [1, 1], estWalkMin: 6, step, placeholders: [] });
    await ctx.up([leg2()], 1, 20, d => got.push(d));
    await ctx.up([leg2()], 1, 20, d => got.push(d));
    // a caller with no base number (Go reroute, adventure) must never write a sum of deltas as the trip's minutes
    text.rEta.textContent = 'untouched'; ctx.eta = 'untouched';
    await ctx.up([{ kind: 'walk', a: [0, 0], b: [1, 1], estWalkMin: 6, placeholders: [] }], 1, 0);
    assert.strictEqual(text.rEta.textContent, 'untouched', 'the headline is left alone when there is no base number');
    assert.strictEqual(ctx.eta, 'untouched', 'and so is the history');
    assert.ok(Math.abs(step.mins - 12.5) < 1e-9, 'street 10 + platform 2.5: ' + step.mins);
    assert.deepStrictEqual(got.map(x => Math.round(x * 1000) / 1000), [4, 0], 'the second pass finds nothing left to refine');
  });
});

/* Two cards; the engine-faster one (FAST) has an exact published departure that makes it the slower. After the re-time the order flips,
 * each chip is its own span, and an arrive-by trip lands by the time asked. */
function twoCardKit() {
  const kit = itinKit({ nodes: {}, edges: {} }, {});
  const ride = (ref, refId) => ({ type: 'ride', ref, stops: 4, refId, bus: false, from: 'A', to: 'B', fromLat: 41, fromLng: 29, toLat: 41.01, toLng: 29 });
  const mk = (ref, refId, total, wait) => ({ steps: [{ type: 'walk', mins: 3 }, ride(ref, refId), { type: 'walk', mins: 3 }], total, waitTotal: wait, doorTotal: total + wait, transfers: 0 });
  const A = { it: mk('FAST', 1, 14, 6) }, B = { it: mk('SLOW', 2, 20, 5) };       // engine: A 20, B 25
  const ctx = kit.ctx;
  Object.assign(ctx, { currentOpts: [A, B], currentOptIdx: 0, optSort: 'pref', routePref: 'fast', optWalkMin: () => 0, optFare: () => 0,
    planWhen: { mode: 'depart', min: 510 }, nowIstanbulMin: () => 510, renders: 0, renderOptChips() { ctx.renders++; } });
  ctx.waitAt = () => 5;
  ctx.departureInfo = (ref, o) => ref === 'FAST' ? { exact: true, next: o.afterMin + 12, waitMin: 12, source: 'timetable', confidence: 'high' }
                                                  : { exact: false, next: null, waitMin: 5, headwayMin: 10, source: 'frequency', confidence: 'low' };
  vm.runInContext([fnSrcAll('itDoor'), fnSrcAll('engineDoor'), fnSrcAll('retimeOption'), fnSrcAll('reRankOptions'), fnSrcAll('sortOptsByPref'),
    ...arriveHelpers(), fnSrcAll('plannedStart'), 'this.api = { itDoor, retimeOption, reRankOptions, plannedStart };'].join(String.fromCharCode(10)), ctx);
  return { ctx, A, B, ...ctx.api };
}
test('routing-b: with exact departures the order and the chips are on the timetable spans', () => {
  const k2 = twoCardKit();
  assert.deepStrictEqual([k2.A, k2.B].map(x => k2.itDoor(x.it)), [20, 25], 'the engine ranks FAST first');
  const sel = k2.A;                                               // the card the rider has open
  const pa = k2.ctx.plan(k2.A.it, 510), pb = k2.ctx.plan(k2.B.it, 510);
  assert.ok(k2.retimeOption(k2.A.it, pa), 'FAST has an exact departure: its door time is the span');
  assert.ok(!k2.retimeOption(k2.B.it, pb), 'SLOW has none: the engine number stands');
  assert.ok(Math.abs(pa.end - pa.start - 26) < 1e-9 && k2.A.it.engineDoor === 20);
  k2.reRankOptions();
  assert.strictEqual(k2.ctx.currentOpts[0], k2.B, 'the order flips: 25 now beats 26');
  assert.strictEqual(k2.ctx.currentOpts[k2.ctx.currentOptIdx], sel, 'the open card stays the open card');
  assert.deepStrictEqual(k2.ctx.currentOpts.map(x => Math.round(k2.itDoor(x.it))), [25, 26], 'each chip is its own span');
  assert.ok(k2.ctx.renders >= 1, 'the chips are redrawn');
});
/* rideKit (task 7a, C1): the app's OWN rail edge build (07-routing.js, from `const G = {};` to the transfer edges) run in vm over
 * hand-made lines, with the real KIND, DWELL, ROUTE_SPEED_DEFAULT and routeRideSpeed lifted from the built page. Only the timing
 * table (LINE_TIMING) and the city flags (HAS) are the test's. An older build without routeRideSpeed runs its own loop, so the
 * test fails on the minutes it shows, not on a missing name.
 *   const G = rideKit(lines, timing, has);   lines: [{ ref, kind, stations: [{ name, lat, lng, _s }] }]   -> the graph G */
function rideKit(lines, timing, has) {
  const a = APP.indexOf('const G = {};'), b = APP.indexOf('// transfer edges: ANY two stations');
  assert.ok(a >= 0 && b > a, 'the rail edge build is missing');
  const kind = /const KIND = (\{[\s\S]*?\n\});/.exec(APP), dwell = /const DWELL = (\d+);/.exec(APP);
  assert.ok(kind && dwell, 'KIND / DWELL not found');
  const def = /const ROUTE_SPEED_DEFAULT = (\{[^}]*\});/.exec(APP);
  const ctx = { Object, Math, liveLines: lines, LINE_TIMING: timing, HAS: has || { lineTiming: true }, fold: s => s };
  vm.createContext(ctx);
  vm.runInContext(['const KIND = ' + kind[1] + ';', 'const DWELL = ' + dwell[1] + ';',
    def ? 'const ROUTE_SPEED_DEFAULT = ' + def[1] + ';' : '', APP.includes('function routeRideSpeed(') ? fnSrcAll('routeRideSpeed') : '',
    APP.slice(a, b), 'this.G = G;'].join('\n'), ctx);
  return ctx.G;
}
const twoStops = (ref, kind, metres) => ({ ref, kind, stations: [
  { name: ref + ' a', lat: 41, lng: 29, _s: 1000 }, { name: ref + ' b', lat: 41.01, lng: 29, _s: 1000 + metres }] });
const rideW = (G, ref) => G[ref + '#0'].find(e => e.to === ref + '#1').w;
test("routing-b: rail rides use the line's commercial speed, not the map's animation speed", () => {
  const G = rideKit([twoStops('M2', 'subway', 4660), twoStops('Marmaray', 'marmaray', 16830)],
                    { M2: { spd: 38, peak: 4, off: 9 }, Marmaray: { spd: 42, peak: 5, off: 12 } });
  const m2 = rideW(G, 'M2');
  assert.ok(Math.abs(m2 - 4.66 / 38 * 60) < 1e-9, 'M2 Yenikapı→Taksim, 4.66 km at 38 km/h is 7.36 min, no stop time on top: ' + m2);
  assert.strictEqual(G['M2#1'].find(e => e.to === 'M2#0').w, m2, 'the same both ways');
  const mr = rideW(G, 'Marmaray');
  assert.ok(Math.abs(mr - 16.83 / 42 * 60) < 1e-9, 'Marmaray 16.83 km at its 42 km/h is 24.0 min (the map speed of 95 made it 10.7): ' + mr);
});
test('routing-b: a line with no timing row uses its mode\'s routing default', () => {
  const lines = [twoStops('Kadıköy–Eminönü', 'ferry', 5000), twoStops('X9', 'subway', 3500), twoStops('TFX', 'cable', 600),
                 twoStops('toString', 'tram', 1800)];
  const G = rideKit(lines, { M2: { spd: 38, peak: 4, off: 9 } });
  assert.ok(Math.abs(rideW(G, 'Kadıköy–Eminönü') - 5 / 25 * 60) < 1e-9, 'a ferry with no row: 25 km/h, 12 min');
  assert.ok(Math.abs(rideW(G, 'X9') - 3.5 / 35 * 60) < 1e-9, 'a metro with no row: 35 km/h, 6 min');
  assert.ok(Math.abs(rideW(G, 'TFX') - 0.6 / 12 * 60) < 1e-9, 'a cable car with no row: 12 km/h, 3 min');
  assert.ok(Math.abs(rideW(G, 'toString') - 1.8 / 18 * 60) < 1e-9, 'a ref that is an Object method name is not a timing row: tram 18 km/h');
  // a city without timing rows (HAS.lineTiming false) ignores the table and rides every line at its mode default
  const G2 = rideKit([twoStops('M2', 'subway', 3500)], { M2: { spd: 38, peak: 4, off: 9 } }, { lineTiming: false });
  assert.ok(Math.abs(rideW(G2, 'M2') - 6) < 1e-9, 'no timing flag: the subway default, 6 min');
});
test('routing-b: the map keeps its animation speeds; only the planner rides at commercial speed', () => {
  const kind = /const KIND = (\{[\s\S]*?\n\});/.exec(APP);
  assert.ok(kind, 'KIND not found');
  const K = vm.runInNewContext('(' + kind[1] + ')');
  assert.deepStrictEqual(Object.fromEntries(Object.entries(K).map(([k, v]) => [k, v.speed])),
    { subway: 70, marmaray: 95, suburban: 80, tram: 32, funicular: 28, cable: 14, metrobus: 42, ferry: 26, intercity: 200 },
    'the animation speeds are untouched');
  assert.ok(/const DWELL = 4;/.test(APP), 'the animation dwell is still 4 s');
  const build = APP.slice(APP.indexOf('const G = {};'), APP.indexOf('// transfer edges: ANY two stations'));
  assert.ok(!/KIND\[[^\]]*\]\.speed/.test(build) && !/DWELL/.test(build), 'the ride edges read neither the animation speed nor the dwell');
  const fastest = /const FASTEST_KMH = [\s\S]*?\}\)\(\);/.exec(APP);
  assert.ok(fastest && /routeRideSpeed\(/.test(fastest[0]),
    'the search heuristic still bounds every ride speed, so it stays admissible (task 7e checks every edge)');
});
test('routing-b: arrive-by in timetable mode arrives by the time asked, and the start does not drift', () => {
  const k2 = twoCardKit();
  k2.ctx.planWhen = { mode: 'arrive', min: 540 };
  const s1 = k2.plannedStart(k2.A.it), p = k2.ctx.plan(k2.A.it, s1);
  assert.ok(p.end <= 540 + 1e-6 && p.end > 539.5, 'arrives at 09:00, not 09:06: ' + p.end);
  k2.retimeOption(k2.A.it, p);                                    // doorTotal becomes the span: the anchor must not move with it
  assert.strictEqual(k2.plannedStart(k2.A.it), s1, 'stable on a redraw');
  assert.ok(/engineDoor\(it\)/.test(fnSrcAll('plannedStart')) && !/itDoor\(/.test(fnSrcAll('plannedStart')), 'anchored on the engine number');
});

/* ===================== Task 7b (C2): the Metrobüs is routed once ===================== */
function integrateKit(cityId, graph) {
  const R = 6371000, rad = d => d * Math.PI / 180;
  const metersBetween = (a, b) => {
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]), la1 = rad(a[0]), la2 = rad(b[0]);
    return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2));
  };
  const a = APP.indexOf('const BUS_SPEED'), b = APP.indexOf('// binary min-heap');
  assert.ok(a >= 0 && b > a, 'the bus-integration block was not found');
  const ctx = { Map, Math, Object, metersBetween, TRANSFER_MIN: 4, CITY_ID: cityId, G: {}, nodeMeta: {}, BUS_GRAPH: graph, registerBusPlaces() {} };
  vm.createContext(ctx);
  vm.runInContext(APP.slice(a, b) + '\nthis.f = { integrateBuses, ROUTE_SKIP_BUS_REFS };', ctx);
  ctx.f.integrateBuses();
  return { ctx, refsInGraph: new Set(Object.values(ctx.nodeMeta).map(m => m.ref)), skip: ctx.f.ROUTE_SKIP_BUS_REFS };
}
const busLine = (ref, n) => ({ ref, dir: 0, head: ref, stops: Array.from({ length: n || 3 }, (_, i) => [41.0 + i * 0.004, 29.0, ref + ' stop ' + i]) });
/* The İETT Metrobüs routes, and (task 7d) the İETT "T2", which is the Taksim–Tünel nostalgic tram already routed as the T2 tram */
const METROBUS_REFS = ['34', '34A', '34AS', '34B', '34BZ', '34C', '34G', '34Z'];
const SKIP_REFS = [...METROBUS_REFS, 'T2'];
test('routing-b: Metrobüs routes are not also routed as buses', () => {
  const graph = [...SKIP_REFS.map(r => busLine(r)), busLine('500T'), busLine('15F'), busLine('34Q'), busLine('T4')];
  const k2 = integrateKit('istanbul', graph);
  for (const r of SKIP_REFS) assert.ok(!k2.refsInGraph.has(r), 'bus ' + r + ' is not a node in the routing graph');
  assert.ok(k2.refsInGraph.has('500T') && k2.refsInGraph.has('15F'), 'the ordinary buses are still routed');
  assert.ok(k2.refsInGraph.has('34Q'), 'only the listed refs are skipped, not everything starting with 34');
  assert.ok(k2.refsInGraph.has('T4'), 'nor everything starting with T');
  assert.strictEqual(graph.length, 13, 'BUS_GRAPH itself is untouched: the bus panels still list the Metrobüs routes');
  assert.ok(SKIP_REFS.every(r => graph.some(l => l.ref === r && l.stops.length === 3)), 'and their stops');
  // keyed by city: another city with a line named "34" (or "T2") keeps it
  const other = integrateKit('izmir', [busLine('34'), busLine('34AS'), busLine('T2'), busLine('500T')]);
  assert.ok(other.refsInGraph.has('34') && other.refsInGraph.has('34AS') && other.refsInGraph.has('T2'), 'another city is not affected');
  assert.deepStrictEqual(Object.keys(k2.skip), ['istanbul'], 'the skip list is İstanbul-only');
  assert.deepStrictEqual([...k2.skip.istanbul].sort(), [...SKIP_REFS].sort(), 'the İstanbul list is exactly these');
});
test('routing-b: the bus panel data (busDirs, the loader) still reads every line of BUS_GRAPH; only the routing layer skips', () => {
  assert.ok(/function busDirs\(ref\)\{ return BUS_GRAPH\.filter\(l=>l\.ref===ref\); \}/.test(APP), 'busDirs is unfiltered');
  assert.ok(!/ROUTE_SKIP_BUS_REFS|routeSkipsBus/.test(fnSrcAll('busDirs')), 'the panel reader does not skip');
  assert.ok(/BUS_GRAPH = d\.graph \|\| \[\];/.test(APP), 'the loader keeps the whole graph');
  // the planner's two readers (the graph, and the "or ..." sibling list) ask one helper
  assert.ok(/routeSkipsBus\(/.test(fnSrcAll('integrateBuses')) && /routeSkipsBus\(/.test(fnSrcAll('siblingBuses')), 'integrateBuses and siblingBuses skip through routeSkipsBus');
  const uses = APP.split('ROUTE_SKIP_BUS_REFS').length - 1;
  assert.strictEqual(uses, 2, 'ROUTE_SKIP_BUS_REFS appears only in its declaration and in routeSkipsBus');
});
test('routing-b: a street bus never names a Metrobüs route (or the T2 tram\'s bus copy) as "or ..."', () => {
  // every line stops at both ends of the ride; the Metrobüs routes and the İETT "T2" are not offered as the same ride
  const line = ref => ({ ref, stops: [P2(0, 0), P2(2000, 0)] });
  const busGraph = ['500T', '34AS', '34', '34Z', 'T2', '25G'].map(line);
  const kit = withRealSiblings(engineKit({ nodes: {}, edges: {} }), busGraph);
  const sib = () => [...kit.ctx.siblingBuses([P2(0, 0)[0], P2(0, 0)[1]], [P2(2000, 0)[0], P2(2000, 0)[1]], '500T')];
  assert.deepStrictEqual(sib(), ['25G'], 'İstanbul: only the street bus');
  kit.ctx.CITY_ID = 'izmir';
  assert.deepStrictEqual(sib().sort(), ['25G', '34', '34AS', '34Z', 'T2'].sort(), 'another city\'s lines of the same names are kept');
  // and so the same-street merge never folds a street bus into one of them
  kit.ctx.CITY_ID = 'istanbul';
  const m = kit.mergeDuplicates([busOpt('500T', 20, 0, 0, 2000, 0), busOpt('34AS', 21, 0, 0 + 200, 2000, 200)]);
  assert.strictEqual(m.length, 2, 'not merged');
});

/* ===================== G6 fix: the Metrobüs poles still join the street stops to their station ===================== */
/* The real spot (bus data, 29 Nov 2026): 19 lines stop at the street pole "BEYLİKDÜZÜ BELEDİYE METROBÜS" (P), the Metrobüs station
   "Beylikdüzü Belediye" is 101 m off (S), and the İETT 34B pole "B.BELEDİYE" (Q) is 154 m from P and 56 m from S. */
const G6P = [41.01241, 28.64852], G6S = [41.01237, 28.64972], G6Q = [41.01217, 28.65033];
/* V5.2 (D3): a station now makes its own list (its 5 nearest bus lines), which would link P's lines on its own. Five made-up lines
   at G6D fill that list: G6D is 99.7 m from the station (nearer than P's 100.8 m) and 155.4 m from the pole (farther than P's
   154.2 m), so the pole's own list still reaches P's stops and the only way from the 76 stop to the station is the pole's bridge. */
const G6D = [41.01267, 28.6486];
function g6Kit(withPole) {
  const far = [41.03, 28.70];
  const street = ['76', '76BA', '144', '145T', '303A', '400A'].map(ref => ({ ref, dir: 0, head: ref, stops: [[G6P[0], G6P[1], 'BEYLİKDÜZÜ BELEDİYE METROBÜS'], [far[0], far[1], ref + ' far']] }))
    .concat(['X1', 'X2', 'X3', 'X4', 'X5'].map(ref => ({ ref, dir: 0, head: ref, stops: [[G6D[0], G6D[1], 'NEARER STOP'], [far[0], far[1], ref + ' far']] })));
  const graph = withPole ? street.concat([{ ref: '34B', dir: 0, head: '34B', stops: [[G6Q[0], G6Q[1], 'B.BELEDİYE'], [41.05, 28.75, 'far']] }]) : street;
  /* the station is in the graph before the buses join it, as the rail build puts it there */
  const a = APP.indexOf('const BUS_SPEED'), b = APP.indexOf('// binary min-heap');
  const R = 6371000, rad = d => d * Math.PI / 180;
  const mb = (x, y) => { const dLat = rad(y[0] - x[0]), dLng = rad(y[1] - x[1]);
    return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(rad(x[0])) * Math.cos(rad(y[0])) * Math.sin(dLng / 2) ** 2)); };
  const ctx = { Map, Math, Object, metersBetween: mb, TRANSFER_MIN: 4, CITY_ID: 'istanbul', BUS_GRAPH: graph, registerBusPlaces() {},
    G: { 'Metrobüs#3': [] }, nodeMeta: { 'Metrobüs#3': { ref: 'Metrobüs', idx: 3, name: 'Beylikdüzü Belediye', lat: G6S[0], lng: G6S[1], kind: 'metrobus' } } };
  vm.createContext(ctx);
  vm.runInContext(APP.slice(a, b) + '\nthis.f = { integrateBuses };', ctx);
  ctx.f.integrateBuses();
  const stop76 = Object.keys(ctx.nodeMeta).find(k => ctx.nodeMeta[k].ref === '76' && ctx.nodeMeta[k].idx === 0);
  return { ctx, stop76, mb, toStation: ctx.G[stop76].filter(e => e.to === 'Metrobüs#3') };
}
test('routing-b: (G6) a street stop crowded with lines still links to the Metrobüs station through the İETT pole, by one real walk', () => {
  const without = g6Kit(false);
  assert.strictEqual(without.toStation.length, 0,
    'the cause: the street stop\'s 5 nearest other lines are all 0 m away, so the station 101 m off is never in its list (and the station\'s own list is full of nearer lines)');
  const g = (a, b) => without.mb(a, b);
  assert.ok(g(G6D, G6S) < g(G6P, G6S) && g(G6D, G6Q) > g(G6P, G6Q), 'the made-up lines are nearer the station and farther from the pole than P');
  assert.strictEqual(without.ctx.G['Metrobüs#3'].filter(e => without.ctx.nodeMeta[e.to].kind === 'bus').length, 5, 'the station\'s own list holds the five nearer lines');
  const k = g6Kit(true);
  assert.ok(!Object.values(k.ctx.nodeMeta).some(m => m.ref === '34B'), 'the 34B pole is not a node: never ridden, never a start');
  assert.strictEqual(k.toStation.length, 1, 'one direct change edge from the 76 stop to the station');
  const real = k.mb(G6P, G6S), e = k.toStation[0];
  assert.ok(Math.abs(e.xm - real) < 1e-6 && Math.round(real) === 101, 'its length is the real 101 m, not 154 + 56 via the pole: ' + e.xm);
  assert.ok(Math.abs(e.w - (4 + real / 80)) < 1e-9, 'one TRANSFER_MIN, as every other change edge');
  assert.ok(k.ctx.G['Metrobüs#3'].some(x => x.to === k.stop76 && Math.abs(x.xm - real) < 1e-6), 'and back the same way');
  const sib = Object.keys(k.ctx.nodeMeta).filter(x => x !== k.stop76 && k.ctx.nodeMeta[x].idx === 0 && k.ctx.nodeMeta[x].kind === 'bus');
  assert.ok(sib.every(x => k.ctx.G[x].filter(y => y.to === 'Metrobüs#3').length <= 1), 'no stop gets a second copy of the edge');
});
test('routing-b: (G6) with the real bus data, the Metrobüs stations keep their street-bus links (31 of 44 had none after 7b)', () => {
  const lines = projectedIstanbul(), nodeMeta = {}, G = {};
  for (const l of lines) l.stations.forEach((st, idx) => { const k = l.ref + '#' + idx; G[k] = []; nodeMeta[k] = { ref: l.ref, idx, name: st.name, lat: st.lat, lng: st.lng, kind: l.kind }; });
  const a = APP.indexOf('const BUS_SPEED'), b = APP.indexOf('// binary min-heap');
  const ctx = { Map, Math, Object, metersBetween, TRANSFER_MIN: 4, CITY_ID: 'istanbul', G, nodeMeta, BUS_GRAPH: H.json('bus-data-istanbul.json').graph, registerBusPlaces() {} };
  vm.createContext(ctx);
  vm.runInContext(APP.slice(a, b) + '\nthis.f = { integrateBuses, routeSkipsBus };', ctx);
  ctx.f.integrateBuses();
  const mbKeys = Object.keys(nodeMeta).filter(k => nodeMeta[k].ref === 'Metrobüs');
  const busLinks = k => G[k].filter(e => e.xm != null && nodeMeta[e.to].kind === 'bus');
  const unlinked = mbKeys.filter(k => !busLinks(k).length).map(k => nodeMeta[k].name);
  /* task 7a (the İETT Metrobüs routes still nodes, measured in the app 29 Nov 2026) reached a street bus by walking, direct or
     through the poles, from all but these 18; 7b left 31. These 18 are the per-stop cap's (5 nearest), not the poles' */
  const AT_7A = ['Beylikdüzü Sondurak', 'Cihangir - Üniv.mah.', 'Avcılar Merkez-Üniversite Kampüsü', 'Şükrübey', 'Sefaköy', 'Yenibosna',
    'Şirinevler', 'Bahçelievler', 'Zeytinburnu', 'Cevizlibağ', 'Topkapı - Şehit Mustafa Cambaz', 'Ayvansaray Eyüpsultan', 'Halıcıoğlu',
    'Darülaceze - Perpa', 'Çağlayan', 'Mecidiyeköy', '15 Temmuz Şehitler Köprüsü', 'Söğütlüçeşme'];
  assert.ok(mbKeys.length >= 40, 'the Metrobüs stations are in the graph: ' + mbKeys.length);
  assert.deepStrictEqual(unlinked.filter(n => !AT_7A.includes(n)), [], unlinked.length + ' of ' + mbKeys.length + ' Metrobüs stations link to no street bus');
  // G6: the 76 stop at Beylikdüzü Belediye, 101 m by the real coordinates
  const st = mbKeys.find(k => nodeMeta[k].name === 'Beylikdüzü Belediye');
  const s76 = Object.keys(nodeMeta).filter(k => nodeMeta[k].ref === '76' && nodeMeta[k].name === 'BEYLİKDÜZÜ BELEDİYE METROBÜS' && metersBetween(G6P, [nodeMeta[k].lat, nodeMeta[k].lng]) < 1);
  assert.ok(st && s76.length, 'the G6 station and stop are in the data');
  const e = s76.map(k => G[k].find(x => x.to === st)).find(Boolean);
  assert.ok(e && Math.round(e.xm) === 101, 'the 76 stop links to Beylikdüzü Belediye by its real 101 m: ' + (e && e.xm));
  /* V5.2 (D3): each station now makes its own list (its 5 nearest bus lines), which covers most of what the poles joined. These
     links still come ONLY through the poles (bus data of 29 Nov 2026): Haramidere's own list is full of nearer lines; the 50B at
     İncirli is linked by a pole the street stop's own list reaches (poleNear); the 89A at Beşyol (202 m) and the 1 at Acıbadem
     (159 m) come through two poles at one spot (one group). */
  const POLE_ONLY = [['Haramidere', '76', 'HARAMİDERE', 38], ['İncirli', '50B', 'İNCİRLİ ÖMÜR', 96], ['Beşyol', '89A', 'BEŞYOL', 202],
    ['Acıbadem', '1', 'ACIBADEM METROBÜS', 159]];
  for (const [stName, ref, stop, m] of POLE_ONLY) {
    const s = mbKeys.find(x => nodeMeta[x].name === stName);
    const hit = s && G[s].find(x => nodeMeta[x.to].ref === ref && nodeMeta[x.to].name === stop);
    assert.ok(hit && Math.round(hit.xm) === m, 'the ' + ref + ' stop "' + stop + '" links to ' + stName + ' through the poles, ' + m + ' m: ' + (hit && hit.xm));
  }
  // every change edge's metres are the real distance between its two ends; no skipped line is a node
  const bad = [];
  for (const k in G) for (const x of G[k]) if (x.xm != null && Math.abs(x.xm - metersBetween([nodeMeta[k].lat, nodeMeta[k].lng], [nodeMeta[x.to].lat, nodeMeta[x.to].lng])) > 0.01) bad.push(k + '->' + x.to);
  assert.deepStrictEqual(bad.slice(0, 5), [], 'a change edge is as long as its real walk');
  assert.ok(!Object.values(nodeMeta).some(m => m.kind === 'bus' && ctx.f.routeSkipsBus(m.ref)), 'no İETT Metrobüs route (or T2) is a node');
});

/* ===================== Task 7c (C3): two regressions explained, and T1's station order ===================== */
/* The shipped İstanbul lines with the app's own project() (04-preprocess.js) run on them: every station gets the `_s` (metres
   along the line) that the ride edges are built from. */
const metersBetween = (a, b) => {
  const R = 6371000, rad = d => d * Math.PI / 180;
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]), la1 = rad(a[0]), la2 = rad(b[0]);
  return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2));
};
/* Task 7c2: any city's routed rail lines (live, not ferry, not intercity), as the shipped page holds them, projected */
function projectedCity(city) {
  const ctx = { Math, Infinity, metersBetween, Date };
  vm.createContext(ctx);
  vm.runInContext(fnSrcAll('project') + '\n' + fnSrcAll('isLive') + '\nthis.project = project; this.isLive = isLive;', ctx);
  const lines = JSON.parse(JSON.stringify(H.cities()[city].lines));
  // the app's liveLines (a planned line counts once its launch date has passed), less ferries
  return lines.filter(l => ctx.isLive(l) && l.scope !== 'intercity' && l.kind !== 'ferry' && l.stations && l.stations.length >= 2 && l.paths && l.paths.length)
    .map(l => { ctx.project(l); return l; });
}
const projectedIstanbul = () => projectedCity('istanbul');
/* the metres the routing graph rides from the first station to the last: the sum of |_s| gaps, as 07-routing.js builds them */
const rideMetres = l => l.stations.reduce((sum, s, i) => i ? sum + Math.abs(s._s - l.stations[i - 1]._s) : 0, 0);
const outOfOrder = l => { const s = l.stations.map(x => x._s), up = s[s.length - 1] >= s[0];
  return l.stations.slice(1).map((x, i) => [l.stations[i], x]).filter(([a, b]) => up ? b._s < a._s : b._s > a._s)
    .map(([a, b]) => a.name + ' (' + Math.round(a._s) + ' m) -> ' + b.name + ' (' + Math.round(b._s) + ' m)'); };
test("routing-b: T1's stations are in line order, so its rides add up to the line's length", () => {
  const t1 = projectedIstanbul().find(l => l.ref === 'T1');
  assert.ok(t1, 'T1 is in the shipped İstanbul lines');
  assert.deepStrictEqual(outOfOrder(t1), [], 'T1 rides its stations in order along the track');
  /* 17.99 km end to end: the figure Task 7a used for T1 (Metro İstanbul / Ministry, the 03-data.js timing comment) */
  const km = rideMetres(t1) / 1000;
  assert.ok(Math.abs(km - 17.99) <= 17.99 * 0.10, "T1's ride edges add up to " + km.toFixed(2) + ' km, within 10% of its 17.99 km');
  const names = t1.stations.map(s => s.name), z = names.indexOf('Zeytinburnu');
  assert.deepStrictEqual([names[z - 1], names[z + 1]], ['Mithatpaşa', 'Mehmet Akif'], 'Zeytinburnu sits between Mithatpaşa and Mehmet Akif');
  assert.deepStrictEqual(names.slice(-4), ['Soğanlı', 'Yavuz Selim', 'Güneştepe', 'Bağcılar'], 'the Bağcılar end runs Soğanlı, Yavuz Selim, Güneştepe, Bağcılar');
});
test('routing-b: the line generator puts stations in track order, not in the OSM relation\'s member order', () => {
  /* process.cjs regenerates lines.json from network.json (README "To refresh the source data"). The OSM relation listed T1's
     Zeytinburnu near the Bağcılar end; a re-run must not bring that back. */
  const { orderStopsAlong } = require('../process.cjs');
  const chain = [[41.0, 29.0], [41.0, 29.01], [41.0, 29.02], [41.0, 29.03], [41.0, 29.04]];   // ~3.4 km due east, [lat, lon]
  const st = (name, lng, dLat) => ({ name, lat: 41.0 + (dLat || 0), lng });
  const A = st('A', 29.0), B = st('B', 29.008, 0.0005), C = st('C', 29.019), D = st('D', 29.031, -0.0004), E = st('E', 29.04);
  const names = xs => xs.map(s => s.name).join(' ');
  assert.strictEqual(names(orderStopsAlong([A, B, D, C, E], chain)), 'A B C D E', 'a station listed out of place goes back between its neighbours');
  assert.strictEqual(names(orderStopsAlong([A, C, B, E, D], chain)), 'A B C D E', 'two swapped stations are swapped back');
  assert.strictEqual(names(orderStopsAlong([E, B, D, C, A], chain)), 'E D C B A', 'the listed direction is kept: the first station stays first');
  const shuffled = [A, D, C, B, E];
  orderStopsAlong(shuffled, chain);
  assert.strictEqual(names(shuffled), 'A D C B E', 'the input array is not changed');
  // where a projection cannot be trusted, the relation's order is kept
  const loop = chain.concat([[41.01, 29.04], [41.01, 29.0], [41.0, 29.0]]);
  assert.strictEqual(names(orderStopsAlong([A, D, C, B, E], loop)), 'A D C B E', 'a closed loop keeps the listed order');
  assert.strictEqual(names(orderStopsAlong([A, D, C, B, st('F', 29.02, 0.01)], chain)), 'A D C B F', 'a station 1.1 km off the chain (a branch) keeps the listed order');
  // and the generator uses it on every line it writes (extractLine, on the line's main chain)
  const src = H.readData('process.cjs');
  assert.ok(/const stations = orderStopsAlong\(best\.stations, best\.chains\[0\]\)/.test(src), 'extractLine orders the stations along chains[0]');
});
test('routing-b: every İstanbul rail line rides its stations in order', () => {
  const bad = projectedIstanbul().map(l => [l.ref, outOfOrder(l)]).filter(([, o]) => o.length);
  assert.deepStrictEqual(bad, [], 'a station out of order makes a ride jump back and forth along the line');
  for (const l of projectedIstanbul()) {
    const span = Math.max(...l.stations.map(s => s._s)) - Math.min(...l.stations.map(s => s._s));
    assert.ok(rideMetres(l) <= span + 1, l.ref + ': its rides cover no more track than the line spans');
  }
});
test('routing-b: both directions of a bus line are candidates, so a direct ride on it is found', () => {
  /* G13 (Eminönü -> Eyüp): the 99A is two graph lines (its directions), with no ride or change between them. The stop nearest
     the start was on one direction and the stop nearest the end on the other; one candidate per REF kept only those two, so no
     single 99A ride could join them. One candidate per graph line (li) keeps a stop of each direction at each end. */
  const nodes = {
    // direction 0 (li 0): boards 100 m from the start, alights 400 m from the end
    o0: { ...stop('99A', 'bus', 100, 0, 0), li: 0 }, m0: { ...stop('99A', 'bus', 2000, 0, 1), li: 0 }, e0: { ...stop('99A', 'bus', 3600, 0, 2), li: 0 },
    // direction 1 (li 1): its stops are 30-50 m off the other direction's, on the far side of the street
    e1: { ...stop('99A', 'bus', 3950, 50, 0), li: 1 }, m1: { ...stop('99A', 'bus', 2000, 50, 1), li: 1 }, o1: { ...stop('99A', 'bus', 120, 50, 2), li: 1 },
  };
  const edges = { o0: [{ to: 'm0', w: 6 }], m0: [{ to: 'o0', w: 6 }, { to: 'e0', w: 5 }], e0: [{ to: 'm0', w: 5 }],
                  e1: [{ to: 'm1', w: 6 }], m1: [{ to: 'e1', w: 6 }, { to: 'o1', w: 6 }], o1: [{ to: 'm1', w: 6 }] };
  const kit = engineKit({ nodes, edges, waits: { '99A': 6 } });
  const o = pointAt(0, 0), d = pointAt(4000, 0);
  const atStart = kit.nearbyNodes(o.lat, o.lng, 1100, 12).map(e => e[0]), atEnd = kit.nearbyNodes(d.lat, d.lng, 1100, 12).map(e => e[0]);
  assert.ok(atStart.includes('o0') && atStart.includes('o1'), 'a stop of each direction near the start: ' + atStart);
  assert.ok(atEnd.includes('e0') && atEnd.includes('e1'), 'a stop of each direction near the end: ' + atEnd);
  const res = kit.routeXY(o, d, null, 600);
  assert.ok(res, 'the direct 99A is found');
  const rides = kit.buildItinerary(res).steps.filter(s => s.type === 'ride');
  assert.ok(rides.length === 1 && rides[0].ref === '99A' && rides[0].stops > 0, 'one ride on the 99A: ' + JSON.stringify(rides.map(s => [s.ref, s.stops])));
  // a rail line is ONE graph line: still one candidate per ref (a line's other stations are reached by riding it)
  const rail = { r0: stop('M2', 'subway', 100, 0, 3), r1: stop('M2', 'subway', 300, 0, 4) };
  assert.deepStrictEqual(Array.from(engineKit({ nodes: rail, edges: {} }).nearbyNodes(o.lat, o.lng, 1100, 12), e => e[0]), ['r0']);
});
test("routing-b: a bus that shares a metro line's name does not hide the metro station", () => {
  /* İETT runs a bus numbered "M5" (and one numbered "T2"). With one candidate per ref shared by bus and rail, its stop 88 m from
     the G10 start hid the M5 METRO station beside it, so Ümraniye -> Zorlu never boarded the metro there. */
  const nodes = { bus: { ...stop('M5', 'bus', 50, 0, 0), li: 7 }, metro: stop('M5', 'subway', 120, 0, 16, 'Çarşı') };
  const got = Array.from(engineKit({ nodes, edges: {} }).nearbyNodes(BASE[0], BASE[1], 1100, 12), e => e[0]).sort();
  assert.deepStrictEqual(got, ['bus', 'metro'], 'both the M5 bus stop and the M5 metro station are candidates');
});
/* ===================== Task 7c2: every city's rail rides add up to its track (İZBAN rode ~80 km in ~0 min) ===================== */
const SIX = ['istanbul', 'ankara', 'bursa', 'antalya', 'izmir', 'kocaeli'];
const LINE_TIMING_IST = vm.runInNewContext('(' + /const LINE_TIMING_IST = (\{[\s\S]*?\n\});/.exec(APP)[1] + ')');
/* the city's rail lines with the app's own ride edges (rideKit) built over them, and each line's ride speed read off the same
   build (a 1 km two-stop line with the same ref and kind takes 60/speed minutes) */
function cityRides(city) {
  const C = H.cities()[city], lines = projectedCity(city), timing = C.timing || LINE_TIMING_IST;
  const G = rideKit(lines, timing, C.has);
  const probe = rideKit(lines.map(l => twoStops(l.ref, l.kind, 1000)), timing, C.has);
  return lines.map(l => {
    const kmh = 60 / rideW(probe, l.ref);
    const mins = l.stations.slice(1).map((s, i) => G[l.ref + '#' + i].find(e => e.to === l.ref + '#' + (i + 1)).w);
    const s = l.stations.map(x => x._s), lo = Math.min(...s), hi = Math.max(...s);
    /* the line's track: ALL its paths (_lenAll), less its main path beyond its end stations (a terminal loop like T2's at
       Taksim, a siding past the last stop). A line whose stations ride only part of its track (İZBAN: 55.7 of 135 km) fails. */
    const trackM = l._lenAll - lo - (l._len - hi);
    return { city, l, kmh, mins, trackM };
  });
}
test('routing-b: every rail line in all six cities rides its stations in order', () => {
  const bad = SIX.flatMap(c => projectedCity(c).map(l => [c + ' ' + l.ref, outOfOrder(l)])).filter(([, o]) => o.length);
  assert.deepStrictEqual(bad, [], 'a station out of order makes a ride jump back and forth along the line');
});
test("routing-b: every rail line's full ride takes its track length at its ride speed, within 15%", () => {
  const bad = [];
  for (const c of SIX) for (const r of cityRides(c)) {
    const ride = r.mins.reduce((a, b) => a + b, 0), want = r.trackM / 1000 / r.kmh * 60;
    if (Math.abs(ride - want) > 0.15 * want) bad.push(c + ' ' + r.l.ref + ': rides ' + ride.toFixed(1) + ' min, its ' + (r.trackM / 1000).toFixed(1) + ' km at ' + r.kmh + ' km/h is ' + want.toFixed(1));
  }
  assert.deepStrictEqual(bad, [], 'the rides cover the whole line');
  assert.ok(cityRides('izmir').length >= 5 && SIX.every(c => cityRides(c).length), 'every city has rail lines to check');
});
test('routing-b: no rail ride between stations more than 300 m apart is 0 min (or under half the straight line)', () => {
  const bad = [];
  for (const c of SIX) for (const r of cityRides(c)) r.mins.forEach((w, i) => {
    const a = r.l.stations[i], b = r.l.stations[i + 1], crow = metersBetween([a.lat, a.lng], [b.lat, b.lng]);
    if (crow > 300 && w < 0.5 * (crow / 1000 / r.kmh * 60)) bad.push(c + ' ' + r.l.ref + ' ' + a.name + ' -> ' + b.name + ': ' + Math.round(crow) + ' m apart, ' + w.toFixed(2) + ' min');
  });
  assert.deepStrictEqual(bad, [], 'a track is never shorter than the straight line between two stations');
});
test('routing-b: İZBAN is one train path from Aliağa to Selçuk, about its published 136 km', () => {
  const z = projectedCity('izmir').find(l => l.ref === 'İZBAN');
  assert.ok(z, 'İZBAN is in the shipped İzmir lines');
  const names = z.stations.map(s => s.name);
  assert.deepStrictEqual([names[0], names[names.length - 1]], ['Aliağa', 'Selçuk'], 'it reads Aliağa → Selçuk, like its official name');
  /* the order the track gives (each station is within 20 m of it); the stations are OSM's, none added or moved */
  const i = n => names.indexOf(n);
  assert.deepStrictEqual(names.slice(i('Karşıyaka'), i('Kemer') + 1), ['Karşıyaka', 'Alaybey', 'Naldöken', 'Turan', 'Bayraklı', 'Salhane', 'Halkapınar', 'Hilal', 'Kemer']);
  assert.deepStrictEqual(names.slice(i('Cumaovası')), ['Cumaovası', 'Develi', 'Tekeli', 'Pancar', 'Kuşçuburun', 'Torbalı', 'Tepeköy', 'Sağlık', 'Belevi', 'Selçuk']);
  const far = z.stations.filter(st => {
    let best = Infinity; const c = z.paths[0], ky = 111195, kx = ky * Math.cos(st.lat * Math.PI / 180);   // metres per degree
    for (let k = 0; k < c.length - 1; k++) {
      const ax = (c[k][1] - st.lng) * kx, ay = (c[k][0] - st.lat) * ky, dx = (c[k + 1][1] - c[k][1]) * kx, dy = (c[k + 1][0] - c[k][0]) * ky;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) || 1)));
      best = Math.min(best, Math.hypot(ax + dx * t, ay + dy * t));
    }
    return best > 150; }).map(st => st.name);
  assert.deepStrictEqual(far, [], 'every station is on paths[0], the one path project() measures `_s` along');
  /* izban.com.tr "İstasyonlar" (Single.aspx?MenuId=17), read 2026-11-24: the line is "136 kilometrelik" */
  const km = rideMetres(z) / 1000;
  assert.ok(Math.abs(km - 136) <= 136 * 0.05, 'Aliağa → Selçuk rides ' + km.toFixed(1) + ' km, within 5% of the published 136 km');
  const r = cityRides('izmir').find(x => x.l.ref === 'İZBAN'), at = n => i(n);
  const min = (a, b) => r.mins.slice(Math.min(at(a), at(b)), Math.max(at(a), at(b))).reduce((x, y) => x + y, 0);
  assert.ok(min('Halkapınar', 'Cumaovası') > 25, 'Halkapınar → Cumaovası (about 23 km of track) is no longer 1 min: ' + min('Halkapınar', 'Cumaovası').toFixed(1));
  assert.ok(min('Halkapınar', 'Torbalı') > 45, 'nor Halkapınar → Torbalı (about 45 km) 0.2 min: ' + min('Halkapınar', 'Torbalı').toFixed(1));
});
test('routing-b: the İzmir line generator joins a line\'s pieces over the real track between them, never a straight line', () => {
  const { joinChains } = require('../fix-fragments.cjs');
  /* two pieces of one east-west line with a 600 m gap; the OSM answer holds the track across it (bent, so it is not the straight line) */
  const A = [[38.0, 27.00], [38.0, 27.01], [38.0, 27.02]], B = [[38.0, 27.027], [38.0, 27.04], [38.0, 27.05]];
  const st = (name, lng) => ({ name, lat: 38.0, lng });
  const line = () => ({ ref: 'X', kind: 'suburban', official: 'X · West – East', paths: [B.map(q => q.slice()), A.map(q => q.slice())],
    stations: [st('Mid', 27.035), st('East', 27.05), st('West', 27.0), st('Near', 27.015)] });
  const way = (id, pts, tags) => ({ type: 'way', id, nodes: pts.map((_, k) => id * 100 + k), geometry: pts.map(q => ({ lat: q[0], lon: q[1] })), tags });
  const elements = [way(1, [[38.0, 27.018], [38.0, 27.02], [38.0005, 27.0235], [38.0, 27.027], [38.0, 27.029]], { railway: 'rail', electrified: 'contact_line' })];
  elements[0].nodes[1] = 999; elements[0].nodes[3] = 998;   // plain node ids; the graph is built from the ways' own nodes
  const r = joinChains(line(), elements);
  assert.ok(r.paths && /joined path/.test(r.action), 'joined: ' + r.action);
  assert.deepStrictEqual(r.stations.map(s => s.name), ['West', 'Near', 'Mid', 'East'], 'stations in track order, read the way the official name does');
  const p0 = r.paths[0], len = p0.reduce((s, q, k) => k ? s + metersBetween(p0[k - 1], q) : 0, 0);
  assert.ok(len > metersBetween(A[0], B[2]) + 1, 'the join follows the bent track, not the straight line (' + Math.round(len) + ' m)');
  assert.ok(p0.some(q => Math.abs(q[0] - 38.0005) < 1e-6), 'the connector\'s own OSM point is in the path');
  assert.strictEqual(r.paths.length, 1, 'the joined pieces are not left behind as extra paths');
  assert.ok(/REVIEW/.test(joinChains(line(), []).action) && !joinChains(line(), []).paths, 'with no connecting track it reports and changes nothing');
  assert.ok(/REVIEW/.test(joinChains(line(), null).action), 'and with no connector source at all');
  assert.strictEqual(joinChains({ ...line(), paths: [A.concat(B)] }, null).action, null, 'a line already on one path is left alone');
  assert.ok(/joinChains\(l, elements\)/.test(H.readData('fix-fragments.cjs')), 'the generator runs it over every İzmir line');
});
test('routing-b: the routing graph knows which direction of a bus line a stop is on', () => {
  const k2 = integrateKit('istanbul', [busLine('99A', 3), { ...busLine('99A', 4), dir: 1 }, busLine('500T')]);
  const dirs = new Set(Object.entries(k2.ctx.nodeMeta).filter(([, m]) => m.ref === '99A').map(([, m]) => m.li));
  assert.deepStrictEqual([...dirs].sort(), [0, 1], 'each 99A stop carries the BUS_GRAPH index of its direction');
  assert.ok(Object.entries(k2.ctx.nodeMeta).every(([k, m]) => k === 'b' + m.li + '_' + m.idx), 'li matches the node key');
});

/* ===================== Task 7e (C5): the A* speed bound is a true and tight upper bound ===================== */
/* FASTEST_KMH as the shipped page derives it, for a given set of live lines (the IIFE lifted out of the built page). */
function fastestKit(lines, timing, has) {
  // the derived form, or (a break the mutation check tries) a plain number, which then has to meet the same checks
  const f = /const FASTEST_KMH = (?:\(\(\) => \{[\s\S]*?\}\)\(\)|[\d.]+);/.exec(APP);
  assert.ok(f, 'FASTEST_KMH not found');
  const kind = /const KIND = (\{[\s\S]*?\n\});/.exec(APP), def = /const ROUTE_SPEED_DEFAULT = (\{[^}]*\});/.exec(APP);
  const bus = /const BUS_SPEED = ([\d.]+);/.exec(APP);
  assert.ok(kind && def && bus, 'KIND / ROUTE_SPEED_DEFAULT / BUS_SPEED not found');
  const ctx = { Object, Math, liveLines: lines, LINE_TIMING: timing, HAS: has || { lineTiming: true } };
  vm.createContext(ctx);
  vm.runInContext(['const KIND = ' + kind[1] + ';', 'const ROUTE_SPEED_DEFAULT = ' + def[1] + ';', fnSrcAll('routeRideSpeed'),
    'const BUS_SPEED = ' + bus[1] + ';', f[0], 'this.F = FASTEST_KMH;'].join('\n'), ctx);
  return ctx.F;
}
/* every live, routed line of a city (rail AND ferries: the app's liveLines), projected as the app does */
function liveCity(city) {
  const ctx = { Math, Infinity, metersBetween, Date };
  vm.createContext(ctx);
  vm.runInContext(fnSrcAll('project') + '\n' + fnSrcAll('isLive') + '\nthis.project = project; this.isLive = isLive;', ctx);
  return JSON.parse(JSON.stringify(H.cities()[city].lines))
    .filter(l => ctx.isLive(l) && l.scope !== 'intercity' && l.stations && l.stations.length >= 2 && l.paths && l.paths.length)
    .map(l => { ctx.project(l); return l; });
}
const BUS_DATA_CITIES = ['istanbul', 'ankara', 'izmir', 'kocaeli'];
test('routing-b: the A* speed bound is at least every edge speed in every city (the heuristic is admissible)', () => {
  const bad = [], pace = vm.runInNewContext('(' + /const WALK_PACE=(\{[^}]*\})/.exec(APP)[1] + ')');
  const fastWalk = Math.max(...Object.values(pace));                       // metres per minute, the fastest walking setting
  const TRANSFER_M = +/const TRANSFER_M = (\d+);/.exec(APP)[1], bus = +/const BUS_SPEED = ([\d.]+);/.exec(APP)[1];
  /* The heuristic is flat-earth (one cos for the whole search), the edges are haversine: 2% covers the difference across a
     city (cos 38.0° vs 38.9° on İZBAN is 1%). An edge must not be faster than the bound less that. */
  const lim = F => F / 1.02;
  for (const c of SIX) {
    const C = H.cities()[c], lines = liveCity(c), timing = C.timing || LINE_TIMING_IST;
    const F = fastestKit(lines, timing, C.has);
    // ride edges: rail, ferries, funiculars, cable cars, the Metrobüs, as 07-routing.js builds them
    const G = rideKit(lines, timing, C.has);
    for (const l of lines) {
      l.stations.slice(1).forEach((b, i) => {
        const a = l.stations[i], w = G[l.ref + '#' + i].find(e => e.to === l.ref + '#' + (i + 1)).w;
        const kmh = metersBetween([a.lat, a.lng], [b.lat, b.lng]) / 1000 / (w / 60);
        if (kmh > lim(F)) bad.push(c + ' ' + l.ref + ' ' + a.name + ' -> ' + b.name + ': ' + kmh.toFixed(1) + ' km/h over the bound ' + F.toFixed(1));
      });
    }
    // a change between two lines: at most TRANSFER_M in never less than 2 minutes (changeMin's floor), even at the fastest pace
    const chg = TRANSFER_M / 1000 / (2 / 60);
    if (chg > lim(F)) bad.push(c + ': a ' + TRANSFER_M + ' m change in 2 min is ' + chg + ' km/h');
    if (fastWalk * 60 / 1000 > lim(F)) bad.push(c + ': the fastest walking pace beats the bound');
    // buses: the city's real bus graph through the app's own integrateBuses; bus rides and bus changes (at the fastest pace)
    if (BUS_DATA_CITIES.includes(c)) {
      const kb = integrateKit(c, require('../bus-data-' + c + '.json').graph), nm = kb.ctx.nodeMeta;
      let rides = 0;
      for (const [u, adj] of Object.entries(kb.ctx.G)) for (const e of adj) {
        const um = nm[u], vm2 = nm[e.to], m = metersBetween([um.lat, um.lng], [vm2.lat, vm2.lng]);
        const mins = e.xm != null ? k.changeMin(um.name, um.kind, um.ref, vm2.name, vm2.kind, vm2.ref, e.xm, fastWalk) : e.w;
        if (e.xm == null) rides++;
        const kmh = m / 1000 / (mins / 60);
        if (kmh > lim(F) || kmh > lim(bus * 1.05)) bad.push(c + ' bus ' + um.ref + ' ' + um.name + ' -> ' + vm2.ref + ' ' + vm2.name + ': ' + kmh.toFixed(1) + ' km/h');
      }
      assert.ok(rides > 1000, c + ' has its bus rides in the check');
    }
  }
  assert.deepStrictEqual(bad, [], 'nothing on the network is faster than the speed the A* heuristic divides by');
});
test('routing-b: the A* speed bound comes from the routing speeds, not the map animation (a tight bound expands less)', () => {
  // a network of one metro at its published 38 km/h: the bound is 38 x 1.05, not the subway animation speed (70) or a 60 floor
  assert.ok(Math.abs(fastestKit([twoStops('M2', 'subway', 3000)], { M2: { spd: 38, peak: 4, off: 9 } }) - 38 * 1.05) < 1e-9);
  // Marmaray at its commercial 42 km/h does not pull the bound up to its 95 km/h animation speed
  assert.ok(Math.abs(fastestKit([twoStops('Marmaray', 'marmaray', 9000)], { Marmaray: { spd: 42, peak: 5, off: 12 } }) - 42 * 1.05) < 1e-9);
  // a city of slow trams still bounds its buses (18 km/h): a bus ride is an edge too
  const bus = +/const BUS_SPEED = ([\d.]+);/.exec(APP)[1];
  assert.ok(Math.abs(fastestKit([twoStops('T1', 'tram', 2000)], {}) - Math.max(18, bus) * 1.05) < 1e-9, 'trams at 18, buses at ' + bus);
  // every real city: the bound is the fastest of its own lines' routing speeds and the bus speed, plus the 5% headroom
  for (const c of SIX) {
    const C = H.cities()[c], lines = liveCity(c), timing = C.timing || LINE_TIMING_IST;
    const probe = rideKit(lines.map(l => twoStops(l.ref, l.kind, 1000)), timing, C.has);
    const top = Math.max(bus, ...lines.map(l => 60 / rideW(probe, l.ref)));
    assert.ok(Math.abs(fastestKit(lines, timing, C.has) - top * 1.05) < 1e-9, c + ': the bound is ' + top.toFixed(1) + ' x 1.05');
  }
});
/* Task 7e: the two fixed costs found by profiling the slow short trips (G2, G12 at 08:30; laptop, Edge). */
test('routing-b: the alternatives look up the stops near both ends once per request, not once per search', () => {
  const { graph, bundle } = bundleGraph();
  const kit = optionsKit(graph);
  kit.ctx.siblingBuses = (b, a, ex) => bundle.filter(r => r !== ex);
  const real = kit.ctx.nearbyNodes; let n = 0;
  kit.ctx.nearbyNodes = function () { n++; return real.apply(this, arguments); };
  const opts = kit.routeOptions(pointAt(0, 0), pointAt(3000, 0), 4);
  assert.ok(kit.calls >= 3, 'several searches ran: ' + kit.calls);
  assert.strictEqual(n, 2, 'one grid scan for the origin and one for the destination, shared by all ' + kit.calls + ' searches');
  assert.ok(opts.some(x => x.it.steps.some(s => s.type === 'ride' && s.ref === 'X')), 'and the cards are still found');
  // a search on its own (the trip alerts, the map's route-to) still finds its own stops
  n = 0; assert.ok(kit.routeXY(pointAt(0, 0), pointAt(3000, 0), null, 600)); assert.strictEqual(n, 2);
});
test("routing-b: the day type builds its date formatter once (a search asks it once per bus line)", () => {
  const a = APP.indexOf('let _depDayFmt');
  assert.ok(a >= 0, 'the formatter is not kept');
  let built = 0, day = 'Sat';
  const ctx = { Date, Intl: { DateTimeFormat: function () { built++; this.format = () => day; } } };
  vm.createContext(ctx);
  // V5.2 (B5): the clock read moved into istWeekday / weekdayType, lifted with depDayType when the build has them
  const helpers = ['istWeekday', 'weekdayType'].filter(n => APP.includes('function ' + n + '(')).map(fnSrcAll).join('\n');
  vm.runInContext(APP.slice(a, APP.indexOf('\n', a)) + '\n' + helpers + '\n' + fnSrcAll('depDayType') + '\nthis.f = depDayType;', ctx);
  for (let i = 0; i < 300; i++) assert.strictEqual(ctx.f(500), 'sat');
  assert.strictEqual(built, 1, 'one formatter for 300 calls');
  day = 'Mon'; assert.strictEqual(ctx.f(500), 'wd', 'and every call still reads the clock');
});
/* A city-like test network: a grid of bus lines (rows and columns every 500 m, a stop every 250 m, 18 km/h plus the 0.45 min
   dwell, as integrateBuses times them), a change edge where two lines meet, and one metro (45 km/h) along the middle row. */
function busGridGraph(seed) {
  let x = seed; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const nodes = {}, edges = {}, waits = {}, N = 13, STEP = 250;
  const add = (id, ref, kind, n, e, idx) => { nodes[id] = stop(ref, kind, n, e, idx); edges[id] = []; };
  const link = (a, b, w) => { edges[a].push({ to: b, w }); edges[b].push({ to: a, w }); };
  const busW = m => m / 1000 / 18 * 60 + 0.45;
  for (let r = 0; r < N; r += 2) for (let c = 0; c < N; c++) add('h' + r + '_' + c, 'H' + r, 'bus', r * STEP, c * STEP, c);
  for (let c = 0; c < N; c += 2) for (let r = 0; r < N; r++) add('v' + c + '_' + r, 'V' + c, 'bus', r * STEP, c * STEP, r);
  for (let r = 0; r < N; r += 2) { waits['H' + r] = 2 + Math.floor(rnd() * 8); for (let c = 1; c < N; c++) link('h' + r + '_' + (c - 1), 'h' + r + '_' + c, busW(STEP)); }
  for (let c = 0; c < N; c += 2) { waits['V' + c] = 2 + Math.floor(rnd() * 8); for (let r = 1; r < N; r++) link('v' + c + '_' + (r - 1), 'v' + c + '_' + r, busW(STEP)); }
  for (let r = 0; r < N; r += 2) for (let c = 0; c < N; c += 2) { const a = 'h' + r + '_' + c, b = 'v' + c + '_' + r;
    edges[a].push(xfer(b, 20)); edges[b].push(xfer(a, 20)); }
  const mr = 6; waits.M = 3;   // the metro: every other column on row 6, a change to the bus stop it stands on
  for (let c = 0; c < N; c += 2) { add('m' + c, 'M', 'subway', mr * STEP + 30, c * STEP, c / 2);
    edges['m' + c].push(xfer('h' + mr + '_' + c, 30)); edges['h' + mr + '_' + c].push(xfer('m' + c, 30));
    if (c) link('m' + (c - 2), 'm' + c, 2 * STEP / 1000 / 45 * 60); }
  return { nodes, edges, waits };
}
test("routing-b: a bus stop's A* estimate is the bus speed or the change off the buses: same routes, fewer stops expanded", () => {
  const N = 13 * 250;
  let fewer = 0, total = 0, popsBus = 0, popsPlain = 0;
  for (const seed of [7, 11, 13]) {
    const kit = engineKit(busGridGraph(seed)), P = kit.ctx.MinHeap.prototype, pop = P.pop;
    let pops = 0; P.pop = function () { pops++; return pop.call(this); };
    /* buses at their 18 km/h against BUS_SPEED = FASTEST_KMH / 1.05, which makes a bus stop's estimate the plain straight line
       at FASTEST_KMH: the old heuristic */
    const lineAware = () => { kit.ctx.BUS_SPEED = 18; };
    const plainH = () => { kit.ctx.BUS_SPEED = kit.ctx.FASTEST_KMH / 1.05; };
    for (const [o, d] of [[[0, 0], [N, N]], [[0, N], [N, 0]], [[1500, 0], [1500, N]], [[100, 600], [2900, 2400]], [[3000, 200], [200, 1700]]]) {
      const a = pointAt(...o), b = pointAt(...d);
      lineAware(); pops = 0;
      const withBus = kit.routeXY(a, b, null, 600), p1 = pops;
      plainH(); pops = 0;
      const plain = kit.routeXY(a, b, null, 600), p2 = pops;
      assert.ok(withBus && plain, 'a route exists');
      assert.deepStrictEqual(withBus.path, plain.path, 'the same route (the estimate is still a lower bound)');
      assert.ok(Math.abs(withBus.doorTotal - plain.doorTotal) < 1e-9, 'the same door-to-door time');
      // a penalised search (the alternatives) too
      lineAware(); const pen = new Set(withBus.path.map(k => kit.ctx.nodeMeta[k].ref));
      const alt1 = kit.routeXY(a, b, pen, 600); plainH(); const alt2 = kit.routeXY(a, b, pen, 600);
      assert.deepStrictEqual(alt1 && alt1.path, alt2 && alt2.path, 'the same alternative');
      total++; if (p1 < p2) fewer++; popsBus += p1; popsPlain += p2;
    }
    P.pop = pop;
  }
  assert.ok(fewer >= total * 0.6 && popsBus < 0.95 * popsPlain, 'fewer stops expanded: ' + popsBus + ' vs ' + popsPlain + ' (' + fewer + '/' + total + ' trips)');
});
test('routing-b: a change into a stop the search already reached more cheaply does not read its wait', () => {
  /* Two parallel buses from the door to 1 km north, their far stops 20 m apart, the destination there. Each line is a starting
     line; when the search pops one far stop, the other is already reached at about the same cost, and a change (2 min walk
     floor, bus-bus penalty 7, then a wait) cannot beat it. Its wait is not read for that (task 7e: most change edges in a bus
     clique end like this). */
  const nodes = { a0: stop('A', 'bus', 0, 10, 0), a1: stop('A', 'bus', 1000, 10, 1), b0: stop('B', 'bus', 0, -10, 0), b1: stop('B', 'bus', 1000, -10, 1) };
  const edges = { a0: [{ to: 'a1', w: 3.8 }], a1: [{ to: 'a0', w: 3.8 }, xfer('b1', 20)], b0: [{ to: 'b1', w: 3.9 }], b1: [{ to: 'b0', w: 3.9 }, xfer('a1', 20)] };
  const kit = engineKit({ nodes, edges, waits: { A: 5, B: 5 } });
  const real = kit.ctx.waitAt, calls = [];
  kit.ctx.waitAt = function (ref, isBus, atMin) { calls.push(ref + '@' + atMin.toFixed(2)); return real.apply(this, arguments); };
  const res = kit.routeXY(pointAt(0, 0), pointAt(1000, 0), null, 600);
  assert.ok(res && res.path.join('>') === 'a0>a1', 'the A bus straight there: ' + (res && res.path.join('>')));
  // two boardings at the door, and the one the shown time re-reads for the chosen route: no wait read for a change
  assert.strictEqual(calls.length, 3, 'waits read: ' + calls.join(' '));
});
test('routing-b: the stops near a point are exactly the ones within the radius (the quick flat test drops none)', () => {
  let x = 42; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const nodes = {};
  for (let i = 0; i < 4000; i++) nodes['n' + i] = stop('L' + i, i % 3 ? 'bus' : 'subway', (rnd() - 0.5) * 3000, (rnd() - 0.5) * 3000, 0);
  // a ring of stops right at the edge: 1099.5 m and 1100.5 m from the point, every 3 degrees
  for (let a = 0; a < 120; a++) for (const r of [1099.5, 1100.5]) nodes['e' + a + '_' + r] = stop('E' + a + r, 'bus', r * Math.cos(a * Math.PI / 60), r * Math.sin(a * Math.PI / 60), 0);
  const kit = engineKit({ nodes, edges: {} }), o = pointAt(0, 0);
  const got = Array.from(kit.nearbyNodes(o.lat, o.lng, 1100, 100000), e => e[0]).sort();
  const want = Object.keys(nodes).filter(k => kit.ctx.metersBetween([o.lat, o.lng], [kit.ctx.nodeMeta[k].lat, kit.ctx.nodeMeta[k].lng]) <= 1100).sort();
  assert.ok(want.length > 400, 'a real test: ' + want.length + ' stops inside');
  const miss = want.filter(k => !got.includes(k)), extra = got.filter(k => !want.includes(k));
  assert.deepStrictEqual([miss, extra], [[], []], "every stop within 1100 m by the haversine, and no other");
});
test("routing-b: a bus stop's A* estimate stays a lower bound: a bus to a fast metro still beats a slower direct tram", () => {
  /* The bus stop's estimate is min(the straight line at bus speed, the straight line at FASTEST_KMH + the 4 min change off the
     bus). Without the second half it overestimates a stop from which a fast line goes on: here the bus stop 1.5 km up the road
     is 10 km from the destination by metro, and "10 km at bus speed" would make A* settle for the slower tram first. */
  const nodes = { b0: stop('A', 'bus', 0, 0, 0), b1: stop('A', 'bus', 1500, 0, 1), m0: stop('M', 'subway', 1500, 20, 0), m1: stop('M', 'subway', 11500, 20, 1),
                  t0: stop('T', 'tram', 0, 30, 0), t1: stop('T', 'tram', 11500, 30, 1) };
  const edges = { b0: [{ to: 'b1', w: 1.5 / 18 * 60 + 0.45 }], b1: [{ to: 'b0', w: 1.5 / 18 * 60 + 0.45 }, xfer('m0', 20)],
                  m0: [xfer('b1', 20), { to: 'm1', w: 10 / 57 * 60 }], m1: [{ to: 'm0', w: 10 / 57 * 60 }],
                  t0: [{ to: 't1', w: 11.5 / 25 * 60 }], t1: [{ to: 't0', w: 11.5 / 25 * 60 }] };
  const kit = engineKit({ nodes, edges, waits: { A: 5, M: 3, T: 5 } });
  kit.ctx.BUS_SPEED = 18;
  const res = kit.routeXY(pointAt(0, 0), pointAt(11500, 0), null, 600);
  assert.ok(res, 'a route exists');
  assert.deepStrictEqual(Array.from(res.path), ['b0', 'b1', 'm0', 'm1'], 'the bus and the metro, not the slower tram: ' + res.path.join('>'));
  kit.ctx.BUS_SPEED = kit.ctx.FASTEST_KMH / 1.05;   // the plain estimate finds the same
  assert.deepStrictEqual(Array.from(kit.routeXY(pointAt(0, 0), pointAt(11500, 0), null, 600).path), ['b0', 'b1', 'm0', 'm1']);
});

/* ===================== Task 7f (C6): review fixes and polish ===================== */
test("routing-b: every way off a bus costs the search at least the change a bus stop's A* estimate assumes", () => {
  /* routeXY's bus-stop estimate is min(straight line at bus speed, straight line at FASTEST_KMH + OFF_BUS), OFF_BUS being
     xferPenalty('bus', 'rail'). It is a lower bound only while EVERY change between a bus and anything else costs at least
     that much, both ways. The kinds are the ones the shipped data holds, in all six cities, plus the graph's default 'rail'. */
  const rx = /OFF_BUS = xferPenalty\('bus', '([^']+)'\)/.exec(fnSrcAll('routeXY'));
  assert.ok(rx, "routeXY's OFF_BUS is read from xferPenalty");
  const OFF_BUS = k.xferPenalty('bus', rx[1]);
  const kinds = new Set(['rail']);
  for (const c of SIX) for (const l of H.cities()[c].lines) if (l.kind && l.kind !== 'bus') kinds.add(l.kind);
  assert.ok(kinds.size >= 7, 'the data holds the rail kinds, the Metrobüs, ferries, funiculars, cable cars: ' + [...kinds]);
  const low = [...kinds].flatMap(x => [['bus', x], [x, 'bus']]).map(([a, b]) => [a, b, k.xferPenalty(a, b)]).filter(r => !(r[2] >= OFF_BUS));
  assert.deepStrictEqual(low, [], 'no change between a bus and ' + [...kinds].join('/') + ' costs less than OFF_BUS = ' + OFF_BUS);
  assert.ok(OFF_BUS > 0, 'and the way off the buses costs something');
});

test('routing-b: Go mode walks include the platform minutes, as the card does', () => {
  const g = railTrip(), kit = engineKit({ nodes: g.nodes, edges: g.edges });
  kit.ctx.waitAt = peakWaits; kit.ctx.t = s => s;
  vm.runInContext(fnSrcAll('itDoor') + '\n' + fnSrcAll('buildGoPlan') + '\nthis.go = buildGoPlan;', kit.ctx);
  const res = kit.routeXY(pointAt(0, 0), pointAt(4400, 0), null, 510), it = kit.buildItinerary(res);
  const card = it.steps.filter(s => s.type === 'walk'), go = kit.ctx.go(res, it).steps.filter(s => s.type === 'walk');
  assert.strictEqual(go.length, 2, 'a walk at each end');
  assert.ok(Math.abs(go[0].mins - (res.oWalk + 2.5)) < 1e-9, 'the first walk includes its 2.5 platform minutes: ' + go[0].mins);
  assert.ok(Math.abs(go[1].mins - (res.dWalk + 2.5)) < 1e-9 && go[1].dest, 'and so does the last: ' + go[1].mins);
  assert.deepStrictEqual(go.map(s => s.mins), card.map(s => s.mins), 'the same minutes as the card');
  assert.ok(go[0].toLat === g.nodes.a1.lat && go[1].toLat === res.dest.lat, 'each walk still leads to its stop / the door');
  card[0].mins += 1.5;                                                  // an online walking path refined the card's walk
  assert.strictEqual(kit.ctx.go(res, it).steps[0].mins, card[0].mins, 'Go follows the refined card');
  // the walk card: one walk, door to door
  const w = { steps: [{ type: 'walk', mins: 12, dest: true }], total: 12, doorTotal: 12, walkOnly: true };
  const wres = { path: [], oWalk: 12, dWalk: 0, accessMin: [0, 0], origin: res.origin, dest: res.dest };
  assert.deepStrictEqual(Array.from(kit.ctx.go(wres, w).steps, s => [s.type, s.mins, !!s.dest]), [['walk', 12, true]], 'the walk card is one walk');
});

/* warmKit: twoCardKit plus the app's own chips (renderOptChips: the tap handler), selectOption and warmAllOptions, replaying
   runRoute's last three steps. The timetables arrive when the test calls release(); FAST then turns out slower (26 vs 25), so
   the re-rank puts SLOW first. */
function warmKit() {
  const k2 = twoCardKit(), ctx = k2.ctx, shown = [], chips = {};
  let release = null;
  const chipsEl = { innerHTML: '', querySelectorAll: () => ctx.currentOpts.map((_, i) => ({ dataset: { i: String(i) }, classList: { toggle() {} },
    addEventListener: (ev, fn) => { if (ev === 'click') chips[i] = fn; } })) };
  const stepsEl = { innerHTML: '', insertBefore() {} };
  Object.assign(ctx, {
    fareKnown: () => true,   // V6.0 Wave 1b: a city with fares (02-settings.js)
    warmTimetables: () => new Promise(r => { release = r; }), timetableHTML: () => '', stepsHTML: () => '', updatePlanEta(v) { ctx.eta = v; },
    setRouteFocus() {}, showItinerary(res, it) { shown.push(it); }, t: s => s, optLines: () => '',
    document: { getElementById: id => (id === 'rOpts' ? chipsEl : id === 'rSteps' ? stepsEl : null), querySelectorAll: () => [] },
  });
  const decl = re => { const m = re.exec(APP); return m ? m[0] : ''; };
  vm.runInContext([decl(/let optsGen = 0;/), decl(/let optTapGen = [^;]*;/), fnSrcAll('renderOptChips'), fnSrcAll('itinRefs'),
    fnSrcAll('selectOption'), 'async ' + fnSrcAll('warmAllOptions'),
    'this.run = () => { renderOptChips(); selectOption(0); return warmAllOptions(++optsGen); };'].join('\n'), ctx);
  return { ...k2, shown, tap: i => chips[i](), release: () => release(1), run: () => ctx.run() };
}
test('routing-b: when the timetables re-rank the cards, the new fastest card opens unless the rider tapped one', async () => {
  assert.ok(/selectOption\(0\);[\s\S]*warmAllOptions\(\+\+optsGen\)/.test(fnSrcAll('runRoute')), 'runRoute opens card 1, then warms every card');
  // no tap: the card that is now first (SLOW, 25 min) opens
  const a = warmKit(), pa = a.run(); a.release(); await pa;
  assert.strictEqual(a.ctx.currentOpts[0], a.B, 'SLOW is first after the timetables (25 vs 26)');
  assert.strictEqual(a.ctx.currentOptIdx, 0, 'and it is the open card');
  assert.strictEqual(a.shown[a.shown.length - 1], a.B.it, 'its route is drawn');
  // a tap while the timetables load: the rider's card stays open
  const b = warmKit(), pb = b.run(); b.tap(0); b.release(); await pb;
  assert.strictEqual(b.ctx.currentOpts[b.ctx.currentOptIdx], b.A, 'the tapped card stays open (now card 2)');
  assert.strictEqual(b.shown[b.shown.length - 1], b.A.it, 'and nothing else is drawn over it');
  // a tap in an EARLIER search does not hold the next one back
  const c = warmKit(); c.run(); c.tap(1); const pc = c.run(); c.release(); await pc;
  assert.strictEqual(c.ctx.currentOpts[c.ctx.currentOptIdx], c.B, 'a new search follows its own fastest card');
  /* fix round 1: Go started on the open card before the timetables arrive is the rider's choice too. Switching cards then would
     clear routeLayer (the Go route and its breadcrumb) and replace goCurrent under the running guidance. */
  const g = warmKit(), gx = g.ctx, el = { classList: { add() {}, remove() {} }, style: {} }, gid = gx.document.getElementById;
  Object.assign(gx, { L: { polyline: () => ({ addTo: () => ({}) }) }, routeLayer: {}, lineRenderer: null, geoSupported: () => false,
    renderGo() {}, buildGoPlan: () => ({ steps: [{ type: 'walk' }], dName: 'B' }) });
  gx.document = { ...gx.document, body: el, getElementById: id => (/^go/.test(id) ? el : gid(id)) };
  vm.runInContext(fnSrcAll('startGo'), gx);
  const pg = g.run(); gx.goCurrent = { res: { dest: { lat: 41, lng: 29 } }, it: g.A.it };
  gx.startGo(); const drawn = g.shown.length; g.release(); await pg;
  assert.ok(gx.goState, 'Go is running');
  assert.strictEqual(gx.currentOpts[gx.currentOptIdx], g.A, 'the card Go guides stays the open card');
  assert.strictEqual(g.shown.length, drawn, 'and no other card is drawn over the Go route');
  // a NEW search (runRoute ends Go) with the same two cards, engine-timed again: it follows its own fastest card
  g.A.it.doorTotal = 20; delete g.A.it.engineDoor; gx.currentOpts = [g.A, g.B]; gx.currentOptIdx = 0; gx.goState = null;
  const pg2 = g.run(); g.release(); await pg2;
  assert.strictEqual(gx.currentOpts[gx.currentOptIdx], g.B, 'a new search is not held back by an earlier Go');
  assert.strictEqual(g.shown[g.shown.length - 1], g.B.it, 'its fastest card is drawn');
});

/* Final review fix: a search the rider has LEFT (the Clear button, the clear-route button, the Adventure tab) is over. The warm-up
   still loading for it must not redraw the cleared trip, refit the map or wipe the adventure drawing when the timetables arrive.
   leaveKit adds the app's own Clear / clear-route handlers and setPlannerTab to warmKit, with the DOM they touch stubbed. */
function leaveKit() {
  const w = warmKit(), x = w.ctx, el = () => ({ classList: { add() {}, remove() {}, toggle() {} }, style: {}, innerHTML: '' }), els = {};
  const gid = x.document.getElementById;
  x.document = { ...x.document, getElementById: id => gid(id) || els[id] || (els[id] = el()), querySelectorAll: () => [] };
  Object.assign(x, { routeLayer: { clearLayers() {} }, endpointLayer: { clearLayers() {} }, clearRouteFocus() {}, routeToken: 0, goState: null,
    pickMode: null, plannerMode: 'trip', localStorage: { setItem() {} }, setPoint() {}, renderEndpoints() {}, rebuildAdvRows() {}, drawAdvMarkers() {} });
  /* V6.0.1: a button may name its function (the Clear button calls clearTrip) instead of an inline arrow */
  const handler = id => { const m = new RegExp("getElementById\\('" + id + "'\\)[\\s\\S]{0,40}?addEventListener\\('click', \\(\\)=>\\{([\\s\\S]*?)\\n\\s*\\}\\);").exec(APP)
      || new RegExp("getElementById\\('" + id + "'\\)\\.addEventListener\\('click', (\\w+)\\);").exec(APP);
    assert.ok(m, 'the ' + id + ' handler is found'); return /^\w+$/.test(m[1]) ? m[1] + '();' : m[1]; };
  vm.runInContext([...['abandonSearch', 'dropTrip', 'clearTrip'].filter(n => APP.includes('function ' + n + '(')).map(fnSrcAll), fnSrcAll('setPlannerTab'),
    'this.clearClick = () => {' + handler('clear') + '};', 'this.clearRouteClick = () => {' + handler('clearRouteBtn') + '};'].join('\n'), x);
  return w;
}
test('routing-b: a search the rider left (Clear, clear route, the Adventure tab) is not redrawn when its timetables arrive', async () => {
  // Clear: the trip is cleared while the timetables load
  const a = leaveKit(), pa = a.run(), drawnA = a.shown.length; a.ctx.clearClick(); a.release(); await pa;
  assert.strictEqual(a.shown.length, drawnA, 'nothing is drawn after Clear (the cleared trip does not come back)');
  // a NEW search after Clear follows its own fastest card
  a.A.it.doorTotal = 20; delete a.A.it.engineDoor; a.ctx.currentOpts = [a.A, a.B]; a.ctx.currentOptIdx = 0;
  const pa2 = a.run(); a.release(); await pa2;
  assert.strictEqual(a.ctx.currentOpts[a.ctx.currentOptIdx], a.B, 'a new search after Clear opens its fastest card');
  assert.strictEqual(a.shown[a.shown.length - 1], a.B.it, 'and draws it');
  // the clear-route button
  const c = leaveKit(), pc = c.run(), drawnC = c.shown.length; c.ctx.clearRouteClick(); c.release(); await pc;
  assert.strictEqual(c.shown.length, drawnC, 'nothing is drawn after the clear-route button');
  // the Adventure tab: the adventure drawing is not wiped
  const v = leaveKit(), pv = v.run(), drawnV = v.shown.length; v.ctx.setPlannerTab('adv'); v.release(); await pv;
  assert.strictEqual(v.shown.length, drawnV, 'nothing is drawn over the Adventure tab');
  assert.strictEqual(v.ctx.eta, undefined, 'and the left trip writes no ETA into the history');
  // back to the trip tab before the timetables arrive, no new search: still no stale redraw
  const r = leaveKit(), pr = r.run(), drawnR = r.shown.length; r.ctx.setPlannerTab('adv'); r.ctx.setPlannerTab('trip'); r.release(); await pr;
  assert.strictEqual(r.shown.length, drawnR, 'returning to the trip tab without a new search draws nothing');
  // the tab switch while the cards stay open, then a new search: it follows its own fastest card
  r.A.it.doorTotal = 20; delete r.A.it.engineDoor; r.ctx.currentOpts = [r.A, r.B]; r.ctx.currentOptIdx = 0;
  const pr2 = r.run(); r.release(); await pr2;
  assert.strictEqual(r.ctx.currentOpts[r.ctx.currentOptIdx], r.B, 'a new search after the tab switch opens its fastest card');
});

/* arriveKit (task 7f, C6): one card (a 3 min walk, a 10 min ride, a 3 min walk; the engine expected a 15 min wait, 31 min door to
   door) on a line that leaves at a FIXED 30-minute interval with exact departures: a timetable (`times`), or an operator headway
   (a bus, no list of times). itinPlan and plannedStart are the app's own. */
const T30 = Array.from({ length: 12 }, (_, i) => 379 + 30 * i);   // 06:19, 06:49, ... 08:19 (499), 08:49 (529), ...
function arriveHelpers() {
  return ['prevDepartureGap', 'arriveStepBack'].filter(n => APP.includes('function ' + n + '(')).map(fnSrcAll);
}
function arriveKit(times, o) {
  o = o || {};
  const kit = itinKit({ nodes: {}, edges: {} }, {}), ctx = kit.ctx;
  const ride = { type: 'ride', ref: 'R30', stops: 4, refId: 1, bus: !!o.bus, from: 'A', to: 'B', fromLat: 41, fromLng: 29, toLat: 41.01, toLng: 29 };
  const it = { steps: [{ type: 'walk', mins: 3 }, ride, { type: 'walk', mins: 3 }], total: 16, waitTotal: 15, doorTotal: 31, transfers: 0 };
  ctx.waitAt = () => 15;
  ctx.departureInfo = (ref, q) => {
    let next = times.find(v => v >= q.afterMin); if (next == null) next = times[0] + 1440;
    return { exact: true, next, times: o.bus ? null : times, waitMin: next - q.afterMin, headwayMin: 30,
             source: o.bus ? 'operator' : 'timetable', confidence: 'high', reason: null };
  };
  Object.assign(ctx, { planWhen: { mode: 'arrive', min: 540 }, nowIstanbulMin: () => 400 });
  vm.runInContext([fnSrcAll('itDoor'), fnSrcAll('engineDoor'), ...arriveHelpers(), fnSrcAll('plannedStart'), 'this.ps = plannedStart;'].join('\n'), ctx);
  return { ctx, it, start: () => ctx.ps(it), plan: s => ctx.plan(it, s) };
}
test('routing-b: arrive-by on a 30-minute line steps back to the earlier departure when the shifts still arrive late', () => {
  const a = arriveKit(T30);
  /* the shift loop alone: 09:00 - 31 = 08:29, at the stop 08:32, the 08:49 arrives 09:02; each 2-minute shift earlier catches
     the 08:49 again, so after four the plan still arrives 09:02 */
  assert.ok(a.plan(540 - 31).end > 540, 'the first plan is late: ' + a.plan(509).end);
  const s = a.start(), p = a.plan(s), ride = p.rows.find(r => r.s.type === 'ride');
  assert.ok(p.end <= 540 + 1e-6, 'arrives by 09:00: ' + p.end);
  assert.strictEqual(ride.board, 499, 'on the 08:19, the departure before the 08:49');
  assert.ok(ride.wait < 0.1 && Math.round(s) === 496, 'leaving as late as that train allows (08:16), not 30 minutes earlier: ' + s);
  assert.strictEqual(a.start(), s, 'the same start on every redraw');
  // an operator headway (a bus every 30 minutes, no list of times): the departure one headway before
  const b = arriveKit(T30, { bus: true }), pb = b.plan(b.start());
  assert.ok(pb.end <= 540 + 1e-6 && pb.rows.find(r => r.s.type === 'ride').board === 499, 'the bus too: ' + pb.end);
  // nothing earlier helps (one departure a day): the shift loop's answer stands, so a result is never lost
  const c = arriveKit([529]), sc = c.start();
  assert.ok(Math.abs(sc - 501) < 1e-9, 'the loop start (four 2-minute shifts from 08:29): ' + sc);
  assert.ok(c.plan(sc).end > 540, 'and it honestly arrives at 09:02');
});
