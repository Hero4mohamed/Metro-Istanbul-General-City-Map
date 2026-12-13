'use strict';
/* V6.0 Wave 1b: a city's GTFS feed in the shapes the app already reads (pure: test/wave1b.test.cjs runs it on a sample feed).
 *
 *   railLines(g, city)  trams, metros and local trains -> the lines.json shape (ref, kind, color, paths, stations, scope, official, city)
 *   lineTiming(g)       per rail line { spd, peak, off, hours } -> a city's `timing` table (03-data.js lineTiming)
 *   busData(g)          buses -> { directory, graph, schedules, geom }, field for field the İzmir / Kocaeli files
 *
 * Times past 24:00 ("25:10:00") are GTFS for the small hours of the same service day; they count on (secs) and are shown on the
 * clock (hhmm: 01:10). Each line is drawn from its most frequent trip: its shape, else its stops in order. A bus number two
 * operators share stays two lines, each named with its operator ("Gaziulaş 1").
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const TYPE_KIND = { 0: 'tram', 1: 'subway', 2: 'suburban', 12: 'subway' };
/* only when a feed gives no colour of its own */
const KIND_COLOR = { tram: '#E4032E', subway: '#0072BC', suburban: '#00A651' };

/* a CSV line with quoted fields ("Beta Halk, Ltd") */
function csvLine(l) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}
function readTable(file) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  if (!lines.length) return [];
  const head = csvLine(lines[0]).map(h => h.trim());
  return lines.slice(1).map(l => { const v = csvLine(l), o = {}; head.forEach((h, i) => { o[h] = v[i] === undefined ? '' : v[i]; }); return o; });
}
/* the stray combining dot some feeds write after i ("Adli̇ye") */
const cleanName = s => String(s || '').normalize('NFC').replace(/i̇/g, 'i').replace(/\s+/g, ' ').trim();
const r5 = v => Math.round(+v * 1e5) / 1e5;

function secs(t) { const [h, m, s] = String(t).split(':').map(Number); return h * 3600 + m * 60 + (s || 0); }
function hhmm(n) { const d = ((n % 86400) + 86400) % 86400; return String(Math.floor(d / 3600)).padStart(2, '0') + ':' + String(Math.floor(d / 60) % 60).padStart(2, '0'); }

/** the feed, with stop_times read as a stream and kept per trip: { stops: [stopId…], dep, arr } (first departure, last arrival) */
async function parseGtfs(dir) {
  const t = f => readTable(path.join(dir, f));
  const g = { agencies: t('agency.txt'), routes: t('routes.txt'), trips: t('trips.txt'), calendar: t('calendar.txt'), tripStops: new Map() };
  /* a stop with blank coordinates (a parent station some feeds leave empty) is left out, never placed at 0,0 */
  g.stops = new Map(t('stops.txt').filter(s => String(s.stop_lat || '').trim() && String(s.stop_lon || '').trim() && isFinite(+s.stop_lat) && isFinite(+s.stop_lon))
    .map(s => [s.stop_id, { name: cleanName(s.stop_name), lat: r5(s.stop_lat), lng: r5(s.stop_lon) }]));
  g.shapes = new Map();
  for (const p of t('shapes.txt')) {
    if (!g.shapes.has(p.shape_id)) g.shapes.set(p.shape_id, []);
    g.shapes.get(p.shape_id).push([+p.shape_pt_sequence, r5(p.shape_pt_lat), r5(p.shape_pt_lon)]);
  }
  for (const [k, v] of g.shapes) g.shapes.set(k, v.sort((a, b) => a[0] - b[0]).map(p => [p[1], p[2]]));
  const raw = new Map();
  let head = null;
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(dir, 'stop_times.txt')), crlfDelay: Infinity });
  for await (const line0 of rl) {
    const line = head ? line0 : line0.replace(/^﻿/, '');
    if (!line) continue;
    const v = csvLine(line);
    if (!head) { head = {}; v.forEach((h, i) => { head[h.trim()] = i; }); continue; }
    const id = v[head.trip_id];
    if (!raw.has(id)) raw.set(id, []);
    raw.get(id).push([+v[head.stop_sequence], v[head.stop_id], v[head.arrival_time], v[head.departure_time]]);
  }
  for (const [id, rows] of raw) {
    rows.sort((a, b) => a[0] - b[0]);
    g.tripStops.set(id, { stops: rows.map(r => r[1]), dep: secs(rows[0][3] || rows[0][2]), arr: secs(rows[rows.length - 1][2] || rows[rows.length - 1][3]) });
  }
  /* which day types each service runs on */
  g.days = new Map(g.calendar.map(c => [c.service_id, {
    wd: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].some(d => c[d] === '1'), sat: c.saturday === '1', sun: c.sunday === '1' }]));
  return g;
}

