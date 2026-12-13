'use strict';
/* V6.0 Wave 2: nationwide OpenStreetMap lines (plan docs/superpowers/plans/2026-12-12-v6-0-wave-2.md). */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const H = require('../testkit/helpers.cjs');

const O = () => require('../osm-transit.cjs');

/* a small Overpass reply, as `out geom` (relations, way members with geometry, node members with lat/lon) + `out body` stop nodes */
let nid = 1000;
const nodes = [];
const stop = (lat, lon, name) => { const id = ++nid; nodes.push({ type: 'node', id, lat, lon, tags: name ? { name, highway: 'bus_stop' } : { highway: 'bus_stop' } }); return { type: 'node', ref: id, role: 'stop', lat, lon }; };
const way = pts => ({ type: 'way', ref: ++nid, role: '', geometry: pts.map(([lat, lon]) => ({ lat, lon })) });
let rid = 0;
const rel = (tags, members) => ({ type: 'relation', id: ++rid, tags: Object.assign({ type: 'route' }, tags), members });
/* Malatya-ish: 38.35, 38.31 */
const A = [38.350, 38.300], B = [38.350, 38.310], C = [38.350, 38.320], D = [38.360, 38.320];
const REPLY = () => {
  nodes.length = 0; nid = 1000; rid = 0;
  const els = [
    /* 1: bus 12, two ways joined end to end, 3 named stops */
    rel({ route: 'bus', ref: '12', name: 'Otobüs 12: Gar → Kampüs', from: 'Gar', to: 'Kampüs', operator: 'Malatya BB' },
      [stop(...A, 'Gar'), stop(...B, 'Orta'), stop(...C, 'Kampüs'), way([A, B]), way([B, C])]),
    /* 2: bus 12 the other way */
    rel({ route: 'bus', ref: '12', name: 'Otobüs 12: Kampüs → Gar', from: 'Kampüs', to: 'Gar', operator: 'Malatya BB' },
      [stop(...C, 'Kampüs'), stop(...B, 'Orta'), stop(...A, 'Gar'), way([C, B]), way([B, A])]),
    /* 3: a gap: two pieces that do not touch */
    rel({ route: 'bus', ref: '7', operator: 'Malatya BB' }, [stop(...A, 'Gar'), stop(...B, ''), stop(...D, 'Tepe'), way([A, B]), way([C, D])]),
    /* 4: a bus with two stops only: drawable, not routable */
    rel({ route: 'bus', ref: '9', operator: 'Malatya BB' }, [stop(...A, 'Gar'), stop(...C, 'Kampüs'), way([A, C])]),
    /* 5: abandoned */
    rel({ route: 'bus', ref: '5', 'disused:route': 'bus' }, [stop(...A, 'Gar'), stop(...B, 'Orta'), stop(...C, 'Kampüs'), way([A, C])]),
    /* 6: an intercity bus, over 80 km */
    rel({ route: 'bus', ref: '444', operator: 'X Turizm' }, [stop(...A, 'Gar'), stop(...B, 'Orta'), stop(39.2, 38.3, 'Uzak'), way([A, [39.2, 38.3]])]),
    /* 7: a trolleybus */
    rel({ route: 'trolleybus', ref: '80', name: 'Trambüs Hattı', operator: 'Malatya BB' }, [stop(...A, 'Maşti'), stop(...B, 'Orta'), stop(...C, 'Üniversite'), way([A, B, C])]),
    /* 8: a ferry to Girne: international */
    rel({ route: 'ferry', name: 'Taşucu - Girne' }, [stop(36.31, 33.89, 'Taşucu'), stop(35.34, 33.32, 'Girne'), way([[36.31, 33.89], [35.34, 33.32]])]),
    /* 9: a vehicle-only ferry */
    rel({ route: 'ferry', name: 'Araç feribotu', foot: 'no' }, [stop(40.15, 26.40, 'Çanakkale'), stop(40.20, 26.36, 'Kilitbahir'), way([[40.15, 26.40], [40.20, 26.36]])]),
    /* 10: a passenger ferry */
    rel({ route: 'ferry', name: 'Çanakkale - Eceabat', operator: 'GESTAŞ' }, [stop(40.15, 26.40, 'Çanakkale'), stop(40.18, 26.35, 'Eceabat'), way([[40.15, 26.40], [40.18, 26.35]])]),
    /* 11: an aerialway: left out, counted */
    rel({ route: 'aerialway', name: 'Teleferik' }, [way([A, B])]),
    /* 12: a dolmuş: counted, not drawn */
    rel({ route: 'share_taxi', ref: 'D1' }, [stop(...A, 'Gar'), stop(...B, 'Orta'), stop(...C, 'Kampüs'), way([A, C])]),
    /* 13: a tram from OSM: counted, not shipped (rail waits for the operator check) */
    rel({ route: 'tram', ref: 'T1' }, [stop(...A, 'Gar'), stop(...B, 'Orta'), stop(...C, 'Kampüs'), way([A, C])]),
    /* 14: a bus with no ref: cannot be listed */
    rel({ route: 'bus', name: 'Servis', operator: 'Fabrika' }, [stop(...A, 'Gar'), stop(...B, 'Orta'), stop(...C, 'Kampüs'), way([A, C])]),
    /* 15: a bus with a road shape but no stops mapped: a route line only (drawn, never planned on) */
    rel({ route: 'bus', ref: '33', from: 'Gar', to: 'Tepe', operator: 'Malatya BB' }, [way([A, B, D])]),
  ];
  return { elements: els.concat(nodes) };
};

