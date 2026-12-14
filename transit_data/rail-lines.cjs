'use strict';
/* V6.0.2c: the line options process-city.cjs uses for Adana M1, Sakarya ADARAY and Eskişehir EsTram.
 *  - nearStops: a line's stops by position: the OSM stop points within maxM of its track (EsTram, whose OSM relations carry
 *    few or no stop members although OSM maps every stop as a point), one per name, in ride order.
 *  - routeLine: the same over any ways, e.g. every railway line in a corridor, for the track between two stops (ADARAY).
 *  - checkEnds: a line's first and last stop must be the two ends the operator names, or the build stops.
 *  - portalName / trTitle: an operator's upper-case station name as the app writes names ("HASTANE İSTASYONU" -> "Hastane").
 * Pure functions, no I/O. */

const Rm = 6371000, toRad = d => d * Math.PI / 180;
function meters(a, b) {
  const dLat = toRad(b[0] - a[0]), dLng = toRad(b[1] - a[1]), la1 = toRad(a[0]), la2 = toRad(b[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * Rm * Math.asin(Math.sqrt(h));
}

/* where point p falls on the polyline: { d: metres from it, s: metres along it, i: segment, t: 0..1 within it, at: [lat,lng] } */
function project(path, p) {
  let best = null, cum = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const kx = Math.cos(toRad(a[0]));                       // local flat frame: degrees of longitude shrink with latitude
    const ax = a[1] * kx, ay = a[0], bx = b[1] * kx, by = b[0], px = p[1] * kx, py = p[0];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const at = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const d = meters(p, at), seg = meters(a, b);
    if (!best || d < best.d) best = { d, s: cum + seg * t, i, t, at };
    cum += seg;
  }
  return best;
}

/* the stops of `pool` ({name, lat, lng}) within maxM of the track, the nearest point of each name, ordered along the track */
function nearStops(path, pool, maxM) {
  const byName = new Map();
  for (const s of pool) {
    if (!s || !s.name) continue;
    const pr = project(path, [s.lat, s.lng]);
    if (!pr || pr.d > maxM) continue;
    const k = s.name.toLocaleLowerCase('tr'), had = byName.get(k);
    if (!had || pr.d < had.pr.d) byName.set(k, { s, pr });
  }
  return [...byName.values()].sort((x, y) => x.pr.s - y.pr.s || x.s.name.localeCompare(y.s.name, 'tr'))
    .map(x => ({ name: x.s.name, lat: x.s.lat, lng: x.s.lng }));
}

/* routeLine -> { stations, track }: a line's stops in ride order, and the track it rides (a ring: out and back round), when its OSM relation holds its track as an unordered bundle of ways, both directions (EsTram).
   The ways become one graph (ways meet where they share an OSM node, i.e. the same coordinates, or where one ends within 20 m
   of another). The route is the shortest way
   through it from the stops named ends[0] to those named ends[1]; its stops are the pool's stops within maxM of it, in order.
   A ring line (ring: true) then comes back to ends[0] avoiding the way out where it can (the other side of its loop), and the
   stops it meets there follow. Every pool stop within maxM of any of the line's ways must be on the route, or this throws:
   a stop the route misses (a spur, a gap in the relation) is a question for a person, not a guess; opt.allowOff names the ones a
   person has looked at and left off (e.g. a stop on the turning track past a terminus). */
function routeLine(ways, pool, ends, opt) {
  const maxM = opt.maxM, ring = !!opt.ring;
  const key = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  const idx = new Map(), pts = [], adj = [];
  const vid = p => { const k = key(p); if (!idx.has(k)) { idx.set(k, pts.length); pts.push(p); adj.push([]); } return idx.get(k); };
  let eid = 0;
  for (const w of ways) for (let i = 1; i < w.length; i++) {
    const a = vid(w[i - 1]), b = vid(w[i]), len = meters(w[i - 1], w[i]);
    adj[a].push({ to: b, w: len, e: eid }); adj[b].push({ to: a, w: len, e: eid }); eid++;
  }
  /* a way's end within SNAP_M of another way's point joins it: OSM relations leave small gaps where two ways touch without
     sharing a node (EsTram 10: 3 to 16 m) */
  const SNAP_M = 20, wayOf = new Map();
  ways.forEach((w, wi) => w.forEach(p => { const k = key(p); if (!wayOf.has(k)) wayOf.set(k, new Set()); wayOf.get(k).add(wi); }));
  ways.forEach((w, wi) => { if (w.length < 2) return; for (const end of [w[0], w[w.length - 1]]) {
    const a = idx.get(key(end)); let best = -1, bd = SNAP_M;
    pts.forEach((p, i) => { if (i === a || wayOf.get(key(p)).has(wi)) return; const d = meters(end, p); if (d <= bd) { bd = d; best = i; } });
    if (best >= 0 && !adj[a].some(x => x.to === best)) { adj[a].push({ to: best, w: bd, e: eid }); adj[best].push({ to: a, w: bd, e: eid }); eid++; }
  } });
  const lc = s => String(s).toLocaleLowerCase('tr');
  const near = name => {
    const at = pool.filter(s => lc(s.name) === lc(name));
    const vs = []; pts.forEach((p, i) => { if (at.some(s => meters(p, [s.lat, s.lng]) <= maxM)) vs.push(i); });
    if (!vs.length) throw new Error(name + ': no stop of that name near the line’s track');
    return vs;
  };
  const shortest = (from, to, avoid) => {
    const dist = new Array(pts.length).fill(Infinity), prev = new Array(pts.length).fill(-1), prevE = new Array(pts.length).fill(-1), done = new Uint8Array(pts.length);
    for (const s of from) dist[s] = 0;
    const goal = new Set(to);
    for (;;) {
      let u = -1, best = Infinity;
      for (let i = 0; i < pts.length; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0) return null;
      if (goal.has(u)) { const path = [u], es = []; while (prev[path[0]] >= 0) { es.push(prevE[path[0]]); path.unshift(prev[path[0]]); } return { path: path.map(i => pts[i]), edges: new Set(es) }; }
      done[u] = 1;
      for (const { to: v, w, e } of adj[u]) {
        const d = dist[u] + (avoid && avoid.has(e) ? w * 1000 : w);
        if (d < dist[v]) { dist[v] = d; prev[v] = u; prevE[v] = e; }
      }
    }
  };
  const A = near(ends[0]), B = near(ends[1]);
  const out = shortest(A, B, null);
  if (!out) throw new Error(ends[0] + ' and ' + ends[1] + ' are not joined by the line’s track');
  let stations = out.path.length > 1 ? nearStops(out.path, pool, maxM) : [], track = out.path;
  if (ring) {
    const back = shortest(B, A, out.edges);
    const seen = new Set(stations.map(s => lc(s.name)));
    const extra = back && back.path.length > 1 ? nearStops(back.path, pool.filter(s => !seen.has(lc(s.name))), maxM) : [];
    if (extra.length) {
      /* the way back is drawn only as far as the ring's last stop: drawn on along the trunk, the trunk's stops would also sit on
         the way back, and the app (which places a stop at its nearest point on the track) could measure a ride the long way round */
      const last = extra[extra.length - 1], pr = project(back.path, [last.lat, last.lng]);
      stations = stations.concat(extra);
      track = out.path.concat(back.path.slice(1, pr.i + 1), [pr.at]);
    }
  }
  const on = new Set(stations.map(s => lc(s.name)));
  const ok = new Set((opt.allowOff || []).map(lc));
  const missed = [...new Set(pool.filter(s => !on.has(lc(s.name)) && !ok.has(lc(s.name)) && ways.some(w => w.length > 1 && project(w, [s.lat, s.lng]).d <= maxM)).map(s => s.name))];
  if (missed.length) throw new Error('stops beside the line’s track that its route ' + ends[0] + ' – ' + ends[1] + ' does not pass: ' + missed.join(', '));
  return { stations, track };
}
/* the stops alone */
function routeStops(ways, pool, ends, opt) { return routeLine(ways, pool, ends, opt).stations; }

/* the line's first and last stop must be the operator's two ends, in either order (a ring: starts at the first, passes the second) */
function checkEnds(ref, stations, ends, ring) {
  const first = stations.length ? stations[0].name : '?', last = stations.length ? stations[stations.length - 1].name : '?';
  const k = s => String(s).toLocaleLowerCase('tr');
  if (ring) {   // a ring starts at its first end and passes the far one on its way round
    if (k(first) !== k(ends[0]) || !stations.some(s => k(s.name) === k(ends[1]))) throw new Error(ref + ': a ring from ' + first + ' that does not pass ' + ends[1] + ' (the operator says ' + ends[0] + ' … ' + ends[1] + ')');
    return;
  }
  const ok = (k(first) === k(ends[0]) && k(last) === k(ends[1])) || (k(first) === k(ends[1]) && k(last) === k(ends[0]));
  if (!ok) throw new Error(ref + ': ends ' + first + ' … ' + last + ', the operator says ' + ends[0] + ' … ' + ends[1]);
}

/* "ANADOLU LİSESİ" -> "Anadolu Lisesi" with Turkish İ/ı */
function trTitle(s) {
  return String(s).trim().split(/\s+/).map(w => w.charAt(0).toLocaleUpperCase('tr') + w.slice(1).toLocaleLowerCase('tr')).join(' ');
}
/* an operator's station label: no line prefix ("A1 - "), no "İSTASYONU" / "GAR" / "GARI" word, title case */
function portalName(s) {
  let n = String(s).trim().replace(/^[A-ZÇĞİÖŞÜ]{0,2}\d+\s*[-–]\s*/, '');
  n = n.replace(/\s+(İSTASYONU|ISTASYONU|GARI|GAR)$/i, '');
  return trTitle(n);
}

module.exports = { meters, project, nearStops, routeLine, routeStops, checkEnds, trTitle, portalName };