/* the trips of a route in one direction, and its most frequent stop pattern's first trip */
function tripsOf(g, routeId, dir) {
  return g.trips.filter(t => t.route_id === routeId && String(t.direction_id || '0') === String(dir) && g.tripStops.has(t.trip_id));
}
function mainTrip(g, trips) {
  const count = new Map();
  for (const t of trips) { const k = g.tripStops.get(t.trip_id).stops.join('>'); count.set(k, (count.get(k) || 0) + 1); }
  let best = null, n = -1;
  for (const t of trips) { const k = g.tripStops.get(t.trip_id).stops.join('>'); if (count.get(k) > n) { n = count.get(k); best = t; } }
  return best;
}
const dirsOf = (g, routeId) => [...new Set(g.trips.filter(t => t.route_id === routeId).map(t => String(t.direction_id || '0')))].sort();
const stopPts = (g, trip) => g.tripStops.get(trip.trip_id).stops.map(id => g.stops.get(id)).filter(Boolean);
const pathOf = (g, trip) => (trip.shape_id && g.shapes.has(trip.shape_id) ? g.shapes.get(trip.shape_id) : stopPts(g, trip).map(s => [s.lat, s.lng]));
const byRef = (a, b) => String(a).localeCompare(String(b), 'tr', { numeric: true });
const refOf = r => cleanName(r.route_short_name) || r.route_id;

/* a trip that runs out and back in one go (Konya's trams do: campus, centre, campus) is drawn as its outbound half: the
   stations up to the first one it comes back to, and the path up to the point nearest the turn */
function outbound(stations, path) {
  const seen = new Set();
  let n = stations.length;
  for (let i = 0; i < stations.length; i++) { if (seen.has(stations[i].name)) { n = i; break; } seen.add(stations[i].name); }
  if (n === stations.length) return { stations, path };
  const turn = stations[n - 1];
  let best = 0, bd = Infinity;
  path.forEach((p, i) => { const d = (p[0] - turn.lat) ** 2 + (p[1] - turn.lng) ** 2; if (d < bd) { bd = d; best = i; } });
  return { stations: stations.slice(0, n), path: path.slice(0, best + 1) };
}

function railLines(g, city) {
  return g.routes.filter(r => TYPE_KIND[r.route_type] !== undefined).sort((a, b) => byRef(refOf(a), refOf(b))).map(r => {
    const kind = TYPE_KIND[r.route_type];
    const main = mainTrip(g, tripsOf(g, r.route_id, dirsOf(g, r.route_id)[0] || '0'));
    const color = /^[0-9a-f]{6}$/i.test(r.route_color || '') ? '#' + r.route_color.toUpperCase() : KIND_COLOR[kind];
    if (!main) return { ref: refOf(r), kind, color, paths: [], stations: [], scope: 'active', official: true, city };
    const { stations, path } = outbound(stopPts(g, main), pathOf(g, main));
    return { ref: refOf(r), kind, color, paths: [path], stations, scope: 'active', official: true, city };
  });
}

const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const gapsMin = deps => deps.slice(1).map((d, i) => (d - deps[i]) / 60);
function km(pts) { let s = 0; for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], k = Math.cos((a[0] + b[0]) / 2 * Math.PI / 180); s += Math.hypot(b[0] - a[0], (b[1] - a[1]) * k) * 111.2; } return s; }

