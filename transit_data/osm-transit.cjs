'use strict';
/* V6.0 Wave 2: OpenStreetMap route relations → the app's own shapes, for the provinces that have no operator feed.
 *
 * Pure: no network, no files except the province map read once (to tell a Turkish pier from a foreign one).
 *   readRelations(reply)        Overpass `out geom` relations + `out body` stop nodes → one record per relation, kept or dropped
 *                               with a stated reason
 *   buildProvince(records, id)  the kept records of one province → { lines (ferries), bus: { dir, graph, geom }, counts }
 *   tierFor(counts, hasFeed)    1..4 (design section 6)       modeFor(counts)  'estimated' | 'map_only' | 'none'
 *
 * What is shipped (plan, owner's go-ahead 12 Dec 2026): city buses and trolleybuses (into the bus directory / graph / road shapes,
 * as Ankara's OSM buses are) and domestic passenger ferries (as lines). Never shipped from OSM: rail (a line not confirmed
 * against its operator is not shipped; it is counted as railUnchecked), cable cars (each must be checked by hand), dolmuş
 * (counted; the layer comes later), intercity buses (over 80 km), international and vehicle-only ferries.
 * OSM has no timetables: nothing here writes a time; the app's estimates are labelled as such.
 */
const fs = require('fs');
const path = require('path');

const R = 6371000, rad = d => d * Math.PI / 180;
const meters = (a, b) => {
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const r5 = x => Math.round(x * 1e5) / 1e5;
const pt = g => [r5(g.lat), r5(g.lon)];
const JOIN_M = 30;                 // ways whose ends are this close are one path
const INTERCITY_KM = 80;           // a bus route longer than this is intercity (design section 6)
const MODE = { bus: 'bus', trolleybus: 'trolleybus', ferry: 'ferry', share_taxi: 'dolmus', minibus: 'dolmus', aerialway: 'cable',
  tram: 'rail', light_rail: 'rail', subway: 'rail', monorail: 'rail', train: 'rail' };
/* a ferry to or from any of these is international (design section 6: Taşucu–Girne, the Greek islands) */
/* whole words only (a Turkish street like "Kıbrıs Şehitleri" is not abroad; a real Cyprus ferry is caught by its far end lying
   outside Türkiye) */
const ABROAD = new RegExp('(?:^|[^\\p{L}])(?:girne|kyrenia|ma[gğ]osa|famagusta|lefko[sş]a|kktc|cyprus|rodos|rhodes|kos|midilli|lesvos|lesbos|sak[ıi]z|chios|samos|meis|kastellorizo|simi|symi|patmos|yunanistan|greece|bulgaristan|odessa|so[cç]i|novorossiysk|constan[tţ]a|k[öo]stence|varna|burgas|batum|batumi|poti|g[üu]rcistan|georgia|italy|[iİ]talya|ancona|trieste|venedik)(?:$|[^\\p{L}])', 'iu');

let TOPO = null;
const topo = () => TOPO || (TOPO = JSON.parse(fs.readFileSync(path.join(__dirname, 'province-map.json'), 'utf8')));
const G = require('./province-geo.cjs');
const inTurkey = ll => !!(G.provinceAt(topo(), ll) || G.nearestProvince(topo(), ll, 5));

const inactive = tg => Object.keys(tg).some(k => /^(disused|abandoned|proposed|construction|razed|removed|was):/.test(k)) ||
  /^(proposed|construction|disused|abandoned)$/.test(tg.state || '') || tg.disused === 'yes';

/* join the ways in their relation order: end to start (or end to end, reversed); a gap starts a new path */
function stitch(ways) {
  const out = [];
  let cur = null, n = 0;                       // n: ways in the current path (only a one-way path may still be turned round)
  for (const w of ways) {
    if (w.length < 2) continue;
    if (cur) {
      const end = cur[cur.length - 1], start = cur[0];
      if (meters(end, w[0]) <= JOIN_M) { cur.push(...w.slice(1)); n++; continue; }
      if (meters(end, w[w.length - 1]) <= JOIN_M) { cur.push(...w.slice().reverse().slice(1)); n++; continue; }
      if (n === 1 && meters(start, w[0]) <= JOIN_M) { cur.reverse(); cur.push(...w.slice(1)); n++; continue; }
      if (n === 1 && meters(start, w[w.length - 1]) <= JOIN_M) { cur.unshift(...w.slice(0, -1)); n++; continue; }
    }
    cur = w.slice(); n = 1; out.push(cur);      // the first way, or a gap: a new path
  }
  return out;
}
const km = paths => paths.reduce((s, p) => { for (let i = 1; i < p.length; i++) s += meters(p[i - 1], p[i]); return s; }, 0) / 1000;

/* the ride order of stops: the stop positions (role stop*), or the platforms where a relation has no stop positions */
function stopsOf(rel, nodes) {
  const ms = (rel.members || []).filter(m => m.type === 'node');
  const stopRole = ms.filter(m => /^stop/.test(m.role || ''));
  const use = stopRole.length ? stopRole : ms.filter(m => /^platform/.test(m.role || ''));
  const nameOf = m => { const tg = (nodes.get(m.ref) || {}).tags || {}; return String(tg.name || tg['name:tr'] || '').trim(); };
  const posOf = m => { const nd = nodes.get(m.ref) || m; return nd.lat == null ? null : [nd.lat, nd.lon]; };
  const out = [];
  for (const m of use) {
    const nd = nodes.get(m.ref) || m;
    if (nd.lat == null) continue;
    let name = nameOf(m);
    if (!name) {   // a stop position with no name: the platform mapped right after (or before) it, within 60 m, names it
      const i = ms.indexOf(m);
      for (const q of [ms[i + 1], ms[i - 1]]) {
        if (!q || !/^platform/.test(q.role || '')) continue;
        const p = posOf(q);
        if (p && meters([nd.lat, nd.lon], p) <= 60 && nameOf(q)) { name = nameOf(q); break; }
      }
    }
    const s = [r5(nd.lat), r5(nd.lon), name];
    const last = out[out.length - 1];
    if (last && (meters(last, s) < 25 || (s[2] && last[2] === s[2] && meters(last, s) < 150))) continue;   // the same stop twice
    out.push(s);
  }
  return out;
}

/* a route mapped as one round trip (ends where it starts): one way is half its length */
const oneWayKm = paths => { if (!paths.length) return 0; const a = paths[0][0], z = paths[paths.length - 1][paths[paths.length - 1].length - 1]; const k = km(paths); return meters(a, z) <= 300 ? k / 2 : k; };
/* a ferry's piers must be the places its own name or from/to say ("Kadıköy - Karaköy" is not Esenköy to Turyol); a route with no
   such names is not checked */
const GENERIC_W = new Set(['iskele', 'iskelesi', 'feribot', 'terminal', 'terminali', 'limani', 'liman', 'vapur', 'deniz', 'otobusu', 'hatti', 'hatlari', 'sehir', 'turyol', 'gestas', 'dentur', 'avrasya', 'guzergahi', 'hizli', 'adasi', 'iskelesİ']);
const normW = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9 ]/g, ' ');
const wordsOf = s => normW(s).split(/\s+/).filter(w => w.length >= 4 && !GENERIC_W.has(w));
function piersMatch(tg, stops) {
  let ends = tg.from && tg.to ? [tg.from, tg.to] : null;
  if (!ends) { const parts = String(tg.name || '').split(/\s*[-–]\s*/); if (parts.length >= 2) ends = [parts[0], parts[parts.length - 1]]; }
  if (!ends || stops.length < 2) return true;
  const a = stops[0][2], b = stops[stops.length - 1][2];
  const m = (end, pier) => wordsOf(end).some(w => normW(pier).includes(w)) || wordsOf(pier).some(w => normW(end).includes(w));
  return (m(ends[0], a) && m(ends[1], b)) || (m(ends[0], b) && m(ends[1], a));
}

