/* Fills in the two drawn parts of walks.json from its stops: the walking line between every pair of stops (every pair, because a
 * skipped stop joins the line past it), and the small corner map. Run it once after changing a stop's place, look at the result on the
 * map, and commit the file; the app never asks for a route itself.
 *
 *   node transit_data/walk-lines.cjs          only the lines that are missing
 *   node transit_data/walk-lines.cjs --all    every line again
 *
 * Lines: routing.openstreetmap.de (OSRM, on foot, OpenStreetMap data), one request at a time: it refuses several at once.
 * Corner map: water-mask.json (the sea as the base map draws it). */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadMask } = require('./ferry-water.cjs');

const FILE = path.join(__dirname, 'walks.json');
const K = Math.cos(41.01 * Math.PI / 180) * 111195;
const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * K);
const off = (p, a, b) => {
  const dx = (b[1] - a[1]) * K, dy = (b[0] - a[0]) * 111195, q = dx * dx + dy * dy;
  const t = q ? Math.max(0, Math.min(1, ((p[1] - a[1]) * K * dx + (p[0] - a[0]) * 111195 * dy) / q)) : 0;
  return metres(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
};
/* drop the points that lie within `e` metres of the line without them */
function simplify(L, e) {
  let far = 0, at = 0;
  for (let i = 1; i < L.length - 1; i++) { const d = off(L[i], L[0], L[L.length - 1]); if (d > far) { far = d; at = i; } }
  return far > e ? simplify(L.slice(0, at + 1), e).slice(0, -1).concat(simplify(L.slice(at), e)) : [L[0], L[L.length - 1]];
}
const pairs = w => [...new Set(Object.values(w.routes).flatMap(r => r.stops.flatMap((a, i) => r.stops.slice(i + 1).map(b => a + '-' + b))))];
/* `via` in a walk: a point a line must pass, where the shortest way is one we would not send a visitor along */
function route(a, b, via) {
  const u = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/' + [a, via, b].filter(Boolean).map(p => p[1] + ',' + p[0]).join(';') + '?overview=full&geometries=geojson';
  for (let n = 0; n < 4; n++) {
    try {
      const j = JSON.parse(execFileSync('curl', ['-s', '-m', '30', ...(process.platform === 'win32' ? ['--ssl-no-revoke'] : []), '-A', 'TurkMaps-data-check/1.0', u], { encoding: 'utf8', maxBuffer: 1 << 24 }));
      if (j.code === 'Ok') return { m: Math.round(j.routes[0].distance), p: simplify(j.routes[0].geometry.coordinates.map(c => [+c[1].toFixed(5), +c[0].toFixed(5)]), 1.2) };
    } catch (e) { /* busy: wait and ask again */ }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4000);
  }
  throw new Error('no walking path for ' + a + ' to ' + b);
}
/* land as horizontal runs, one per row: the city around the Old City, `cols` cells wide */
function cornerMap(box, cols) {
  const g = loadMask().istanbul, [s, w, n, e] = box, x0 = g.fx(w), x1 = g.fx(e), y0 = g.fy(n), y1 = g.fy(s), step = (x1 - x0) / cols, rows = Math.round((y1 - y0) / step);
  let d = '';
  for (let r = 0; r < rows; r++) {
    let from = -1;
    for (let c = 0; c <= cols; c++) {
      const land = c < cols && !g.water[Math.floor(y0 + (r + .5) * step) * g.W + Math.floor(x0 + (c + .5) * step)];
      if (land && from < 0) from = c;
      if (!land && from >= 0) { d += 'M' + from + ' ' + r + 'h' + (c - from); from = -1; }
    }
  }
  const at = p => [+((g.fx(p[1]) - x0) / step).toFixed(1), +((g.fy(p[0]) - y0) / step).toFixed(1)];
  return { w: cols, h: rows, d, at };
}

if (require.main === module) {
  const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const stop = (w, k) => typeof w.stops[k] === 'string' ? data.walks.find(x => x.id === w.stops[k]).stops[k] : w.stops[k];      // a stop shared with another walk
  for (const w of data.walks) {
    const want = pairs(w), have = process.argv.includes('--all') ? {} : (w.legs || {}), legs = {};
    for (const p of want) {
      if (!have[p]) { const [a, b] = p.split('-'); have[p] = route(stop(w, a).at, stop(w, b).at, (w.via || {})[p]); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000); }
      legs[p] = have[p];
    }
    w.legs = legs;
    const m = cornerMap(w.corner, 100), pts = Object.keys(w.stops).map(k => m.at(stop(w, k).at)), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    w.mini = { w: m.w, h: m.h, d: m.d, at: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(v => +v.toFixed(1)) };
    for (const [k, r] of Object.entries(w.routes)) console.log(w.id, k, r.stops.slice(1).reduce((s, x, i) => s + legs[r.stops[i] + '-' + x].m, 0) + ' m');
  }
  /* one leg per line, so a changed line shows as one changed line */
  let out = JSON.stringify(data, null, 1);
  out = out.replace(/\{\s*"m": (\d+),\s*"p": (\[[\s\S]*?\]\s*\])\s*\}/g, (_, m, p) => '{ "m": ' + m + ', "p": ' + p.replace(/\s+/g, '') + ' }').replace(/\[\s*(-?[\d.]+(?:,\s*-?[\d.]+)*)\s*\]/g, (_, a) => '[' + a.replace(/\s+/g, ' ') + ']');
  fs.writeFileSync(FILE, out + '\n');
}
module.exports = { metres, pairs, cornerMap };
