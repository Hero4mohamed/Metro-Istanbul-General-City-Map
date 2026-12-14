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

/* V6.0.2c: a set of cities per raw file, chosen on the command line (default wave1b):
 *   node transit_data/fetch-city-rail.cjs v602c      then   node transit_data/process-city.cjs adana sakarya eskisehir
 * stopBox: every OSM tram stop point in that box (s,w,n,e), the pool a `stops:'near'` line takes its stops from (EsTram) */
const SETS = {
  wave1b: { cities: ['kayseri', 'samsun', 'bilecik'], out: 'rail-geom-wave1b.json' },
  v602c:  { cities: ['adana', 'sakarya', 'eskisehir'], out: 'rail-geom-v602c.json', stopBox: [39.70, 30.40, 39.85, 30.65],
            /* railBox: every OSM railway=rail way in that box (ADARAY's relation lacks its track at Mithatpaşa; process-city routes over these) */
            railBox: [40.70, 30.33, 40.79, 30.42] },
};
const SET = SETS[process.argv[2] || 'wave1b'];
if (!SET) { console.error('unknown set ' + process.argv[2] + ' (one of ' + Object.keys(SETS).join(', ') + ')'); process.exit(1); }
const CITIES = SET.cities;
const rels = CITIES.flatMap(c => CITY_LINES[c].map(l => l.rel));
/* V6.0.2a: plus the extra stops a line config names (a stop OSM maps but leaves out of the relation); V6.0.2c: and the OSM nodes
   an official stop list places its stops at */
const extra = CITIES.flatMap(c => CITY_LINES[c].flatMap(l => (l.extraStops || []).concat((Array.isArray(l.officialStops) ? l.officialStops : []).map(s => s.node).filter(Boolean))));
const q = '[out:json][timeout:240];(' + rels.map(r => 'relation(' + r + ');').join('') + ')->.r;.r out geom;node(r.r);out;' +
  (extra.length ? 'node(id:' + extra.join(',') + ');out;' : '') +
  (SET.stopBox ? '(node["railway"="tram_stop"](' + SET.stopBox.join(',') + ');node["public_transport"="stop_position"]["tram"="yes"](' + SET.stopBox.join(',') + '););out;' : '') +
  (SET.railBox ? 'way["railway"="rail"](' + SET.railBox.join(',') + ');out geom;' : '');
const out = path.join(__dirname, 'raw', SET.out);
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