/* the named piers at a ferry path's two ends (within PIER_M), or null: a ferry is never shipped with a nameless end */
const PIER_M = 600;
function piersAtEnds(paths, piers) {
  if (!paths.length || !piers || !piers.length) return null;
  const a = paths[0][0], b = paths[paths.length - 1][paths[paths.length - 1].length - 1];
  const near = p => { let best = null, bd = PIER_M; for (const q of piers) { if (!q.name) continue; const d = meters(p, [q.lat, q.lng]); if (d <= bd) { bd = d; best = q; } } return best; };
  const pa = near(a), pb = near(b);
  if (!pa || !pb || pa.name === pb.name) return null;
  return [[r5(pa.lat), r5(pa.lng), pa.name], [r5(pb.lat), r5(pb.lng), pb.name]];
}

/* standalone route=ferry ways (design section 6: taken with the relations, deduplicated by pier pair in buildProvince) */
function readFerryWays(reply, piers) {
  const out = [];
  for (const e of (reply && reply.elements) || []) {
    if (e.type !== 'way' || !e.tags || e.tags.route !== 'ferry' || !e.geometry) continue;
    const tg = e.tags, paths = [e.geometry.map(pt)], stops = piersAtEnds(paths, piers) || [];
    const rec = { id: 'w' + e.id, mode: 'ferry', ref: String(tg.ref || '').trim(), name: String(tg.name || '').trim(), from: '', to: '', operator: String(tg.operator || '').trim(),
      colour: '', stops, paths, km: km(paths), keep: false, drop: null };
    if (inactive(tg)) rec.drop = 'inactive';
    else if (tg.foot === 'no' || tg.passenger === 'no') rec.drop = 'vehicles only';
    else if (tg.railway === 'ferry') rec.drop = 'train ferry';   // Tatvan–Van: a TCDD train ferry; passengers not checked
    else if (rec.km < 1) rec.drop = 'too short';                   // a stub whose two ends snap to one port
    else if (stops.length < 2) rec.drop = 'no piers';
    else if (ABROAD.test([tg.name, tg.from, tg.to].join(' ')) || stops.some(p => !inTurkey(p))) rec.drop = 'international';
    else if (!piersMatch(tg, stops)) rec.drop = 'piers do not match';
    else rec.keep = true;
    out.push(rec);
  }
  return out;
}

