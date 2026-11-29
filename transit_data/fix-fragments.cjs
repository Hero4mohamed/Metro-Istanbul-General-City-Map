// Repair badly fragmented line geometry (drawn as many disconnected pieces, which reads as a
// "broken" line on the map). İZBAN's relation carries BOTH track directions as separate ways,
// which stitched into 42 chains totalling 154.7 km for a ~136 km railway — i.e. overlapping
// duplicates plus gaps. This re-stitches with a larger tolerance and then drops any chain that
// merely runs alongside one already kept, so the line draws as a few clean continuous paths.
// Run after process-city.cjs / process-city-extra.cjs. Idempotent.
//
// (2) ONE TRAIN PATH PER LINE (route planner B, task 7c2, 24 Nov 2026). The app's project() (04-preprocess.js) measures each
// station's `_s` along paths[0] ONLY, and the route planner rides |Δ_s|. Even after (1), İZBAN was three long pieces with
// two gaps where the relation has no way (just north of Hilal, and at Develi): paths[0] was Halkapınar → Aliağa (55.7 km),
// so all 19 stations from Hilal to Selçuk projected onto its first metre and ~80 km of the line rode in 0 minutes
// (Halkapınar → Torbalı: 0.2 min). joinChains() joins the station-bearing pieces into ONE paths[0], bridging each gap with
// the REAL OSM track that connects them (never a straight line): the electrified main-line ways from a separate Overpass
// fetch (izban-gaps.overpassql → izban-gaps-geom.json, raw output, not committed, like the other *-geom.json sources).
// It then puts the stations in track order. A gap with no connecting track is reported and left alone.
const fs = require('fs'); const path = require('path');
const DIR = __dirname;
const Rm = 6371000, toRad = d => d * Math.PI / 180;
function meters(a, b) {
  const dLat = toRad(b[0] - a[0]), dLng = toRad(b[1] - a[1]), la1 = toRad(a[0]), la2 = toRad(b[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * Rm * Math.asin(Math.sqrt(h));
}
const chainLen = c => { let s = 0; for (let i = 1; i < c.length; i++) s += meters(c[i - 1], c[i]); return s; };
function stitch(chains, tol) {
  let ch = chains.map(c => c.slice()), merged = 1;
  while (merged) {
    merged = 0;
    for (let i = 0; i < ch.length && !merged; i++) for (let j = i + 1; j < ch.length; j++) {
      const A = ch[i], B = ch[j], a0 = A[0], a1 = A[A.length - 1], b0 = B[0], b1 = B[B.length - 1];
      let nc = null;
      if (meters(a1, b0) < tol) nc = A.concat(B.slice(1));
      else if (meters(a1, b1) < tol) nc = A.concat(B.slice().reverse().slice(1));
      else if (meters(a0, b1) < tol) nc = B.concat(A.slice(1));
      else if (meters(a0, b0) < tol) nc = B.slice().reverse().concat(A.slice(1));
      if (nc) { ch[i] = nc; ch.splice(j, 1); merged = 1; break; }
    }
  }
  return ch;
}
// distance from a point to a polyline
function distTo(poly, p) {
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], b = poly[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    let t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
    const d = meters(p, [a[0] + dx * t, a[1] + dy * t]);
    if (d < best) best = d;
  }
  return best;
}
// a chain that is ~entirely within `tol` of chains already kept is the parallel/opposite track
function isDuplicate(cand, kept, tol) {
  if (!kept.length) return false;
  let near = 0, n = 0;
  const step = Math.max(1, Math.floor(cand.length / 40));
  for (let i = 0; i < cand.length; i += step) {
    n++;
    if (kept.some(k => distTo(k, cand[i]) < tol)) near++;
  }
  return n > 0 && near / n >= 0.85;
}

/* ---------------- (2) one train path: join the station-bearing pieces over the real connecting track ---------------- */
const NEAR = 150;        // a station within this of a path sits on it
const SNAP = 12;         // an OSM rail node within this of a path lies on that path
const MAX_GAP = 2000;    // a connector longer than this is not a gap in one line
const MAX_DROP = 400;    // at most this much of a piece may be cut off where a connector leaves it (a stub past a junction)
function projOn(poly, p) {
  let best = Infinity, s = 0, k = 0, acc = 0;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], b = poly[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    let t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
    const q = [a[0] + dx * t, a[1] + dy * t], d = meters(p, q);
    if (d < best) { best = d; s = acc + meters(a, q); k = i; }
    acc += meters(a, b);
  }
  return { d: best, s, k };
}
/* the OSM rail ways of an Overpass `out body geom` answer as a graph. İZBAN is electrified main line, so an unelectrified
   way costs 20× its length and a siding/yard/spur 3×: the search keeps to the track the trains really use. */
