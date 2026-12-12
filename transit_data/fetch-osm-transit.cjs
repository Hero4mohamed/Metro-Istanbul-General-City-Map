'use strict';
/* V6.0 Wave 2: the public-transport route relations OpenStreetMap has for every province that has no lines of its own yet (not the
 * six cities, not the Wave 1b cities of cities-feeds.json). One Overpass query per province (its ISO 3166-2 area), through the
 * mirrors of overpass.cjs; each reply goes to transit_data/raw/osm-<plate>.json (git-ignored) for process-osm-transit.cjs.
 *
 *   node transit_data/fetch-osm-transit.cjs [--resume] [plate ...]
 *     --resume   skip a province whose raw file is already there (a long local run that was stopped)
 *
 * Exit 2: some province could not be fetched after retries (every mirror busy or out of reach). Nothing is processed from a
 * partial run: the weekly job then keeps the last good files.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { MIRRORS, classifyReply } = require('./overpass.cjs');

const DIR = __dirname, RAW = path.join(DIR, 'raw');
const CURL = process.platform === 'win32' ? 'curl.exe' : 'curl';
const UA = 'TurkMaps-data-check/1.0';
const ROUTES = 'bus|trolleybus|tram|light_rail|subway|monorail|ferry|share_taxi|minibus|aerialway';
const query = plate => '[out:json][timeout:300];area["ISO3166-2"="TR-' + plate + '"]->.a;' +
  'rel(area.a)["type"="route"]["route"~"^(' + ROUTES + ')$"]->.r;.r out geom;node(r.r);out body;';
const FERRY_WAYS = '[out:json][timeout:300];area["ISO3166-1"="TR"][admin_level=2]->.tr;way(area.tr)["route"="ferry"];out geom tags;';
/* a province that had lines last run and now answers with no route at all: a wrong or empty answer (an area the mirror did not
   find), not news; treated as out of reach so the weekly job keeps the last good files */
const suspicious = (prev, relations) => !!(prev && prev.counts && prev.counts.drawable > 0 && relations === 0);
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/* the provinces to fetch: every one that is not a full city already */
function targets() {
  const reg = JSON.parse(fs.readFileSync(path.join(DIR, 'provinces.json'), 'utf8')).provinces;
  const six = Object.keys(JSON.parse(fs.readFileSync(path.join(DIR, 'cities.json'), 'utf8')));
  const feeds = Object.keys(JSON.parse(fs.readFileSync(path.join(DIR, 'cities-feeds.json'), 'utf8')).cities);
  return reg.filter(p => !six.includes(p.slug) && !feeds.includes(p.slug));
}

function ask(plate, q) {
  const qf = path.join(os.tmpdir(), 'tm-osm-' + process.pid + '.overpassql');
  fs.writeFileSync(qf, q || query(plate));
  try {
    for (let round = 1; round <= 4; round++) {
      for (const m of MIRRORS) {
        let status = 0, body = '';
        try {
          const out = execFileSync(CURL, ['-s', '-m', '320', '--compressed', '-A', UA, '-w', '\n%{http_code}', '--data-urlencode', 'data@' + qf, 'https://' + m.host + m.path],
            { encoding: 'utf8', maxBuffer: 512 << 20 });
          const at = out.lastIndexOf('\n'); body = out.slice(0, at); status = +out.slice(at + 1);
        } catch (e) { status = 0; }
        const v = classifyReply(status, body);
        if (v.ok) return { json: v.json, host: m.host };
        if (!v.transient) throw new Error((plate ? 'TR-' + plate : 'ferry ways') + ': Overpass refused the query: ' + v.reason);
      }
      if (round < 4) sleep(20000 * round);
    }
    return null;
  } finally { fs.rmSync(qf, { force: true }); }
}

function main() {
  const args = process.argv.slice(2), resume = args.includes('--resume'), only = args.filter(a => /^\d\d$/.test(a));
  fs.mkdirSync(RAW, { recursive: true });
  const list = targets().filter(p => !only.length || only.includes(p.plate));
  const failed = [];
  const sumFile = path.join(DIR, 'osm-summary.json'), prevSum = fs.existsSync(sumFile) ? JSON.parse(fs.readFileSync(sumFile, 'utf8')) : {};
  for (const p of list) {
    const file = path.join(RAW, 'osm-' + p.plate + '.json');
    if (resume && fs.existsSync(file)) continue;
    const r = ask(p.plate);
    if (!r) { failed.push(p.plate + ' ' + p.slug); console.error('TR-' + p.plate + ' ' + p.slug + ': out of reach'); continue; }
    const rels = r.json.elements.filter(e => e.type === 'relation').length;
    if (suspicious(prevSum[p.slug], rels)) { failed.push(p.plate + ' ' + p.slug + ' (empty answer)'); console.error('TR-' + p.plate + ' ' + p.slug + ': no routes this time, ' + prevSum[p.slug].counts.drawable + ' last time: not trusted'); continue; }
    fs.writeFileSync(file, JSON.stringify({ plate: p.plate, slug: p.slug, fetchedAt: new Date().toISOString(), host: r.host, elements: r.json.elements }));
    console.log('TR-' + p.plate + ' ' + p.slug + ': ' + rels + ' route relations');
    sleep(1500);
  }
  /* standalone ferry ways, for all of Türkiye in one query (design section 6) */
  const fw = path.join(RAW, 'osm-ferry-ways.json');
  if (!(resume && fs.existsSync(fw)) && !only.length) {
    const r = ask(null, FERRY_WAYS);
    if (!r) failed.push('ferry ways');
    else { fs.writeFileSync(fw, JSON.stringify({ fetchedAt: new Date().toISOString(), host: r.host, elements: r.json.elements })); console.log('ferry ways: ' + r.json.elements.length); }
  }
  if (failed.length) { console.error('out of reach: ' + failed.join(', ') + '. Nothing to process from a partial run.'); process.exit(2); }
}
if (require.main === module) main();
module.exports = { query, targets, ROUTES, suspicious };