function readRelations(reply, opts = {}) {
  const els = (reply && reply.elements) || [];
  const nodes = new Map();
  for (const e of els) if (e.type === 'node') nodes.set(e.id, e);
  const out = [];
  for (const e of els) {
    if (e.type !== 'relation') continue;
    const tg = e.tags || {};
    const mode = MODE[tg.route] || 'other';
    let stops = stopsOf(e, nodes);
    const ways = (e.members || []).filter(m => m.type === 'way' && m.geometry && !/^platform/.test(m.role || '')).map(m => m.geometry.map(pt));
    const paths = stitch(ways);
    if (mode === 'ferry' && stops.length < 2) stops = piersAtEnds(paths, opts.piers) || stops;   // a ferry mapped without its piers
    const rec = { id: e.id, mode, ref: String(tg.ref || '').trim(), name: String(tg.name || '').trim(), from: String(tg.from || '').trim(),
      to: String(tg.to || '').trim(), operator: String(tg.operator || '').trim(), colour: tg.colour || '', stops, paths, km: km(paths), keep: false, drop: null };
    const ends = stops.length ? [stops[0], stops[stops.length - 1]] : paths.length ? [paths[0][0], paths[paths.length - 1].slice(-1)[0]] : [];
    if (inactive(tg)) rec.drop = 'inactive';
    else if (mode === 'rail') rec.drop = 'rail: operator check';
    else if (mode === 'cable') rec.drop = 'cable car';
    else if (mode === 'dolmus') rec.drop = 'dolmuş';
    else if (mode === 'other') rec.drop = 'other';
    else if (mode === 'ferry' && (ABROAD.test([tg.name, tg.from, tg.to].join(' ')) || ends.some(p => !inTurkey(p)))) rec.drop = 'international';
    else if (mode === 'ferry' && (tg.foot === 'no' || tg.passenger === 'no')) rec.drop = 'vehicles only';
    else if (mode === 'ferry' && tg.railway === 'ferry') rec.drop = 'train ferry';
    else if (mode === 'ferry' && rec.km < 1) rec.drop = 'too short';
    else if (mode === 'ferry' && !piersMatch(tg, stops)) rec.drop = 'piers do not match';
    else if (mode !== 'ferry' && !rec.ref) rec.drop = 'no ref';
    else if (mode !== 'ferry' && oneWayKm(paths) > INTERCITY_KM) rec.drop = 'intercity';
    else if (!paths.length) rec.drop = 'no path';
    else if (stops.length < 2 && mode === 'ferry') rec.drop = 'no stops';
    else if (stops.length < 2) { rec.keep = true; rec.lineOnly = true; }   // a bus whose stops are not mapped: drawn, never planned on
    else rec.keep = true;
    out.push(rec);
  }
  return out;
}

