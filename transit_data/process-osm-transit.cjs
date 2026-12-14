'use strict';
/* V6.0 Wave 2: raw/osm-<plate>.json (fetch-osm-transit.cjs) → one transit_data/osm/<slug>.json per province with lines, and
 * osm-summary.json (every fetched province's counts, tier and routing mode). build.cjs turns a province with a file into a full city.
 *
 * A route crossing a border is fetched twice (it touches both provinces' areas); it is kept once, in the province holding most of
 * its stops, and only if that province is one of the fetched ones (a route that is mostly İstanbul's stays İstanbul's business).
 *
 *   node transit_data/process-osm-transit.cjs
 */
const fs = require('fs');
const path = require('path');
const O = require('./osm-transit.cjs');
const G = require('./province-geo.cjs');

const DIR = __dirname, RAW = path.join(DIR, 'raw'), OUT = path.join(DIR, 'osm');

function main() {
  const files = fs.readdirSync(RAW).filter(f => /^osm-\d\d\.json$/.test(f)).sort();
  if (!files.length) { console.error('no raw/osm-<plate>.json: run fetch-osm-transit.cjs first'); process.exit(1); }
  const topo = JSON.parse(fs.readFileSync(path.join(DIR, 'province-map.json'), 'utf8'));
  const fetched = new Map(), recs = new Map();
  /* every named pier in Türkiye, to name the ends of a ferry mapped without its piers */
  const piers = Object.values(JSON.parse(fs.readFileSync(path.join(DIR, 'province-pois.json'), 'utf8')).provinces).flatMap(p => p.piers || []);
  for (const f of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
    fetched.set(raw.slug, raw.fetchedAt);
    for (const r of O.readRelations(raw, { piers })) if (!recs.has(r.id)) recs.set(r.id, r);
  }
  const fw = path.join(RAW, 'osm-ferry-ways.json');
  if (!fs.existsSync(fw)) { console.error('no raw/osm-ferry-ways.json: run fetch-osm-transit.cjs first'); process.exit(1); }
  for (const r of O.readFerryWays(JSON.parse(fs.readFileSync(fw, 'utf8')), piers)) recs.set(r.id, r);
  /* the province of a route: where most of its stops are (its path's points when it has none) */
  const home = r => {
    const pts = r.stops.length ? r.stops : r.paths.flat().filter((_, i) => i % 10 === 0);
    const n = new Map();
    for (const p of pts) { const s = G.provinceAt(topo, [p[0], p[1]]) || G.nearestProvince(topo, [p[0], p[1]], 5); if (s) n.set(s, (n.get(s) || 0) + 1); }
    let best = null, bn = 0;
    for (const [s, c] of n) if (c > bn || (c === bn && fetched.has(s) && !fetched.has(best))) { best = s; bn = c; }   // a tie (a two-pier ferry) goes to the fetched province
    return best;
  };
  const per = new Map();
  for (const r of recs.values()) { const s = home(r); if (!s || !fetched.has(s)) continue; if (!per.has(s)) per.set(s, []); per.get(s).push(r); }

  fs.mkdirSync(OUT, { recursive: true });
  const summary = {}, keep = new Set();
  for (const [slug, fetchedAt] of [...fetched].sort()) {
    const p = O.buildProvince(per.get(slug) || [], slug);
    const tier = O.tierFor(p.counts), routingMode = O.modeFor(p.counts);
    summary[slug] = { fetchedAt: fetchedAt.slice(0, 10), counts: p.counts, tier, routingMode };
    if (p.counts.drawable >= 1) {
      fs.writeFileSync(path.join(OUT, slug + '.json'), JSON.stringify({ slug, fetchedAt: fetchedAt.slice(0, 10), counts: p.counts, routingMode, lines: p.lines, bus: p.bus }));
      keep.add(slug + '.json');
      console.log(slug + ': ' + p.bus.dir.length + ' bus lines, ' + p.lines.length + ' ferries; ' + routingMode + ', tier ' + tier);
    }
  }
  for (const f of fs.readdirSync(OUT)) if (!keep.has(f)) fs.rmSync(path.join(OUT, f));   // a province that lost its lines
  fs.writeFileSync(path.join(DIR, 'osm-summary.json'), JSON.stringify(summary, null, 1) + '\n');
  /* the registry follows the counts (tier for the picker's coverage dot, routingMode for the planner) */
  const pf = path.join(DIR, 'provinces.json'), reg = JSON.parse(fs.readFileSync(pf, 'utf8'));
  applySummary(reg, summary, Object.keys(require('./rail-provinces.cjs').RAIL_PROV));
  fs.writeFileSync(pf, JSON.stringify(reg, null, 1) + '\n');
  const n = Object.values(summary);
  console.log(keep.size + ' of ' + n.length + ' provinces have lines; ' + n.filter(s => s.routingMode === 'estimated').length + ' plan trips, ' +
    n.filter(s => s.routingMode === 'map_only').length + ' map only');
}
/* the registry follows the OSM counts, except that a province with verified rail (rail-provinces.cjs) stays plannable: its
   rail can be planned on whatever its buses allow (V6.0.2c) */
function applySummary(reg, summary, railSlugs) {
  for (const r of reg.provinces) if (summary[r.slug]) {
    r.tier = summary[r.slug].tier; r.routingMode = summary[r.slug].routingMode;
    if (railSlugs.includes(r.slug)) { r.tier = Math.min(r.tier, 2); r.routingMode = 'estimated'; }
  }
  return reg;
}
if (require.main === module) main();
module.exports = { applySummary };