function railGraph(elements) {
  const pos = {}, adj = {};
  for (const w of elements.filter(e => e.type === 'way' && e.nodes && e.geometry)) {
    const t = w.tags || {}, pen = (t.electrified === 'no' ? 20 : 1) * (t.service ? 3 : 1);
    w.nodes.forEach((n, i) => { pos[n] = [w.geometry[i].lat, w.geometry[i].lon]; });
    for (let i = 1; i < w.nodes.length; i++) {
      const a = w.nodes[i - 1], b = w.nodes[i], d = meters(pos[a], pos[b]);
      (adj[a] = adj[a] || []).push([b, d * pen, w.id]); (adj[b] = adj[b] || []).push([a, d * pen, w.id]);
    }
  }
  return { pos, adj };
}
/* the cheapest run of OSM track from any point of path A to any point of path B, or null */
function connector(g, A, B) {
  const src = Object.keys(g.pos).filter(n => projOn(A, g.pos[n]).d < SNAP);
  const dst = new Set(Object.keys(g.pos).filter(n => projOn(B, g.pos[n]).d < SNAP));
  if (!src.length || !dst.size) return null;
  const dist = {}, prev = {}, done = new Set(); src.forEach(n => { dist[n] = 0; });
  let goal = null;
  for (;;) {
    let u = null; for (const n in dist) if (!done.has(n) && (u === null || dist[n] < dist[u])) u = n;
    if (u === null) break;
    if (dst.has(u)) { goal = u; break; }
    done.add(u);
    for (const [v, w, wid] of g.adj[u] || []) if (dist[u] + w < (dist[v] === undefined ? Infinity : dist[v])) { dist[v] = dist[u] + w; prev[v] = [u, wid]; }
  }
  if (goal === null) return null;
  const nodes = [goal], ways = []; let c = goal;
  while (prev[c]) { if (!ways.includes(prev[c][1])) ways.unshift(prev[c][1]); c = prev[c][0]; nodes.unshift(c); }
  const pts = nodes.map(n => g.pos[n]);
  return { pts, len: chainLen(pts), ways };
}
/* cut `poly` where the connector touches it (point p) and orient it so that point is its END (atEnd) or its START.
   Returns the kept piece, or null if the cut would drop more than MAX_DROP or a station. */
function cutAt(poly, p, atEnd, stations) {
  const r = projOn(poly, p), total = chainLen(poly);
  const tailEnd = total - r.s, tailStart = r.s;            // what is dropped in each case
  const keepToP = poly.slice(0, r.k + 1).concat([p]), keepFromP = [p].concat(poly.slice(r.k + 1));
  // keep the side that is long; drop the short stub past the junction
  const dropFront = tailStart < tailEnd;
  if ((dropFront ? tailStart : tailEnd) > MAX_DROP) return null;
  const dropped = dropFront ? poly.slice(0, r.k + 1).concat([p]) : keepFromP;
  if (stations.some(st => { const d = projOn(dropped, [st.lat, st.lng]).d; return d < NEAR && d + 1 < projOn(dropFront ? keepFromP : keepToP, [st.lat, st.lng]).d; })) return null;
  let kept = dropFront ? keepFromP : keepToP;              // p is at kept's start (dropFront) or end
  if (atEnd === dropFront) kept = kept.slice().reverse();
  return kept;
}
/* Join a line's station-bearing paths into ONE paths[0] over the OSM track between them; stations then in track order.
   `elements`: the Overpass answer holding the connecting rail ways. Returns { action, paths, stations } (action null = clean). */
