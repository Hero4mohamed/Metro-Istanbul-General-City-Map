'use strict';
/* V6.0 Wave 1b: the district (ilçe) centres of the cities added in Wave 1b, for the weather list (each city's districts cover the
 * whole province, as cities.json does for the six). OSM admin_level=6 relations, their centre, placed in a province with the
 * province map. Writes the `districts` of cities-feeds.json. curl + the overpass.cjs mirrors; exit 2 when every mirror is busy.
 *
 *   node transit_data/fetch-city-districts.cjs
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { MIRRORS, classifyReply } = require('./overpass.cjs');
const G = require('./province-geo.cjs');

const FILE = path.join(__dirname, 'cities-feeds.json');
const feeds = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const prov = JSON.parse(fs.readFileSync(path.join(__dirname, 'provinces.json'), 'utf8')).provinces;
const plates = Object.keys(feeds.cities).map(id => prov.find(p => p.slug === id).plate);
const q = '[out:json][timeout:180];area["ISO3166-2"~"^TR-(' + plates.join('|') + ')$"]->.a;rel(area.a)["boundary"="administrative"]["admin_level"="6"];out center tags;';
const qf = path.join(os.tmpdir(), 'tm-dist-' + process.pid + '.overpassql');
fs.writeFileSync(qf, q);
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
let json = null;
for (let round = 1; round <= 5 && !json; round++) {
  for (const m of MIRRORS) {
    let status = 0, body = '';
    try { body = execFileSync('curl.exe', ['-s', '-m', '200', '--compressed', '-A', 'TurkMaps-data-check/1.0', '--data-urlencode', 'data@' + qf, 'https://' + m.host + m.path], { encoding: 'utf8', maxBuffer: 32 << 20 }); status = 200; }
    catch (e) { status = 0; }
    const v = classifyReply(status, body);
    if (v.ok) { json = v.json; console.log(m.host + ' answered: ' + json.elements.length + ' districts'); break; }
    if (!v.transient) { console.error('Overpass refused the query: ' + v.reason); process.exit(1); }
  }
  if (!json && round < 5) sleep(30000 * round);
}
fs.rmSync(qf, { force: true });
if (!json) { console.error('out of reach: every Overpass mirror was busy. Nothing written.'); process.exit(2); }
const topo = JSON.parse(fs.readFileSync(path.join(__dirname, 'province-map.json'), 'utf8'));
for (const id of Object.keys(feeds.cities)) feeds.cities[id].districts = [];
for (const e of json.elements) {
  if (!e.center || !e.tags || !e.tags.name) continue;
  const slug = G.nearestProvince(topo, [e.center.lat, e.center.lon], 3);
  if (!feeds.cities[slug]) continue;
  feeds.cities[slug].districts.push([e.tags.name, Math.round(e.center.lat * 1e3) / 1e3, Math.round(e.center.lon * 1e3) / 1e3]);
}
for (const id of Object.keys(feeds.cities)) {
  feeds.cities[id].districts.sort((a, b) => a[0].localeCompare(b[0], 'tr'));
  console.log(id + ': ' + feeds.cities[id].districts.length + ' districts');
}
fs.writeFileSync(FILE, JSON.stringify(feeds, null, 1) + '\n');
