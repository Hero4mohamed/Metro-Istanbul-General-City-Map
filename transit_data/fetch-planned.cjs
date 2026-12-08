/* Fetch every railway that OpenStreetMap records as UNDER CONSTRUCTION or PROPOSED, per city.
 *
 *   node transit_data/fetch-planned.cjs [city ...]      (default: every city in cities.json)
 *
 * Writes transit_data/planned-osm-<city>.json (gitignored, like the other raw dumps — re-fetch,
 * never commit). process-planned.cjs turns those, plus the curated planned-registry.json, into
 * planned-lines.json.
 *
 * WHY OSM IS THE GEOMETRY SOURCE
 * The previous pipeline asked Overpass for seven hand-picked route RELATIONS and typed ten more
 * lines in by hand as 3-point polylines. But the people who map this city record planned and
 * in-construction rail as plain ways — tagged `railway=construction|proposed` plus
 * `construction:railway=subway` / `proposed:railway=…` — with no relation around them, so a
 * relation query never sees them. Querying the ways directly finds 889 of them in İstanbul alone,
 * with real alignments (5-30 vertices per km, bending the way a designed tunnel bends), official
 * project names, tunnel depth, and the stations as tagged nodes on the line. That replaced a
 * hand-typed straight segment of up to 9 km with the surveyed route.
 *
 * What is NOT queried, deliberately: `rail` mainline projects (TCDD high-speed, freight bypasses)
 * stay out of the urban Vision tab — they belong to Intercity — and depots, crossovers and
 * sidings are filtered later, not here, so the raw file stays a faithful copy of what OSM says.
 *
 * Be a polite client: one query per city, a descriptive User-Agent, a pause between cities, and a
 * mirror fallback (overpass.cjs: three mirrors, rounds with back-off). Overpass is a free public service.
 *
 * EXIT CODE
 *   0  every city fetched
 *   2  only "Overpass out of reach" failures (busy mirrors, timeouts): the workflow makes that a warning and stops
 *      before processing, so no city's lines are dropped and nothing is committed
 *   1  anything else (an unknown city, a query Overpass cannot parse, a crash): the job fails and emails
 */
const fs = require('fs');
const path = require('path');
const { askOverpass } = require('./overpass.cjs');
const { exitCodeFor, isOutOfReach } = require('./source-reach.cjs');

const DIR = __dirname;
const UA = 'istanbul-rail-network/1.0 (planned-lines refresh; https://github.com/Hero4mohamed/Metro-Istanbul-General-City-Map)';
/* Six cities answer in about five minutes on a good day. Past this budget (busy mirrors, long waits) the run stops
   asking and ends as "out of reach" instead of running into the job's six-hour limit. */
const BUDGET_MS = (+process.env.OVERPASS_BUDGET_MIN || 200) * 60000;

function query(b) {
  const bb = `${b.s},${b.w},${b.n},${b.e}`;
  return `[out:json][timeout:240];
(
  way["railway"~"^(construction|proposed)$"](${bb});
  way["construction:railway"](${bb});
  way["proposed:railway"](${bb});
)->.w;
.w out body geom;
(
  node(w.w)[~"^(name|railway|public_transport|station|proposed|construction|proposed:railway|construction:railway)$"~"."];
  node["railway"~"^(proposed|construction)$"](${bb});
  node["proposed:railway"](${bb});
  node["construction:railway"](${bb});
);
out body;`;
}

/* The query is light (16 ways for Antalya, ~930 for İstanbul; a city answers in under a minute), so it is not split
   into sub-boxes. The failures of Nov-Dec 2026 were busy servers — a different city each week, and on 7 Dec an XML
   "error" answer within seconds for Ankara and Antalya while the far bigger İstanbul query succeeded — which the shared
   client now retries across the three mirrors. */
function fetchCity(box, deadline) {
  return askOverpass(query(box), { ua: UA, timeoutMs: 280000, deadline, log: m => console.log(m) });
}

(async () => {
  const cities = JSON.parse(fs.readFileSync(path.join(DIR, 'cities.json'), 'utf8'));
  const want = process.argv.slice(2);
  const list = want.length ? want : Object.keys(cities);
  const failures = [];
  const deadline = Date.now() + BUDGET_MS;
  for (const city of list) {
    if (!cities[city]) { console.error('unknown city: ' + city); failures.push(new Error('unknown city: ' + city)); continue; }
    console.log(city.padEnd(10) + 'asking Overpass…');
    try {
      const j = await fetchCity(cities[city].box, deadline);
      const ways = j.elements.filter(e => e.type === 'way').length, nodes = j.elements.length - ways;
      /* keep the server's own timestamp: it is what makes "when was this true" answerable later */
      const out = { fetched: new Date().toISOString(), osmBase: j.osm3s && j.osm3s.timestamp_osm_base || null,
                    city, box: cities[city].box, elements: j.elements };
      fs.writeFileSync(path.join(DIR, 'planned-osm-' + city + '.json'), JSON.stringify(out));
      console.log(city.padEnd(10) + ways + ' ways, ' + nodes + ' nodes  (OSM data as of ' + (out.osmBase || '?') + ')');
    } catch (e) {
      failures.push(e);
      console.log(city.padEnd(10) + 'FAILED' + (isOutOfReach(e) ? ' (Overpass out of reach)' : '') + ' — ' + e.message);
    }
    await new Promise(res => setTimeout(res, 4000));  // pause between cities
  }
  const code = exitCodeFor(failures);
  if (code === 2) console.error(failures.length + ' city fetch(es) could not reach Overpass; existing files were left untouched.');
  else if (code) console.error(failures.length + ' city fetch(es) failed; existing files were left untouched.');
  process.exitCode = code;
})().catch(e => { console.error(e); process.exitCode = 1; });
