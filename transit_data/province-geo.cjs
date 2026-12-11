'use strict';
/* V6.0 Wave 1a: province borders as a small shared-edge topology, for the Türkiye picker.
 *
 * WHY A TOPOLOGY
 * Simplifying each province's outline on its own moves a shared border differently on each side, and the map shows slivers
 * and gaps between neighbours. Here every border two provinces share is ONE arc, simplified once and used by both (one of
 * them walks it reversed), so neighbours always meet exactly. Region outlines come for free: the arcs on a region's edge.
 *
 * THE FORMAT (province-map.json; 24c-province-search.js decodes it in the browser, so keep the two in step)
 *   viewBox    "0 0 1000 <h>": project() maps lat/lng into it (equirectangular, x scaled by cos 39°, Türkiye's box)
 *   arcs       [[x0,y0],[dx,dy],…] per arc: integers in tenths of a viewBox unit, the first point absolute, then deltas
 *   provinces  {slug: [[signed arc index…] per ring]}: ~i (= -i-1) means arc i walked backwards; rings are closed
 *   regions    {region: [arc index…]}: the arcs on that region's outline
 * No dependencies.
 */

const TR_BOX = { s: 35.8, n: 42.2, w: 25.6, e: 44.9 };
const K = Math.cos(39 * Math.PI / 180);
const SCALE = 1000 / ((TR_BOX.e - TR_BOX.w) * K);
const VIEW_H = Math.ceil((TR_BOX.n - TR_BOX.s) * SCALE);

/** [lat, lng] -> [x, y] in the picker's viewBox */
function project(ll) { return [(ll[1] - TR_BOX.w) * K * SCALE, (TR_BOX.n - ll[0]) * SCALE]; }

const pk = p => p[0] + ',' + p[1];

/* Douglas–Peucker on integer points; keeps both ends. Distance to a zero-length segment is distance to its point,
   so a closed arc (first = last) works too. */
function simplify(pts, tol) {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    let best = -1, far = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      let d;
      if (len2 === 0) d = Math.hypot(px - ax, py - ay);
      else { const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)); d = Math.hypot(px - ax - t * dx, py - ay - t * dy); }
      if (d > far) { far = d; best = i; }
    }
    if (best > 0 && far > tol) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  /* a closed arc must stay a polygon: at least start, two corners, end */
  if (pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] && out.length < 4 && pts.length >= 4) {
    const n = pts.length - 1;
    return [pts[0], pts[Math.floor(n / 3)], pts[Math.floor(2 * n / 3)], pts[n]];
  }
  return out;
}

/**
 * provinces: [{ slug, region, rings: [[lat,lng]…]… }]  ->  { viewBox, arcs, provinces, regions }
 * opts.tolerance: simplification tolerance in viewBox units
 */
function buildTopology(provinces, opts = {}) {
  const tol = (opts.tolerance || 0) * 10;
  /* 1. project, quantise to tenths, drop repeated points and the closing duplicate */
  const rings = [];                                   // { owner: slug, pts: [[x,y]…] }
  for (const p of provinces) for (const ring of p.rings) {
    const pts = [];
    for (const ll of ring) {
      const [x, y] = project(ll), q = [Math.round(x * 10), Math.round(y * 10)];
      const last = pts[pts.length - 1];
      if (!last || last[0] !== q[0] || last[1] !== q[1]) pts.push(q);
    }
    if (pts.length > 1 && pk(pts[0]) === pk(pts[pts.length - 1])) pts.pop();
    if (pts.length >= 3) rings.push({ owner: p.slug, pts });
  }
  /* 2. which rings use each edge */
  const edgeOwners = new Map();
  const ek = (a, b) => { const x = pk(a), y = pk(b); return x < y ? x + '|' + y : y + '|' + x; };
  rings.forEach((r, ri) => {
    const n = r.pts.length;
    for (let i = 0; i < n; i++) {
      const k = ek(r.pts[i], r.pts[(i + 1) % n]);
      if (!edgeOwners.has(k)) edgeOwners.set(k, new Set());
      edgeOwners.get(k).add(ri);
    }
  });
  const sig = (r, i) => [...edgeOwners.get(ek(r.pts[i], r.pts[(i + 1) % r.pts.length]))].sort((a, b) => a - b).join(',');
  /* 3. cut each ring where the set of rings sharing its edges changes; dedupe arcs (forward or reversed) */
  const arcs = [], arcIndex = new Map(), arcRings = [];
  const keyOf = pts => pts.map(pk).join(';');
  function addArc(pts, closed) {
    let fwd = keyOf(pts), rev = keyOf(pts.slice().reverse());
    if (closed) {                                       // a whole ring: canonical start = its smallest point, either direction
      const body = pts.slice(0, -1);
      const minAt = arr => arr.reduce((m, p, i) => (pk(p) < pk(arr[m]) ? i : m), 0);
      const rot = arr => { const m = minAt(arr); const r = arr.slice(m).concat(arr.slice(0, m)); return r.concat([r[0]]); };
      const f = rot(body), b = rot(body.slice().reverse());
      fwd = keyOf(f); rev = keyOf(b);
      if (arcIndex.has(fwd)) return arcIndex.get(fwd);
      if (arcIndex.has(rev)) return ~arcIndex.get(rev);
      arcs.push(f); arcIndex.set(fwd, arcs.length - 1); return arcs.length - 1;
    }
    if (arcIndex.has(fwd)) return arcIndex.get(fwd);
    if (arcIndex.has(rev)) return ~arcIndex.get(rev);
    arcs.push(pts); arcIndex.set(fwd, arcs.length - 1); return arcs.length - 1;
  }
  const provRings = {};
  rings.forEach(r => {
    const n = r.pts.length, cuts = [];
    for (let i = 0; i < n; i++) if (sig(r, (i - 1 + n) % n) !== sig(r, i)) cuts.push(i);
    const ringArcs = [];
    if (!cuts.length) ringArcs.push(addArc(r.pts.concat([r.pts[0]]), true));
    else for (let c = 0; c < cuts.length; c++) {
      const a = cuts[c], b = cuts[(c + 1) % cuts.length], seg = [];
      for (let i = a; ; i = (i + 1) % n) { seg.push(r.pts[i]); if (i === b && seg.length > 1) break; }
      ringArcs.push(addArc(seg, false));
    }
    (provRings[r.owner] = provRings[r.owner] || []).push(ringArcs);
  });
  /* 4. who owns each arc, and the region outlines */
  const owners = arcs.map(() => new Set());
  for (const slug of Object.keys(provRings)) for (const ring of provRings[slug]) for (const s of ring) owners[s < 0 ? ~s : s].add(slug);
  const regionOf = Object.fromEntries(provinces.map(p => [p.slug, p.region]));
  const regions = {};
  for (const p of provinces) regions[p.region] = regions[p.region] || [];
  owners.forEach((set, i) => {
    const rs = new Set([...set].map(s => regionOf[s]));
    for (const r of rs) if (set.size === 1 || rs.size > 1) regions[r].push(i);
  });
  /* 5. simplify each arc once, then delta-encode */
  const enc = arcs.map(pts => {
    const s = simplify(pts, tol);
    return s.map((p, i) => (i ? [p[0] - s[i - 1][0], p[1] - s[i - 1][1]] : [p[0], p[1]]));
  });
  return { viewBox: '0 0 1000 ' + VIEW_H, arcs: enc, provinces: provRings, regions };
}

