'use strict';
/* V6.0 Wave 1b: the OSM geometry of the Wave 1b cities' urban rail (the relations listed in process-city.cjs CITY_LINES).
 *
 *   node transit_data/fetch-city-rail.cjs            then   node transit_data/process-city.cjs kayseri samsun bilecik
 *
 * Writes transit_data/raw/rail-geom-wave1b.json (raw Overpass `out geom` + the stop nodes; git-ignored). curl, not fetch (this PC
 * re-signs HTTPS); the three mirrors of overpass.cjs, each answer checked by its classifyReply. Exit 2: every mirror was busy.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { MIRRORS, classifyReply } = require('./overpass.cjs');
const { CITY_LINES } = require('./process-city.cjs');

/* Eskişehir and Adana are in CITY_LINES but not fetched or shipped in Wave 1b: see process-city.cjs */
const CITIES = ['kayseri', 'samsun', 'bilecik'];
const rels = CITIES.flatMap(c => CITY_LINES[c].map(l => l.rel));
/* V6.0.2a: plus the extra stops a line config names (a stop OSM maps but leaves out of the relation) */
const extra = CITIES.flatMap(c => CITY_LINES[c].flatMap(l => l.extraStops || []));
const q = '[out:json][timeout:240];(' + rels.map(r => 'relation(' + r + ');').join('') + ')->.r;.r out geom;node(r.r);out;' +
  (extra.length ? 'node(id:' + extra.join(',') + ');out;' : '');
const out = path.join(__dirname, 'raw', 'rail-geom-wave1b.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
const qf = path.join(os.tmpdir(), 'tm-rail-' + process.pid + '.overpassql');
fs.writeFileSync(qf, q);
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
for (let round = 1; round <= 4; round++) {
  for (const m of MIRRORS) {
    let status = 0, body = '';
    try {
      status = +execFileSync('curl.exe', ['-s', '-m', '300', '--compressed', '-A', 'TurkMaps-data-check/1.0', '--data-urlencode', 'data@' + qf,
        '-o', out + '.part', '-w', '%{http_code}', 'https://' + m.host + m.path], { encoding: 'utf8' }).trim();
      body = fs.readFileSync(out + '.part', 'utf8');
    } catch (e) { status = 0; }
    const v = classifyReply(status, body);
    if (v.ok) {
      fs.renameSync(out + '.part', out); fs.rmSync(qf, { force: true });
      console.log(m.host + ': ' + v.json.elements.filter(e => e.type === 'relation').length + ' of ' + rels.length + ' relations, ' + v.json.elements.filter(e => e.type === 'node').length + ' stop nodes');
      process.exit(0);
    }
    if (!v.transient) { console.error('Overpass refused the query: ' + v.reason); process.exit(1); }
  }
  if (round < 4) sleep(30000 * round);
}
fs.rmSync(qf, { force: true }); fs.rmSync(out + '.part', { force: true });
console.error('out of reach: every Overpass mirror was busy. Nothing written.');
process.exit(2);