test('osm: each relation is read and kept or dropped for a stated reason', () => {
  const r = O().readRelations(REPLY());
  const by = id => r.find(x => x.id === id);
  assert.strictEqual(by(1).keep, true);
  assert.deepStrictEqual(by(1).stops.map(s => s[2]), ['Gar', 'Orta', 'Kampüs']);
  assert.deepStrictEqual([by(5).drop, by(6).drop, by(8).drop, by(9).drop, by(11).drop, by(12).drop, by(13).drop, by(14).drop],
    ['inactive', 'intercity', 'international', 'vehicles only', 'cable car', 'dolmuş', 'rail: operator check', 'no ref']);
  assert.strictEqual(by(10).keep, true);
  assert.strictEqual(by(7).mode, 'trolleybus');
});

test('osm: ways joined end to end make one path; a gap makes two, never a jump', () => {
  const r = O().readRelations(REPLY());
  assert.deepStrictEqual(r.find(x => x.id === 1).paths, [[A, B, C]]);
  assert.deepStrictEqual(r.find(x => x.id === 3).paths, [[A, B], [C, D]]);
});

test('osm: a province\'s buses become the directory, graph and road shapes the app reads; ferries become lines', () => {
  const p = O().buildProvince(O().readRelations(REPLY()), 'malatya');
  assert.deepStrictEqual(p.bus.dir.map(d => d.ref), ['7', '9', '12', '33', '80']);
  const d33 = p.bus.dir.find(d => d.ref === '33');
  assert.deepStrictEqual([d33.lineOnly, d33.from, d33.to], [true, 'Gar', 'Tepe'], 'a route with no stops is a line only');
  assert.ok(!p.bus.graph.some(g => g.ref === '33'), 'and is never in the planner graph');
  assert.ok(p.bus.geom['33'].length, 'but its road shape is kept');
  const d12 = p.bus.dir.find(d => d.ref === '12');
  assert.deepStrictEqual([d12.from, d12.to, d12.op], ['Gar', 'Kampüs', 'Malatya BB']);
  assert.deepStrictEqual(p.bus.graph.filter(g => g.ref === '12').map(g => [g.dir, g.head, g.stops.length]), [[0, 'Kampüs', 3], [1, 'Gar', 3]]);
  assert.deepStrictEqual(p.bus.graph.find(g => g.ref === '7').stops[1], [38.35, 38.31, ''], 'an unnamed stop keeps no name');
  assert.ok(Array.isArray(p.bus.geom['12']) && p.bus.geom['12'].length >= 1);
  assert.strictEqual(p.bus.dir.find(d => d.ref === '80').desc, 'Trambüs Hattı');
  assert.deepStrictEqual(p.lines.map(l => [l.kind, l.stations.map(s => s.name)]), [['ferry', ['Çanakkale', 'Eceabat']]]);
  assert.strictEqual(p.lines[0].city, 'malatya');
});

test('osm: counts per mode, drawable and routable (directions of one ref count once)', () => {
  const p = O().buildProvince(O().readRelations(REPLY()), 'malatya');
  assert.deepStrictEqual(p.counts, { bus: 4, trolleybus: 1, ferry: 1, drawable: 6, routable: 4, dolmus: 1, cable: 1, railUnchecked: 1 });
});