function joinChains(l, elements) {
  const near = (poly, st) => projOn(poly, [st.lat, st.lng]).d < NEAR;
  if (!l.paths || l.paths.length < 2 || l.stations.every(st => near(l.paths[0], st))) return { action: null };
  if (!elements) return { action: 'REVIEW: stations lie off paths[0], but there is no OSM connector source; not changed' };
  const g = railGraph(elements);
  /* fix-backtracks.cjs repairs only paths[0], the train path. A piece that is about to become part of it gets the same
     repair first: İZBAN's Develi–Hilal piece ran 874 m out and back on the two tracks south of Cumaovası. */
  const { repair } = require('./fix-backtracks.cjs');
  l = { ...l, paths: l.paths.map(p => { const r = repair(p, l.stations); return r.action && !/^REVIEW/.test(r.action) ? r.path : p; }) };
  const home = st => l.paths.map((p, i) => [i, projOn(p, [st.lat, st.lng]).d]).sort((a, b) => a[1] - b[1])[0];
  const carries = new Set(l.stations.map(home).filter(h => h[1] < NEAR).map(h => h[0]));
  let chain = l.paths[0].map(q => q.slice()); const rest = [...carries].filter(i => i !== 0), used = new Set([0]), log = [];
  for (;;) {
    // a piece is still needed while one of its stations is off the chain (a stub around one station, like İZBAN's
    // 470 m loop at Develi, stops being needed once the track through that station is in the chain)
    for (let k = rest.length - 1; k >= 0; k--)
      if (!l.stations.some(st => home(st)[0] === rest[k] && !near(chain, st))) rest.splice(k, 1);
    if (!rest.length) break;
    // the longest piece that real track joins to the chain first, so a stub never gets in ahead of the line
    let best = null;
    for (const i of rest.slice().sort((x, y) => chainLen(l.paths[y]) - chainLen(l.paths[x]))) {
      const c = connector(g, chain, l.paths[i]);
      if (c && c.len <= MAX_GAP) { best = { i, c }; break; }
    }
    if (!best) return { action: 'REVIEW: no OSM track joins path(s) ' + rest.join(', ') + ' to the main path; not changed' };
    const { i, c } = best, P = l.paths[i], a = c.pts[0], b = c.pts[c.pts.length - 1];
    // the connector leaves the chain at a and joins P at b: chain …a → connector → b… P
    const head = cutAt(chain, a, true, l.stations), tail = cutAt(P, b, false, l.stations);
    if (!head || !tail) return { action: 'REVIEW: joining path ' + i + ' would cut off a station or a long piece; not changed' };
    chain = head.concat(c.pts.slice(1, -1), tail);
    log.push('path ' + i + ' over ' + Math.round(c.len) + ' m of OSM way ' + c.ways.join('/'));
    rest.splice(rest.indexOf(i), 1); used.add(i);
  }
  if (!l.stations.every(st => near(chain, st))) return { action: 'REVIEW: a station is still off the joined path; not changed' };
  chain = simplify(chain, 0.00004).map(q => [+q[0].toFixed(5), +q[1].toFixed(5)]);
  let stations = l.stations.map(st => ({ st, s: projOn(chain, [st.lat, st.lng]).s })).sort((x, y) => x.s - y.s).map(x => x.st);
  // read it the way the line's official name does ("İZBAN · Aliağa – Selçuk")
  const o = l.official || '', i0 = o.indexOf(stations[0].name), i1 = o.indexOf(stations[stations.length - 1].name);
  if (i0 >= 0 && i1 >= 0 && i1 < i0) { chain = chain.reverse(); stations = stations.reverse(); }
  const others = l.paths.filter((p, i) => !used.has(i) && !isDuplicate(p, [chain], 45));
  return { action: 'joined ' + log.join('; ') + ' → one path of ' + (chainLen(chain) / 1000).toFixed(1) + ' km', paths: [chain].concat(others), stations };
}
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const sq = eps * eps, keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const st = [[0, pts.length - 1]];
  const sd = (p, a, b) => { const x = a[0], y = a[1]; let dx = b[0] - x, dy = b[1] - y;
    if (dx || dy) { const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) { dx = p[0] - b[0]; dy = p[1] - b[1]; } else if (t > 0) { dx = p[0] - (x + dx * t); dy = p[1] - (y + dy * t); }
      else { dx = p[0] - x; dy = p[1] - y; } }
    else { dx = p[0] - x; dy = p[1] - y; }
    return dx * dx + dy * dy; };
  while (st.length) {
    const [s, e] = st.pop(); let md = 0, idx = -1;
    for (let i = s + 1; i < e; i++) { const dd = sd(pts[i], pts[s], pts[e]); if (dd > md) { md = dd; idx = i; } }
    if (md > sq && idx !== -1) { keep[idx] = true; st.push([s, idx], [idx, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}
module.exports = { joinChains };
if (require.main !== module) return;

/* the Overpass answer with the track that joins each line's pieces (izban-gaps.overpassql, fetched to a FILE) */
const CONNECTORS = { 'izmir-lines.json': { 'İZBAN': 'izban-gaps-geom.json' } };

const TARGETS = [['izmir-lines.json', 3]];      // [file, only repair lines with more paths than this]
for (const [file, minPaths] of TARGETS) {
  const p = path.join(DIR, file);
  const arr = JSON.parse(fs.readFileSync(p, 'utf8'));
  let changed = 0;
  for (const l of arr) {
    if (!l.paths || l.paths.length <= minPaths) continue;
    const before = l.paths.length, beforeKm = l.paths.reduce((s, c) => s + chainLen(c), 0) / 1000;
    let ch = stitch(l.paths, 250).sort((a, b) => chainLen(b) - chainLen(a));
    const kept = [];
    for (const c of ch) {
      if (chainLen(c) < 200) continue;             // stray stub
      if (isDuplicate(c, kept, 45)) continue;      // the other track of the same alignment
      kept.push(c);
    }
    if (kept.length && kept.length < before) {
      l.paths = kept;
      changed++;
      console.log('  ' + l.ref.padEnd(14) + before + ' paths / ' + beforeKm.toFixed(1) + ' km  →  ' +
                  kept.length + ' paths / ' + (kept.reduce((s, c) => s + chainLen(c), 0) / 1000).toFixed(1) + ' km');
    }
  }
  for (const l of arr) {
    if (l.scope === 'planned' || l.scope === 'intercity' || l.kind === 'ferry') continue;
    const src = (CONNECTORS[file] || {})[l.ref], srcFile = src && path.join(DIR, src);
    const elements = srcFile && fs.existsSync(srcFile) ? JSON.parse(fs.readFileSync(srcFile, 'utf8')).elements : null;
    const r = joinChains(l, elements);
    if (!r.action) continue;
    console.log('  ' + l.ref.padEnd(14) + r.action);
    if (r.paths) { l.paths = r.paths; l.stations = r.stations; changed++; }
  }
  if (changed) { fs.writeFileSync(p, JSON.stringify(arr)); console.log(file + ': repaired ' + changed + ' line(s)'); }
  else console.log(file + ': nothing to repair');
}