function lineTiming(g) {
  const out = {};
  for (const r of g.routes.filter(x => TYPE_KIND[x.route_type] !== undefined)) {
    const dir = dirsOf(g, r.route_id)[0] || '0';
    const trips = tripsOf(g, r.route_id, dir).filter(t => (g.days.get(t.service_id) || {}).wd);
    if (!trips.length) continue;
    const deps = trips.map(t => g.tripStops.get(t.trip_id).dep).sort((a, b) => a - b);
    const win = (a, b) => deps.filter(d => d >= a * 3600 && d < b * 3600);
    const hw = w => (w.length >= 2 ? Math.round(median(gapsMin(w))) : null);
    const all = hw(deps);
    const main = mainTrip(g, trips), dur = median(trips.map(t => { const s = g.tripStops.get(t.trip_id); return s.arr - s.dep; }).filter(x => x > 0));
    out[refOf(r)] = { spd: dur ? Math.round(km(pathOf(g, main)) / (dur / 3600)) : null, peak: hw(win(7, 9)) ?? all, off: hw(win(10, 16)) ?? all,
      hours: hhmm(deps[0]) + ' – ' + hhmm(deps[deps.length - 1]) };
  }
  return out;
}

function busData(g) {
  const buses = g.routes.filter(r => r.route_type === '3').sort((a, b) => byRef(refOf(a), refOf(b)));
  const agency = new Map(g.agencies.map(a => [a.agency_id, cleanName(a.agency_name)]));
  const ops = new Map();
  for (const r of buses) { const k = refOf(r); if (!ops.has(k)) ops.set(k, new Set()); ops.get(k).add(r.agency_id); }
  /* a number run by two operators is named with the operator: its first word, or its whole name where two operators start alike
     (Özel Halk Otobüsleri (Mavi) and (Sarı)), or the route id where one operator runs two routes under one number. Every line
     keeps a name of its own: two sharing one would merge their timetables and shapes. */
  const opName = r => agency.get(r.agency_id) || r.agency_id;
  const named = new Map(buses.map(r => [r, ops.get(refOf(r)).size > 1 ? opName(r).split(' ')[0] + ' ' + refOf(r) : refOf(r)]));
  const clash = () => { const n = new Map(); for (const v of named.values()) n.set(v, (n.get(v) || 0) + 1); return r => n.get(named.get(r)) > 1; };
  let dup = clash();
  for (const r of buses) if (dup(r) && ops.get(refOf(r)).size > 1) named.set(r, opName(r) + ' ' + refOf(r));
  dup = clash();
  for (const r of buses) if (dup(r)) named.set(r, named.get(r) + ' · ' + r.route_id);
  const nameOf = r => named.get(r);
  const directory = [], graph = [], schedules = {}, geom = {};
  let id = 0;
  buses.forEach(r => {
    const ref = nameOf(r), dirs = dirsOf(g, r.route_id);
    if (!dirs.some(d => tripsOf(g, r.route_id, d).length)) return;   // V6.0.1: a route the feed lists with no trip at all (10 in Konya) is no line to show
    const m0 = mainTrip(g, tripsOf(g, r.route_id, dirs[0] || '0'));
    const s0 = m0 ? stopPts(g, m0) : [];
    directory.push({ ref, from: s0.length ? s0[0].name : '', to: s0.length ? s0[s0.length - 1].name : '', id: id++, op: agency.get(r.agency_id) || '', desc: cleanName(r.route_long_name) });
    const paths = [];
    schedules[ref] = [];
    for (const d of dirs) {
      const trips = tripsOf(g, r.route_id, d), m = mainTrip(g, trips);
      if (!m) continue;
      const pts = stopPts(g, m), head = cleanName(m.trip_headsign) || (pts.length ? pts[pts.length - 1].name : '');
      graph.push({ ref, dir: +d, head, stops: pts.map(s => [s.lat, s.lng, s.name]) });
      const day = k => {
        const deps = trips.filter(t => (g.days.get(t.service_id) || {})[k]).map(t => g.tripStops.get(t.trip_id).dep).sort((a, b) => a - b);
        return deps.length ? { first: hhmm(deps[0]), last: hhmm(deps[deps.length - 1]), hw: deps.length >= 2 ? Math.round(median(gapsMin(deps))) : null, n: deps.length } : null;
      };
      schedules[ref].push({ dir: +d, head, wd: day('wd'), sat: day('sat'), sun: day('sun') });
      if (m.shape_id && g.shapes.has(m.shape_id)) paths.push(g.shapes.get(m.shape_id));
    }
    if (paths.length) geom[ref] = paths;
  });
  return { directory, graph, schedules, geom };
}

module.exports = { parseGtfs, railLines, lineTiming, busData, secs, hhmm, cleanName, KIND_COLOR, TYPE_KIND };