test('osm: tier and routing mode follow the design table', () => {
  const { tierFor, modeFor } = O();
  const c = (drawable, routable) => ({ drawable, routable });
  assert.deepStrictEqual([tierFor(c(0, 0)), tierFor(c(3, 2)), tierFor(c(10, 9)), tierFor(c(3, 3), true)], [4, 3, 2, 1]);
  assert.strictEqual(tierFor({ drawable: 0, routable: 0, railUnchecked: 2 }), 4, 'V6.0.1: unchecked OSM rail is not shipped, so it does not lift the tier');
  assert.deepStrictEqual([modeFor(c(0, 0)), modeFor(c(2, 1)), modeFor(c(3, 2))], ['none', 'map_only', 'estimated']);
});

test('osm: a first way drawn backwards is turned round, not left as a jump', () => {
  const { stitch } = O();
  assert.deepStrictEqual(stitch([[B, A], [B, C]]), [[A, B, C]]);
  assert.deepStrictEqual(stitch([[B, A], [C, B]]), [[C, B, A]], 'the second way leads into the first: one path');
  assert.deepStrictEqual(stitch([[A, B], [B, C], [D, C]]), [[A, B, C, D]], 'a later way drawn backwards is reversed');
});

/* ---- Task 3: what the screen says in a province whose lines come from OpenStreetMap ---- */
const SRC = f => H.read('transit_data/src/' + f);
const NOTE = () => new Function(SRC('24c-province-search.js') + '\nreturn { provNoteFor, provNoteLine };')();
const NOTE2 = () => new Function(SRC('24c-province-search.js') + '\nreturn { provPoiList };')();
const EN = () => H.i18nValues().en;
const osmCity = (counts, mode) => ({ label: 'Malatya', osm: true, routingMode: mode, osmCounts: counts, has: { bus: counts.bus + counts.trolleybus > 0 },
  dataSource: { asOf: '2026-12-12', label: 'OpenStreetMap (ODbL)' } });