/** an encoded arc -> its points in viewBox units */
function decodeArc(arc) {
  let x = 0, y = 0;
  return arc.map(d => { x += d[0]; y += d[1]; return [x / 10, y / 10]; });
}

/** the rings of one province, as open point lists */
function ringsOf(topo, slug) {
  return (topo.provinces[slug] || []).map(ring => {
    const out = [];
    for (const s of ring) {
      let pts = decodeArc(topo.arcs[s < 0 ? ~s : s]);
      if (s < 0) pts = pts.slice().reverse();
      for (const p of (out.length ? pts.slice(1) : pts)) out.push(p);
    }
    if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
    return out;
  });
}

const fmt = v => String(+v.toFixed(1));
/** an SVG path: a province (closed rings) or a list of arc indices (open strokes, e.g. a region outline) */
function pathOf(topo, what) {
  if (typeof what === 'string') return ringsOf(topo, what).map(r => r.map((p, i) => (i ? 'L' : 'M') + fmt(p[0]) + ' ' + fmt(p[1])).join('') + 'Z').join('');
  return what.map(i => decodeArc(topo.arcs[i]).map((p, j) => (j ? 'L' : 'M') + fmt(p[0]) + ' ' + fmt(p[1])).join('')).join('');
}

/** even-odd point-in-rings test, [x,y] in viewBox units */
function inRings(rings, pt) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** the province a [lat,lng] lies in, or null */
function provinceAt(topo, ll) {
  const pt = project(ll);
  if (!topo._rings) Object.defineProperty(topo, '_rings', { value: {}, enumerable: false });
  for (const slug of Object.keys(topo.provinces)) {
    const rings = topo._rings[slug] || (topo._rings[slug] = ringsOf(topo, slug));
    if (inRings(rings, pt)) return slug;
  }
  return null;
}

/* kilometres per viewBox unit, north–south (1° of latitude ≈ 111.2 km) */
const KM_PER_UNIT = 111.2 / SCALE;

/** shortest distance from [x,y] to the rings' edges, in viewBox units */
function distanceToRings(rings, pt) {
  let best = Infinity;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, ay] = r[j], [bx, by] = r[i], dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((pt[0] - ax) * dx + (pt[1] - ay) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(pt[0] - ax - t * dx, pt[1] - ay - t * dy));
  }
  return best;
}

/** the province a point is in; else, for a point in no province (a pier or a centre just off the simplified coast),
    the nearest one within maxKm; else null */
function nearestProvince(topo, ll, maxKm) {
  const inside = provinceAt(topo, ll);
  if (inside) return inside;
  const pt = project(ll);
  let best = null, bestD = maxKm / KM_PER_UNIT;
  for (const slug of Object.keys(topo.provinces)) {
    const d = distanceToRings(topo._rings[slug] || (topo._rings[slug] = ringsOf(topo, slug)), pt);
    if (d <= bestD) { bestD = d; best = slug; }
  }
  return best;
}

module.exports = { TR_BOX, KM_PER_UNIT, project, buildTopology, decodeArc, ringsOf, pathOf, inRings, provinceAt, nearestProvince, distanceToRings, simplify };
