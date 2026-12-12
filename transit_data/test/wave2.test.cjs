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
  assert.deepStrictEqual(p.bus.dir.map(d => d.ref), ['7', '9', '12', '80']);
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
  assert.deepStrictEqual(p.counts, { bus: 3, trolleybus: 1, ferry: 1, drawable: 5, routable: 4, dolmus: 1, cable: 1, railUnchecked: 1 });
});

test('osm: tier and routing mode follow the design table', () => {
  const { tierFor, modeFor } = O();
  const c = (drawable, routable) => ({ drawable, routable });
  assert.deepStrictEqual([tierFor(c(0, 0)), tierFor(c(3, 2)), tierFor(c(10, 9)), tierFor(c(3, 3), true)], [4, 3, 2, 1]);
  assert.deepStrictEqual([modeFor(c(0, 0)), modeFor(c(2, 1)), modeFor(c(3, 2))], ['none', 'map_only', 'estimated']);
});

test('osm: a first way drawn backwards is turned round, not left as a jump', () => {
  const { stitch } = O();
  assert.deepStrictEqual(stitch([[B, A], [B, C]]), [[A, B, C]]);
  assert.deepStrictEqual(stitch([[B, A], [C, B]]), [[C, B, A]], 'the second way leads into the first: one path');
  assert.deepStrictEqual(stitch([[A, B], [B, C], [D, C]]), [[A, B, C, D]], 'a later way drawn backwards is reversed');
});
