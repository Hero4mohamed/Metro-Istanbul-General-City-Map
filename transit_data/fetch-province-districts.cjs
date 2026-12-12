'use strict';
/* V6.0 Wave 2: the district (ilçe) centres of every province, for the weather list of the provinces that become full cities from
 * OpenStreetMap. One Overpass query for all of Türkiye (admin_level=6, their centres), each placed in a province with the province
 * map. Writes transit_data/province-districts.json. Exit 2 when every mirror is busy.
 *
 *   node transit_data/fetch-province-districts.cjs
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { MIRRORS, classifyReply } = require('./overpass.cjs');
const G = require('./province-geo.cjs');

const CURL = process.platform === 'win32' ? 'curl.exe' : 'curl';
const Q = '[out:json][timeout:300];area["ISO3166-1"="TR"][admin_level=2]->.tr;rel(area.tr)["boundary"="administrative"]["admin_level"="6"];out center tags;';
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function main() {
  const qf = path.join(os.tmpdir(), 'tm-pdist-' + process.pid + '.overpassql');
  fs.writeFileSync(qf, Q);
  let json = null;
  for (let round = 1; round <= 4 && !json; round++) {
    for (const m of MIRRORS) {
      let status = 0, body = '';
      try {
        const out = execFileSync(CURL, ['-s', '-m', '320', '--compressed', '-A', 'TurkMaps-data-check/1.0', '-w', '\n%{http_code}', '--data-urlencode', 'data@' + qf, 'https://' + m.host + m.path], { encoding: 'utf8', maxBuffer: 64 << 20 });
        const at = out.lastIndexOf('\n'); body = out.slice(0, at); status = +out.slice(at + 1);
      } catch (e) { status = 0; }
      const v = classifyReply(status, body);
      if (v.ok) { json = v.json; break; }
      if (!v.transient) { console.error('Overpass refused the query: ' + v.reason); process.exit(1); }
    }
    if (!json && round < 4) sleep(30000 * round);
  }
  fs.rmSync(qf, { force: true });
  if (!json) { console.error('out of reach: every Overpass mirror was busy. Nothing written.'); process.exit(2); }
  const topo = JSON.parse(fs.readFileSync(path.join(__dirname, 'province-map.json'), 'utf8'));
  const out = {};
  for (const e of json.elements) {
    if (!e.center || !e.tags || !e.tags.name) continue;
    const ll = [e.center.lat, e.center.lon];
    const slug = G.provinceAt(topo, ll) || G.nearestProvince(topo, ll, 3);
    if (!slug) continue;
    (out[slug] = out[slug] || []).push([e.tags.name, Math.round(ll[0] * 1e3) / 1e3, Math.round(ll[1] * 1e3) / 1e3]);
  }
  for (const s of Object.keys(out)) out[s].sort((a, b) => a[0].localeCompare(b[0], 'tr'));
  const sorted = Object.fromEntries(Object.keys(out).sort().map(k => [k, out[k]]));
  fs.writeFileSync(path.join(__dirname, 'province-districts.json'), JSON.stringify({
    source: 'OpenStreetMap contributors (ODbL): admin_level=6 district centres, placed in provinces with province-map.json',
    fetched: new Date().toISOString().slice(0, 10), provinces: sorted }, null, 1) + '\n');
  console.log(Object.keys(sorted).length + ' provinces, ' + json.elements.length + ' districts');
}
if (require.main === module) main();