const CNT = (bus, trolleybus, ferry, routable) => ({ bus, trolleybus, ferry, drawable: bus + trolleybus + ferry, routable, dolmus: 0, cable: 0, railUnchecked: 0 });
test('labels: an OpenStreetMap province says how old the data is, whose it is, what exists and that times are estimates', () => {
  const N = NOTE(), n = N.provNoteFor(osmCity(CNT(3, 1, 0, 4), 'estimated'));
  assert.strictEqual(n.kind, 'osm');
  assert.strictEqual(N.provNoteLine(n, 'Malatya', EN(), 'en'),
    'Data as of 12 Dec 2026 · OpenStreetMap (ODbL). 3 bus lines · 1 trolleybus line. Mapped by the OpenStreetMap community; times are estimates.');
  assert.strictEqual(N.provNoteLine(N.provNoteFor(osmCity(CNT(0, 0, 1, 1), 'map_only')), 'Çanakkale', EN(), 'en'),
    'Data as of 12 Dec 2026 · OpenStreetMap (ODbL). 1 ferry line · No buses mapped. Trip planning is unavailable: stops are not yet mapped in OpenStreetMap.');
});
test('fares: a province whose fares were not checked says that, not that the operator publishes none', () => {
  const s = SRC('02-settings.js');
  assert.match(s, /function fareNoneText\(\)/);
  for (const f of ['14-alerts.js', '19-assistant.js']) assert.ok(!/t\(["']fareNone["']\)/.test(SRC(f)), f + ' still says fareNone directly');
  const V = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(V[l].fareUnchecked && V[l].fareUnchecked.includes('{p}'), l);
});
test('planner: in a map-only province a trip search says why it cannot plan, and plans nothing', () => {
  const s = SRC('14-alerts.js'), at = s.indexOf('function runRoute(){');
  assert.ok(at > 0);
  assert.match(s.slice(at, at + 300), /CITY\.routingMode === 'map_only'/);
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(H.i18nValues()[l].provMapOnly, l);
});
test('map: an OpenStreetMap province keeps its stations and terminals; its bus list says the routes are community-mapped', () => {
  assert.match(SRC('24e-province-shell.js'), /if \(!\(CITY\.shell \|\| CITY\.osm\)\) return;/);
  assert.match(SRC('16-intercity.js'), /city\.osm \? 'busOsmNoteProv' : 'busOsmNote'/);   // V6.0.2b: moved into busSourceNotes(city, …)
  assert.match(SRC('16-intercity.js'), /busSourceNotes\(CITY, t, lang\)/);
  assert.ok(!/no official open feed/i.test(EN().busOsmNoteProv), 'the province note must not claim no feed exists: not every portal was reachable');
});

/* ---- Task 4: the weekly refresh ---- */
test('refresh: the weekly job fetches every province, never processes a partial run, tests, and commits the OSM files and city files', () => {
  const y = H.read('.github/workflows/osm-transit.yml');
  assert.match(y, /cron:/);
  assert.match(y, /fetch-osm-transit\.cjs/); assert.match(y, /process-osm-transit\.cjs/); assert.match(y, /npm test/);
  assert.match(y, /"\$code" -eq 2/);
  assert.match(y, /transit_data\/osm /);
  assert.match(H.read('transit_data/fetch-osm-transit.cjs'), /process\.platform === 'win32' \? 'curl\.exe' : 'curl'/);
});

test('bus panel: a route line only draws its saved road shape and says its stops are not mapped (no Overpass look-up)', () => {
  const s = SRC('16-intercity.js');
  assert.match(s, /const baked = ref && BUS_DIR\.some\(d => d\.ref === ref && d\.lineOnly\) && BUS_GEOM && BUS_GEOM\[ref\];/);
  assert.ok(s.indexOf('const baked = ref && BUS_GEOM') < s.indexOf('relation(${id});out geom;'), 'before the Overpass fallback');
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(H.i18nValues()[l].routeLineOnly, l);
});

/* ferries mapped as a path with no piers (standalone route=ferry ways, or relations without stops): their two ends are named from
   the province's piers (province-pois.json), and a ferry whose ends do not both sit at a pier is left out (never a nameless line) */
test('osm: a ferry path with no piers takes its ends from the nearest piers, or is left out', () => {
  const piers = [{ name: 'Çanakkale İskelesi', lat: 40.1500, lng: 26.4000 }, { name: 'Eceabat İskelesi', lat: 40.1800, lng: 26.3500 }];
  const reply = { elements: [
    { type: 'way', id: 501, tags: { route: 'ferry', name: 'Çanakkale - Eceabat' }, geometry: [{ lat: 40.1502, lon: 26.4003 }, { lat: 40.165, lon: 26.375 }, { lat: 40.1799, lon: 26.3502 }] },
    { type: 'way', id: 502, tags: { route: 'ferry', name: 'Açık deniz' }, geometry: [{ lat: 40.30, lon: 26.10 }, { lat: 40.35, lon: 26.05 }] },
    { type: 'way', id: 503, tags: { route: 'ferry', name: 'Araç', foot: 'no' }, geometry: [{ lat: 40.1502, lon: 26.4003 }, { lat: 40.1799, lon: 26.3502 }] },
  ] };
  const r = O().readFerryWays(reply, piers);
  assert.deepStrictEqual(r.map(x => [x.id, x.keep, x.drop]), [['w501', true, null], ['w502', false, 'no piers'], ['w503', false, 'vehicles only']]);
  assert.deepStrictEqual(r[0].stops.map(s => s[2]), ['Çanakkale İskelesi', 'Eceabat İskelesi']);
  const p = O().buildProvince(r, 'canakkale');
  assert.deepStrictEqual(p.lines.map(l => [l.ref, l.stations.length]), [['Çanakkale - Eceabat', 2]]);
});

/* ---- Task 2: the shipped OpenStreetMap files ---- */
test('osm data: every province file has valid coordinates in Türkiye, non-empty shapes, unique bus names and stops on every graph row', () => {
  const fs = require('fs'), dir = path.join(__dirname, '..', 'osm');
  const files = fs.readdirSync(dir).filter(f => /^[a-z]+\.json$/.test(f));
  assert.ok(files.length >= 20, 'only ' + files.length + ' OSM provinces');
  const inTR = ([la, lo]) => la > 35.5 && la < 42.5 && lo > 25.5 && lo < 45;
  for (const f of files) {
    const o = H.json('osm/' + f), id = f.slice(0, -5);
    assert.strictEqual(o.slug, id);
    assert.match(o.fetchedAt, /^\d{4}-\d{2}-\d{2}$/, id);
    const refs = o.bus.dir.map(d => d.ref);
    assert.deepStrictEqual(refs.filter((r, i) => refs.indexOf(r) !== i), [], id + ': two bus lines share a name');
    for (const g of o.bus.graph) { assert.ok(refs.includes(g.ref), id + ': graph row with no directory row ' + g.ref); assert.ok(g.stops.length >= 2, id + ' ' + g.ref); for (const s of g.stops) assert.ok(inTR(s), id + ' ' + g.ref); }
    for (const [ref, chains] of Object.entries(o.bus.geom)) for (const c of chains) { assert.ok(c.length >= 2, id + ' ' + ref); for (const p of c) assert.ok(inTR(p), id + ' ' + ref); }
    for (const d of o.bus.dir.filter(x => x.lineOnly)) assert.ok((o.bus.geom[d.ref] || []).length, id + ': a route line only with no shape ' + d.ref);
    for (const l of o.lines) { assert.strictEqual(l.kind, 'ferry'); assert.ok(l.stations.length >= 2 && l.stations.every(s => s.name), id + ': a ferry with a nameless end'); }
  }
});

/* ---- final review fixes (12 Dec 2026) ---- */
test('review: the saved-shape "route line only" view is only for a row OSM marks lineOnly (İstanbul\'s 29T keeps its own fallback)', () => {
  const s = SRC('16-intercity.js');
  assert.match(s, /const baked = ref && BUS_DIR\.some\(d => d\.ref === ref && d\.lineOnly\) && BUS_GEOM && BUS_GEOM\[ref\];/);
});
test('review: a ferry stub, or one whose piers do not match its own name, is left out', () => {
  const piers = [{ name: 'İDO Bandırma İskelesi', lat: 40.3540, lng: 27.9700 }, { name: 'BADO Bandırma Terminali', lat: 40.3560, lng: 27.9730 },
    { name: 'Esenköy İskelesi', lat: 40.6300, lng: 29.2500 }, { name: 'Turyol İskelesi', lat: 40.6600, lng: 29.2900 }];
  const reply = { elements: [
    { type: 'way', id: 601, tags: { route: 'ferry', name: 'Yenikapı - Bandırma' }, geometry: [{ lat: 40.3541, lon: 27.9701 }, { lat: 40.3559, lon: 27.9729 }] },
    { type: 'way', id: 602, tags: { route: 'ferry', name: 'Kadıköy - Karaköy' }, geometry: [{ lat: 40.6301, lon: 29.2501 }, { lat: 40.645, lon: 29.27 }, { lat: 40.6599, lon: 29.2899 }] },
    { type: 'way', id: 603, tags: { route: 'ferry', railway: 'ferry', name: 'Tatvan - Van' }, geometry: [{ lat: 40.6301, lon: 29.2501 }, { lat: 40.6599, lon: 29.2899 }] },
  ] };
  assert.deepStrictEqual(O().readFerryWays(reply, piers).map(x => [x.id, x.drop]), [['w601', 'too short'], ['w602', 'piers do not match'], ['w603', 'train ferry']]);
});
test('review: a stop position with no name takes the name of the platform mapped right after it', () => {
  const S = [38.35, 38.30], P = [38.3501, 38.3001], T = [38.36, 38.32], U = [38.37, 38.33];
  const reply = { elements: [
    { type: 'relation', id: 9001, tags: { type: 'route', route: 'bus', ref: '44', operator: 'Op' }, members: [
      { type: 'node', ref: 1, role: 'stop', lat: S[0], lon: S[1] }, { type: 'node', ref: 2, role: 'platform', lat: P[0], lon: P[1] },
      { type: 'node', ref: 3, role: 'stop', lat: T[0], lon: T[1] }, { type: 'node', ref: 4, role: 'stop', lat: U[0], lon: U[1] },
      { type: 'way', ref: 5, role: '', geometry: [S, T, U].map(([lat, lon]) => ({ lat, lon })) }] },
    { type: 'node', id: 1, lat: S[0], lon: S[1], tags: { public_transport: 'stop_position' } },
    { type: 'node', id: 2, lat: P[0], lon: P[1], tags: { name: 'Çarşı', highway: 'bus_stop' } },
    { type: 'node', id: 3, lat: T[0], lon: T[1], tags: { name: 'Tepe' } }, { type: 'node', id: 4, lat: U[0], lon: U[1], tags: {} }] };
  assert.deepStrictEqual(O().readRelations(reply)[0].stops.map(s => s[2]), ['Çarşı', 'Tepe', '']);
  assert.match(SRC('07-routing.js'), /CITY\.osm\) \? t\('busStopUnnamed'\) : line\.ref\+' durağı'/, 'an unnamed stop shows the translated "Stop", not a made-up Turkish name');
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(H.i18nValues()[l].busStopUnnamed, l);
});
test('review: the Adventure planner does not plan in a map-only province either', () => {
  const s = SRC('14-alerts.js'), at = s.indexOf('function planAdventure(){');
  assert.match(s.slice(at, at + 400), /CITY\.routingMode === 'map_only'/);
});
test('review: an OpenStreetMap province draws its stations, airports, piers and terminals', () => {
  const list = NOTE2().provPoiList({ osm: true, pois: { rail: [{ name: 'Gar', lat: 38.3, lng: 38.3 }], piers: [], terminals: [] }, airports: [] });
  assert.deepStrictEqual(list.map(p => p.kind), ['rail']);
});
test('review: a bus mapped as one round trip is measured one way (Gönen–Bandırma, 44 km, is a city bus)', () => {
  const far = [38.35, 38.80];   // about 44 km east of A
  const reply = { elements: [
    { type: 'relation', id: 9101, tags: { type: 'route', route: 'bus', ref: '121', operator: 'Op' }, members: [
      { type: 'node', ref: 11, role: 'stop', lat: A[0], lon: A[1] }, { type: 'node', ref: 12, role: 'stop', lat: far[0], lon: far[1] }, { type: 'node', ref: 13, role: 'stop', lat: A[0] + 0.001, lon: A[1] },
      { type: 'way', ref: 14, role: '', geometry: [A, far, A].map(([lat, lon]) => ({ lat, lon })) }] },
    { type: 'node', id: 11, lat: A[0], lon: A[1], tags: { name: 'Gönen' } }, { type: 'node', id: 12, lat: far[0], lon: far[1], tags: { name: 'Bandırma' } }, { type: 'node', id: 13, lat: A[0] + 0.001, lon: A[1], tags: { name: 'Gönen Otogar' } }] };
  assert.strictEqual(O().readRelations(reply)[0].keep, true);
});
test('review: a line run by an operator with no name is named by its ends, never "?"', () => {
  const rec = (id, op, from, to) => ({ id, mode: 'bus', ref: '9/C', name: '', from, to, operator: op, stops: [[38.35, 38.3, from], [38.36, 38.31, 'x'], [38.37, 38.32, to]], paths: [[[38.35, 38.3], [38.37, 38.32]]], keep: true, drop: null });
  const p = O().buildProvince([rec(1, 'Batman BB', 'Gar', 'Tepe'), rec(2, '', 'Petrol', 'Kampüs')], 'batman');
  assert.deepStrictEqual(p.bus.dir.map(d => d.ref).sort(), ['9/C (Petrol – Kampüs)', 'Batman 9/C']);
});
test('review: a domestic pier whose name contains a foreign place word is not "international"; only route names are checked', () => {
  const piers = [{ name: 'Kıbrıs Şehitleri İskelesi', lat: 40.1500, lng: 26.4000 }, { name: 'Eceabat İskelesi', lat: 40.1800, lng: 26.3500 }];
  const reply = { elements: [{ type: 'way', id: 701, tags: { route: 'ferry', name: 'Kıbrıs Şehitleri - Eceabat' }, geometry: [{ lat: 40.1502, lon: 26.4003 }, { lat: 40.1799, lon: 26.3502 }] }] };
  const r = O().readFerryWays(reply, piers);
  assert.deepStrictEqual([r[0].keep, r[0].drop], [true, null]);
});
test('review: the weekly fetch treats a province that suddenly has no routes as out of reach, not as data', () => {
  const { suspicious } = require('../fetch-osm-transit.cjs');
  assert.strictEqual(suspicious({ counts: { drawable: 15 } }, 0), true);
  assert.strictEqual(suspicious({ counts: { drawable: 15 } }, 27), false);
  assert.strictEqual(suspicious({ counts: { drawable: 0 } }, 0), false);
  assert.strictEqual(suspicious(undefined, 0), false);
});
test('review: a ferry name written without spaces ("Eskihisar-Narlı") is checked against its piers too', () => {
  const piers = [{ name: 'Eskihisar İskelesi', lat: 40.7700, lng: 29.4300 }, { name: 'Negmar Tavşanlı Feribot Terminali', lat: 40.7000, lng: 29.4000 }];
  const reply = { elements: [{ type: 'way', id: 801, tags: { route: 'ferry', name: 'Eskihisar-Narlı' }, geometry: [{ lat: 40.7701, lon: 29.4301 }, { lat: 40.7001, lon: 29.4001 }] }] };
  assert.strictEqual(O().readFerryWays(reply, piers)[0].drop, 'piers do not match');
});
