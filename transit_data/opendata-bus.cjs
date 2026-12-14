'use strict';
/* V6.0.2b: turn two municipal open-data portals' bus files into the shapes the app already consumes
 * ({dir, graph, geom}, as process-izmir-bus.cjs writes for İzmir).
 *
 *   Trabzon (Trabzon Büyükşehir, 31 Mar 2026): otobus_hat.geojson — one feature per line and direction, named
 *     "<ref> <name> G|D" — and otobus_durak.geojson — every stop, named "<code> <name>". Nothing says which stops a line uses,
 *     so a direction gets the stops within 20 m of its route on the right-hand side (Türkiye drives on the right), ordered
 *     along the route. The owner chose this on 14 Dec 2026, knowing a stop of the other direction can slip in on a narrow street.
 *
 *   Balıkesir (Balıkesir Büyükşehir, 8 Jan 2025): bttas_guzergahlari.kml — route shapes in folders, names written many ways —
 *     and btt-duraklar.xlsx — 772 stops, each with the lines that use it. A route is used only when the stop file names it
 *     (the operator's own link between stop and line); a stop goes to the direction it lies on. Bandırma is left to OSM.
 *
 * Pure functions, no I/O: process-opendata-bus.cjs reads the files and writes transit_data/opendata/<slug>.json. */
const zlib = require('node:zlib');

/* ---- geometry: equirectangular metres, fine at city scale (as process-izmir-bus.cjs) ---- */
const R = 6371000, D2R = Math.PI / 180;
const mx = (lng, lat0) => lng * D2R * R * Math.cos(lat0 * D2R);
const my = lat => lat * D2R * R;
const r5 = x => Math.round(x * 1e5) / 1e5;

