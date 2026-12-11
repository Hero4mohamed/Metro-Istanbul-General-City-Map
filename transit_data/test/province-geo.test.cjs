'use strict';
/* V6.0 Wave 1a: the province border topology (transit_data/province-geo.cjs). Three synthetic squares, in lat/lng inside
   Türkiye's box: A and C (region r1) share an edge, A and B (region r2) share an edge, and (lat 39.5, lng 35.5) is where all
   three meet. A shared edge must be ONE arc, so simplifying it can never open a gap between neighbours. */
const { test } = require('node:test');
const assert = require('node:assert');
const G = require('../province-geo.cjs');

/* a square ring, counter-clockwise, from its south-west corner; `wiggle` adds near-collinear points on its east side */
function square(s, w, size, wiggle) {
  const n = s + size, e = w + size, east = [[s, e]];
  if (wiggle) for (let i = 1; i < 10; i++) east.push([s + size * i / 10, e + (i % 2 ? 0.0004 : -0.0004)]);
  east.push([n, e]);
  return [[s, w]].concat(east, [[n, w]]);
}
const A = { slug: 'A', region: 'r1', rings: [square(39, 35, 0.5, true)] };
// B is east of A: its west side is A's east side, walked the other way (and with the same wiggle points)
const B = { slug: 'B', region: 'r2', rings: [(() => { const a = square(39, 35, 0.5, true); const east = a.slice(1, a.length - 1); return [[39, 35.5], [39, 36], [39.5, 36], [39.5, 35.5]].concat(east.slice(1, -1).reverse()); })()] };
const C = { slug: 'C', region: 'r1', rings: [square(39.5, 35, 0.5, false)] };
const topo = () => G.buildTopology([A, B, C], { tolerance: 0.6 });
const key = p => p[0].toFixed(1) + ',' + p[1].toFixed(1);

test('geo: a shared edge is one arc, used once forward and once reversed', () => {
  const t = topo();
  assert.strictEqual(t.arcs.length, 5, 'arcs: A|B shared, A|C shared, and one own arc each for A, B and C');
  const used = s => t.provinces[s].flat();
  const ab = used('A').map(i => (i < 0 ? ~i : i)).filter(i => used('B').some(j => (j < 0 ? ~j : j) === i));
  assert.strictEqual(ab.length, 1, 'A and B share exactly one arc');
  const inA = used('A').find(i => (i < 0 ? ~i : i) === ab[0]), inB = used('B').find(i => (i < 0 ? ~i : i) === ab[0]);
  assert.ok((inA < 0) !== (inB < 0), 'the shared arc runs forward in one province and reversed in the other');
});

test('geo: simplifying never opens a gap', () => {
  const t = topo();
  const ka = new Set(G.ringsOf(t, 'A')[0].map(key)), kb = G.ringsOf(t, 'B')[0].map(key);
  const shared = kb.filter(k => ka.has(k));
  assert.strictEqual(shared.length, 2, 'the wiggles (under the tolerance) are gone and both corners are kept: ' + shared);
});

test('geo: region outlines skip edges inside a region', () => {
  const t = topo();
  const own = s => new Set(t.provinces[s].flat().map(i => (i < 0 ? ~i : i)));
  const both = (x, y) => [...own(x)].filter(i => own(y).has(i));
  const ac = both('A', 'C')[0], ab = both('A', 'B')[0];
  assert.ok(!t.regions.r1.includes(ac), 'the A|C edge is inside r1');
  assert.ok(t.regions.r1.includes(ab) && t.regions.r2.includes(ab), 'the A|B edge is on both regions\' outlines');
});

test('geo: provinceAt finds the square a point is in, and null outside', () => {
  const t = topo();
  assert.strictEqual(G.provinceAt(t, [39.2, 35.2]), 'A');
  assert.strictEqual(G.provinceAt(t, [39.2, 35.8]), 'B');
  assert.strictEqual(G.provinceAt(t, [39.8, 35.2]), 'C');
  assert.strictEqual(G.provinceAt(t, [41, 40]), null);
});

test('geo: delta-encoded arcs decode to the original rounded points', () => {
  const t = topo();
  for (const arc of t.arcs) {
    const pts = G.decodeArc(arc);
    assert.ok(pts.length >= 2);
    for (const p of pts) for (const v of p) assert.ok(Math.abs(v * 10 - Math.round(v * 10)) < 1e-6, 'not on the 0.1 grid: ' + v);
  }
  const p = G.project([39, 35]);
  const near = G.ringsOf(t, 'A')[0].some(q => Math.abs(q[0] - p[0]) < 0.06 && Math.abs(q[1] - p[1]) < 0.06);
  assert.ok(near, 'A\'s south-west corner survives encoding');
  assert.match(G.pathOf(t, 'A'), /^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+)+Z$/);
});

test('geo: nearestProvince puts a point just off the coast in the province it touches, and refuses one far out', () => {
  const t = topo();
  assert.strictEqual(G.nearestProvince(t, [39.2, 35.2], 3), 'A', 'inside is inside');
  assert.strictEqual(G.nearestProvince(t, [39.2, 34.99], 3), 'A', '~1 km west of A');
  assert.strictEqual(G.nearestProvince(t, [39.2, 34.5], 3), null, '~43 km out');
  assert.ok(G.KM_PER_UNIT > 1.5 && G.KM_PER_UNIT < 1.8, 'one viewBox unit is about 1.67 km: ' + G.KM_PER_UNIT);
});