/* Douglas–Peucker in degrees (about 5 m), for the shipped shapes */
function simplify(p, tol = 0.00005) {
  if (p.length < 3) return p.slice();
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
  const st = [[0, p.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let best = -1, bd = 0;
    const [ax, ay] = p[a], [bx, by] = p[b], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = p[i];
      const tt = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      const d = Math.hypot(x - (ax + tt * dx), y - (ay + tt * dy));
      if (d > bd) { bd = d; best = i; }
    }
    if (bd > tol) { keep[best] = 1; st.push([a, best], [best, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

const refKey = r => { const m = /^(\d+)/.exec(r); return m ? +m[1] : Infinity; };
const byRef = (a, b) => refKey(a) - refKey(b) || String(a).localeCompare(String(b), 'tr', { numeric: true });

function buildProvince(records, id) {
  const kept = records.filter(r => r.keep).sort((a, b) => (typeof a.id === typeof b.id ? (typeof a.id === 'number' ? a.id - b.id : String(a.id).localeCompare(String(b.id))) : typeof a.id === 'number' ? -1 : 1));
  const buses = kept.filter(r => r.mode === 'bus' || r.mode === 'trolleybus');
  /* one line per ref and operator; a ref run by two operators is named with the operator (first word, then the whole name) */
  const groups = new Map();
  for (const r of buses) { const k = r.ref + '\u0000' + r.operator; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const opsOf = new Map();
  for (const [k, rs] of groups) { const ref = rs[0].ref; if (!opsOf.has(ref)) opsOf.set(ref, []); opsOf.get(ref).push(k); }
  const name = new Map();
  const endsOf = r => { const nm = r.stops.filter(s => s[2]); return (r.from || (nm[0] || [])[2] || '') + ' – ' + (r.to || (nm[nm.length - 1] || [])[2] || ''); };
  const byEnds = r => r.ref + ' (' + endsOf(r) + ')';
  for (const [k, rs] of groups) name.set(k, opsOf.get(rs[0].ref).length > 1 ? (rs[0].operator ? rs[0].operator.split(' ')[0] + ' ' + rs[0].ref : byEnds(rs[0])) : rs[0].ref);
  const clash = () => { const n = new Map(); for (const v of name.values()) n.set(v, (n.get(v) || 0) + 1); return k => n.get(name.get(k)) > 1; };
  let dup = clash();
  for (const [k, rs] of groups) if (dup(k)) name.set(k, rs[0].operator ? rs[0].operator + ' ' + rs[0].ref : byEnds(rs[0]));
  dup = clash();
  for (const [k, rs] of groups) if (dup(k)) name.set(k, byEnds(rs[0]));

  const dir = [], graph = [], geom = {};
  const counts = { bus: 0, trolleybus: 0, ferry: 0, drawable: 0, routable: 0, dolmus: 0, cable: 0, railUnchecked: 0 };
  for (const [k, rs] of groups) {
    const ref = name.get(k), first = rs[0];
    const named = first.stops.filter(s => s[2]);
    const row = { ref, from: first.from || (named[0] || [])[2] || '', to: first.to || (named[named.length - 1] || [])[2] || '', id: 0, op: first.operator, desc: first.name };
    if (rs.every(r => r.lineOnly)) row.lineOnly = true;   // "Route line only · Stops not mapped" (16-intercity.js)
    dir.push(row);
    rs.filter(r => !r.lineOnly).forEach((r, d) => {
      const nm = r.stops.filter(s => s[2]);
      graph.push({ ref, dir: d, head: r.to || (nm[nm.length - 1] || [])[2] || '', stops: r.stops });
    });
    const seen = new Set();
    geom[ref] = [];
    for (const r of rs) for (const p of r.paths) { const s = simplify(p), key = JSON.stringify(s); if (!seen.has(key)) { seen.add(key); geom[ref].push(s); } }
    counts[first.mode]++;
    counts.drawable++;
    if (rs.some(r => r.stops.length >= 3)) counts.routable++;
  }
  dir.sort((a, b) => byRef(a.ref, b.ref));
  dir.forEach((d, i) => { d.id = i; });

  /* ferries: one line per route name (the two directions of a crossing are one line) */
  const lines = [], ferrySeen = new Set();
  for (const r of kept.filter(x => x.mode === 'ferry')) {
    const label = r.name || r.ref || (r.stops[0][2] + ' – ' + r.stops[r.stops.length - 1][2]);   // the name: a ferry ref is often a code ("23-79;62-58")
    const pair = r.stops.map(s => s[2]).slice().sort().join('|');
    if (ferrySeen.has(pair)) continue;
    ferrySeen.add(pair);
    lines.push({ ref: label, kind: 'ferry', color: '#1E88E5', paths: r.paths.map(p => simplify(p)), stations: r.stops.map(s => ({ name: s[2], lat: s[0], lng: s[1] })),
      scope: 'active', official: r.name || label, city: id, source: 'osm', osmId: r.id });
    counts.ferry++; counts.drawable++; counts.routable++;
  }
  const uniq = mode => new Set(records.filter(r => r.mode === mode && r.drop !== 'inactive').map(r => r.ref || r.name || r.id)).size;
  counts.dolmus = uniq('dolmus'); counts.cable = uniq('cable'); counts.railUnchecked = uniq('rail');
  return { lines, bus: { dir, graph, geom }, counts };
}

/* urban rail (design section 6) counts the rail OSM maps even while it waits for the operator check (Eskişehir, Adana): the
   province has a tram or metro, it just is not drawn yet */
const tierFor = (c, hasFeed) => (hasFeed ? 1 : c.drawable >= 10 || c.urbanRail || c.railUnchecked ? 2 : c.drawable >= 1 ? 3 : 4);
const modeFor = c => (c.routable >= 2 ? 'estimated' : c.drawable >= 1 ? 'map_only' : 'none');

module.exports = { readFerryWays, piersAtEnds, readRelations, buildProvince, tierFor, modeFor, stitch, simplify, meters, INTERCITY_KM };