function simplify(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const lat0 = pts[0][0], P = pts.map(p => [mx(p[1], lat0), my(p[0])]);
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = -1, best = tol;
    const [ax, ay] = P[a], [bx, by] = P[b], dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      let t = len2 ? ((P[i][0] - ax) * dx + (P[i][1] - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(P[i][0] - (ax + t * dx), P[i][1] - (ay + t * dy));
      if (d > best) { best = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/* a polyline prepared once: its points in metres and the distance along it at each point */
function prep(shape) {
  const lat0 = shape[0][0], P = shape.map(p => [mx(p[1], lat0), my(p[0])]), acc = [0];
  for (let i = 1; i < P.length; i++) acc.push(acc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
  for (const [la, lo] of shape) { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); }
  return { lat0, P, acc, box: { s, n, w, e } };
}
/* how far a point is from the polyline, how far along it, and on which side of the direction of travel */
function project(pt, pp) {
  const px = mx(pt[1], pp.lat0), py = my(pt[0]);
  let best = Infinity, along = 0, side = 0;
  for (let i = 0; i + 1 < pp.P.length; i++) {
    const [ax, ay] = pp.P[i], [bx, by] = pp.P[i + 1], dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < best) { best = d; along = pp.acc[i] + t * Math.sqrt(len2); side = dx * (py - ay) - dy * (px - ax) < 0 ? 1 : -1; }   // 1 = right-hand side
  }
  return { dist: best, along, right: side === 1 };
}
const nearBox = (pt, box, m) => { const dl = m / R / D2R, dn = dl / Math.cos(pt[0] * D2R);
  return pt[0] >= box.s - dl && pt[0] <= box.n + dl && pt[1] >= box.w - dn && pt[1] <= box.e + dn; };

/* the stops [[lat,lng,name]] within maxM of a route ([[lat,lng]]), on its right-hand side or either side, in ride order */
function snapStops(shape, stops, { maxM, side }) {
  const pp = prep(shape), hits = [], seen = new Set();
  stops.forEach((s, i) => {
    if (!nearBox(s, pp.box, maxM)) return;
    const p = project(s, pp);
    if (p.dist > maxM || (side === 'right' && !p.right)) return;
    const k = s[2] + '@' + r5(s[0]) + ',' + r5(s[1]);
    if (seen.has(k)) return;
    seen.add(k); hits.push({ along: p.along, i, stop: [r5(s[0]), r5(s[1]), s[2]] });
  });
  return hits.sort((a, b) => a.along - b.along || a.i - b.i).map(h => h.stop);
}

/* ---- text ---- */
const decode = s => String(s || '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/* the words a route name may carry or drop without being another line: HATTI, GİDİŞ, DÖNÜŞ (as written, accented or not) */
const WORDS = /(^|[\s_\-–—.])(HATT[IİIıi]|G[İIıi]D[İIıi][ŞSşs]|D[ÖOöo]N[ÜUüu][ŞSşs])(?=$|[\s_\-–—.()])/gi;
/* the key two names share when they differ only by spacing, brackets, dash style, those words or underscores */
function normLine(s) {
  return decode(s).toLocaleUpperCase('tr').replace(/_/g, ' ').replace(WORDS, '$1').replace(/[()]/g, ' ').replace(/[–—]/g, '-')
    .replace(/\s+/g, '').replace(/^-+|-+$/g, '');
}
/* the name as the app shows it: the same words dropped, underscores as spaces, the operator's own casing kept */
function displayName(s) {
  return decode(s).replace(/_/g, ' ').replace(WORDS, '$1').replace(/\s+/g, ' ').replace(/^[\s\-–—]+|[\s\-–—]+$/g, '').trim();
}
/* a line code at the start of a name: D9A, 46GB, K5, 22K … (letters around one to three digits) */
function lineCode(s) {
  const m = /^([A-ZÇĞİÖŞÜ]{0,2}\d{1,3}[A-ZÇĞİÖŞÜ]{0,2})(?=$|[\s\-–—.])/.exec(decode(s).trim().toLocaleUpperCase('tr'));
  return m ? m[1] : null;
}
/* the code a route name IS, when the whole name is one code written with or without a space or dash ("B4 A", "D9-A"), else null */
function bareCode(s) {
  const k = displayName(s).toLocaleUpperCase('tr').replace(/[\s\-–—]+/g, '');
  return /^[A-ZÇĞİÖŞÜ]{0,2}\d{1,3}[A-ZÇĞİÖŞÜ]{0,2}$/.test(k) ? k : null;
}

/* ---- XLSX: the first sheet's rows as {A:…, B:…}, shared strings resolved (no dependency: zip read with zlib) ---- */
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file');
  const n = buf.readUInt16LE(eocd + 10), files = new Map();
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip directory');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28),
      xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), loc = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const start = loc + 30 + buf.readUInt16LE(loc + 26) + buf.readUInt16LE(loc + 28), data = buf.subarray(start, start + csize);
    files.set(name, () => method === 8 ? zlib.inflateRawSync(data) : method === 0 ? Buffer.from(data) : (() => { throw new Error('zip method ' + method); })());
    p += 46 + nlen + xlen + clen;
  }
  return files;
}
function readXlsxRows(buf) {
  const files = unzip(buf), text = f => files.has(f) ? files.get(f)().toString('utf8') : '';
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => decode([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(x => x[1]).join('')));
  const sheetName = files.has('xl/worksheets/sheet1.xml') ? 'xl/worksheets/sheet1.xml'
    : [...files.keys()].filter(f => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort((a, b) => parseInt(a.slice(19)) - parseInt(b.slice(19)))[0];
  if (!sheetName) throw new Error('no worksheet');
  return [...text(sheetName).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(r => {
    const o = {};
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const inner = c[3] || '', v = /<v>([^<]*)<\/v>/.exec(inner), is = /<t[^>]*>([^<]*)<\/t>/.exec(inner);
      let val = v ? v[1] : is ? decode(is[1]) : '';
      if (/\bt="s"/.test(c[2])) val = shared[+val];
      else if (/\bt="str"/.test(c[2])) val = decode(val);
      o[c[1]] = val;
    }
    return o;
  });
}

/* ---- KML: every placemark with the folder path above it, its name, its SimpleData and its line coordinates as [lat, lng] ---- */
function parseKml(text) {
  const out = [], stack = [];
  let pending = false;
  for (const m of text.matchAll(/<Folder>|<\/Folder>|<name>([^<]*)<\/name>|<Placemark\b[\s\S]*?<\/Placemark>/g)) {
    const x = m[0];
    if (x === '<Folder>') { stack.push(''); pending = true; }
    else if (x === '</Folder>') { stack.pop(); pending = false; }
    else if (x.startsWith('<name>')) { if (pending) { stack[stack.length - 1] = decode(m[1]).trim(); pending = false; } }
    else {
      pending = false;
      const name = decode((/<name>([^<]*)<\/name>/.exec(x) || [])[1] || '').trim();
      const data = {};
      for (const d of x.matchAll(/<SimpleData name="([^"]*)">([^<]*)<\/SimpleData>/g)) data[d[1]] = decode(d[2]).trim();
      const lines = [...x.matchAll(/<LineString>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/g)].map(c =>
        c[1].trim().split(/\s+/).map(t => t.split(',').map(Number)).filter(a => Number.isFinite(a[0]) && Number.isFinite(a[1])).map(a => [a[1], a[0]]));
      out.push({ path: stack.slice(), name, data, lines: lines.filter(l => l.length >= 2) });
    }
  }
  return out;
}

/* the ride order of a dir row: numbers by number, then the rest alphabetically */
const refKey = r => { const m = /^(\d+)/.exec(r); return m ? +m[1] : Infinity; };
const byRef = (a, b) => refKey(a.ref) - refKey(b.ref) || a.ref.localeCompare(b.ref, 'tr');
const SIMPLIFY_M = 12;
/* join a feature's parts in order, dropping repeated points */
function chain(parts) {
  const out = [];
  for (const part of parts) for (const p of part) { const l = out[out.length - 1]; if (!l || l[0] !== p[0] || l[1] !== p[1]) out.push(p); }
  return out;
}
const shapeOut = s => simplify(s, SIMPLIFY_M).map(p => [r5(p[0]), r5(p[1])]);

/* ---- Trabzon ---- */
function buildTrabzon(hatGeo, durakGeo) {
  const stops = durakGeo.features.filter(f => f.geometry && f.geometry.type === 'Point').map(f => {
    const [lng, lat] = f.geometry.coordinates;
    return [lat, lng, String(f.properties.Name || '').trim().replace(/^\d+\s+/, '')];
  });
  const lines = new Map(), skipped = [];
  for (const f of hatGeo.features) {
    const name = String(f.properties.Name || '').trim(), m = /^(\S+)\s+(.*?)\s+([GD])$/.exec(name);
    if (!m || !f.geometry) { skipped.push(name); continue; }
    const parts = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates];
    const shape = chain(parts.map(pt => pt.map(c => [c[1], c[0]])));
    if (shape.length < 2) { skipped.push(name); continue; }
    if (!lines.has(m[1])) lines.set(m[1], { ref: m[1], desc: m[2], dirs: [] });
    lines.get(m[1]).dirs.push({ dir: m[3] === 'G' ? 0 : 1, shape });
  }
  const dir = [], graph = [], geom = {};
  let dirsNoStops = 0;
  for (const L of [...lines.values()].sort(byRef)) {
    L.dirs.sort((a, b) => a.dir - b.dir);
    const seqs = L.dirs.map(d => ({ dir: d.dir, stops: snapStops(d.shape, stops, { maxM: 20, side: 'right' }) }));
    for (const s of seqs) {
      if (s.stops.length < 2) { dirsNoStops++; continue; }
      graph.push({ ref: L.ref, dir: s.dir, head: s.stops[s.stops.length - 1][2], stops: s.stops });
    }
    geom[L.ref] = L.dirs.map(d => shapeOut(d.shape));
    const out = seqs.find(s => s.stops.length >= 2), ends = L.desc.split('-').map(x => x.trim()).filter(Boolean);
    dir.push({ ref: L.ref, from: out ? out.stops[0][2] : ends[0] || '', to: out ? out.stops[out.stops.length - 1][2] : ends[ends.length - 1] || '',
      id: dir.length, op: 'Trabzon Büyükşehir Belediyesi', desc: L.desc, src: 'od' });
  }
  const used = new Set(graph.flatMap(g => g.stops.map(s => s.join(','))));
  return { dir, graph, geom, report: { lines: dir.length, directions: graph.length, dirsNoStops, stopsUsed: used.size, stopsTotal: stops.length, skipped } };
}

/* ---- Balıkesir ---- */
const ASSIGN_MAX_M = 150;   // a stop further than this from every direction of its line is not placed (counted in the report)
function buildBalikesir(kmlText, rows) {
  const isBandirma = s => /BANDIRMA/i.test(s || '');
  const pms = parseKml(kmlText).filter(p => p.lines.length && !p.path.some(isBandirma) && !isBandirma(p.name));
  /* the route a placemark draws: the data's Hat_Adi; else its own name without the direction words ("K5 HATTI GİDİŞ" → K5,
     as the city lines sit straight in a category folder); else, for a placemark named only "GİDİŞ", its folder */
  const idName = p => p.data.Hat_Adi || (displayName(p.name) ? p.name : '') || p.path[p.path.length - 1] || p.name;
  const candidates = p => [p.data.Hat_Adi, p.path[p.path.length - 1], p.name].filter(Boolean);
  const byKey = new Map();       // normalised name -> {name: the first spelling seen, pms: Set}
  pms.forEach((p, i) => {
    for (const c of candidates(p)) {
      const k = normLine(c);
      if (!k) continue;
      if (!byKey.has(k)) byKey.set(k, { name: c, pms: new Set() });
      byKey.get(k).pms.add(i);
    }
  });
  /* a route whose whole name is one line code, and the only route with that code (the 14 Dec ruling) */
  const codeRoutes = new Map();   // code -> the distinct routes (by normalised name) that start with it, bare or not
  const routeKey = p => normLine(idName(p));
  for (const p of pms) {
    const n = idName(p), c = bareCode(n) || lineCode(n);
    if (!c) continue;
    const m = codeRoutes.get(c) || codeRoutes.set(c, new Map()).get(c);
    if (!m.has(routeKey(p))) m.set(routeKey(p), { name: n, bare: !!bareCode(n), pms: new Set() });
    m.get(routeKey(p)).pms.add(pms.indexOf(p));
  }

  /* the stop file: [lat, lng, name] per stop, and the lines that use it */
  const stopsByLine = new Map();
  for (const r of rows) {
    if (isBandirma(r.B)) continue;
    const pt = /POINT\s*\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/.exec(r.G || '');
    if (!pt) continue;
    const s = [+pt[2], +pt[1], String(r.E || '').trim()];
    for (const l of String(r.F || '').split(/,|<br\s*\/?>/i).map(x => x.trim()).filter(Boolean))
      (stopsByLine.get(l) || stopsByLine.set(l, []).get(l)).push(s);
  }

  const report = { exact: [], code: [], unmatched: [], dropped: 0, dirsNoStops: 0 };
  const groups = new Map();      // sorted placemark indices -> {name, stops}
  for (const l of [...stopsByLine.keys()].sort((a, b) => a.localeCompare(b, 'tr'))) {
    let hit = byKey.get(normLine(l)), how = 'exact', shown = null;
    if (!hit) {
      const c = lineCode(l), r = c && codeRoutes.get(c), only = r && r.size === 1 && [...r.values()][0];
      if (only && only.bare) {
        const first = pms[Math.min(...only.pms)];
        hit = { name: first.name, pms: only.pms }; how = 'code'; shown = l;    // shown by the stop file's fuller name
      }
    }
    if (!hit) { report.unmatched.push(l); continue; }
    report[how].push([l, hit.name]);
    const key = [...hit.pms].sort((a, b) => a - b).join(',');
    if (!groups.has(key)) groups.set(key, { name: shown || hit.name, idx: [...hit.pms].sort((a, b) => a - b), stops: [] });
    groups.get(key).stops.push(...stopsByLine.get(l));
  }

  const dir = [], graph = [], geom = {}, refsUsed = new Set();
  const DIRWORD = { out: /G[İI]D[İI][ŞS]/i, back: /D[ÖO]N[ÜU][ŞS]/i };
  for (const g of [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'tr'))) {
    const members = g.idx.map(i => pms[i]);
    const out = members.find(p => DIRWORD.out.test(p.name)) || members[0];
    const back = members.find(p => p !== out && DIRWORD.back.test(p.name)) || null;
    const dirs = [out, back].filter(Boolean).map((p, d) => ({ dir: d, shape: chain(p.lines), pp: null }));
    for (const d of dirs) d.pp = prep(d.shape);
    const seqs = dirs.map(() => []), seen = new Set();
    for (const s of g.stops) {
      const k = s.join(',');
      if (seen.has(k)) continue;
      seen.add(k);
      const pr = dirs.map(d => project(s, d.pp)).map((p, i) => Object.assign(p, { i })).filter(p => p.dist <= ASSIGN_MAX_M);
      if (!pr.length) { report.dropped++; continue; }
      const right = pr.filter(p => p.right), pick = (right.length ? right : pr).sort((a, b) => a.dist - b.dist)[0];
      seqs[pick.i].push({ along: pick.along, stop: [r5(s[0]), r5(s[1]), s[2]] });
    }
    const desc = displayName(g.name);
    let ref = lineCode(desc) || desc;
    if (refsUsed.has(ref)) ref = desc;
    refsUsed.add(ref);
    const ordered = seqs.map(q => q.sort((a, b) => a.along - b.along).map(x => x.stop));
    ordered.forEach((st, d) => {
      if (st.length < 2) { report.dirsNoStops++; return; }
      const named = st.filter(x => x[2]);
      graph.push({ ref, dir: d, head: named.length ? named[named.length - 1][2] : '', stops: st });
    });
    geom[ref] = dirs.map(d => shapeOut(d.shape));
    const first = ordered.find(st => st.length >= 2), ends = desc.split(/\s*[-–—]\s*/).filter(Boolean);
    const namedFirst = first ? first.filter(x => x[2]) : [];
    dir.push({ ref, from: namedFirst.length ? namedFirst[0][2] : ends[0] || '', to: namedFirst.length ? namedFirst[namedFirst.length - 1][2] : ends[ends.length - 1] || '',
      id: null, op: '', desc, src: 'od' });
  }
  dir.sort(byRef).forEach((d, i) => { d.id = i; });
  /* a line with no direction left in the graph is still drawn, but the directory shows only lines a trip can use */
  const inGraph = new Set(graph.map(x => x.ref));
  const kept = dir.filter(d => inGraph.has(d.ref));
  kept.forEach((d, i) => { d.id = i; });
  report.notRoutable = dir.filter(d => !inGraph.has(d.ref)).map(d => d.desc);
  for (const r of Object.keys(geom)) if (!inGraph.has(r)) delete geom[r];
  return { dir: kept, graph, geom, report };
}

/* ---- the build's merge: a province's bus set (or null) and its opendata/<slug>.json → the bus set it ships ----
   'replace' (Trabzon): the open data is the bus set. 'add' (Balıkesir): appended after the OSM lines; a ref both use would make
   two lines one in search, routing and the drawn shape, so the build stops instead. No timetable either way. */
function mergeBus(base, od) {
  const b = od.bus;
  if (od.mode === 'replace' || !base) return { dir: b.dir.map(d => Object.assign({}, d)), graph: b.graph, sched: {}, geom: Object.assign({}, b.geom) };
  const have = new Set(base.dir.map(d => String(d.ref)).concat(base.graph.map(g => String(g.ref))));
  const clash = [...new Set(b.dir.map(d => String(d.ref)).filter(r => have.has(r)))];
  if (clash.length) throw new Error('open data reuses ref(s) the province already has: ' + clash.join(', '));
  const dir = base.dir.concat(b.dir).map((d, i) => Object.assign({}, d, { id: i }));
  return { dir, graph: base.graph.concat(b.graph), sched: base.sched || {}, geom: Object.assign({}, base.geom || {}, b.geom) };
}

module.exports = { simplify, snapStops, normLine, displayName, lineCode, readXlsxRows, parseKml, buildTrabzon, buildBalikesir, mergeBus };
