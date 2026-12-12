'use strict';
/* V6.0 Wave 1b: a city's own GTFS feed, from its open-data portal (CKAN).
 *
 *   node transit_data/fetch-city-gtfs.cjs konya|gaziantep
 *
 * Asks the portal for the dataset, takes its newest ZIP, unzips it into transit_data/raw/gtfs-<city>/ (git-ignored) and writes
 * raw/gtfs-<city>/meta.json = { city, url, publishedAt, licence, dataset, fetchedAt }. publishedAt is the PORTAL's upload date:
 * both feeds carry placeholder calendars (Konya 2021–2030, Gaziantep 2017–2100), so calendar.txt says nothing about freshness.
 * Exit 2: the portal did not answer (nothing written, the last good files stay). curl, not fetch: this PC re-signs HTTPS.
 *
 * Licences (read 10 Dec 2026): Konya CC BY 4.0; Gaziantep "Gaziantep Açık Veri Lisansı" (attribution; commercial use and
 * changes allowed). Both are credited in provenance.json and on the credits page.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SOURCES = {
  konya: { host: 'acikveri.konya.bel.tr', dataset: 'toplu-tasima-gtfs-verileri' },
  gaziantep: { host: 'acikveri.gaziantep.bel.tr', dataset: 'toplu-ulasim-gtfs-verileri' },
};
const UA = 'TurkMaps-data-check/1.0';
const NEED = ['routes.txt', 'trips.txt', 'stops.txt', 'stop_times.txt'];

/** the newest ZIP among a CKAN package's resources, or null */
function pickResource(resources) {
  const when = r => String(r.last_modified || r.created || '');
  const zips = (resources || []).filter(r => /zip/i.test(r.format || '') || /\.zip$/i.test(r.url || ''));
  return zips.sort((a, b) => (when(a) < when(b) ? 1 : when(a) > when(b) ? -1 : 0))[0] || null;
}
function metaFor(city, pkg, res, fetchedAt) {
  const publishedAt = String(res.last_modified || res.created || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(publishedAt)) throw new Error(city + ': the portal gives no upload date for ' + res.url + '; nothing written');
  return { city, url: res.url, publishedAt, licence: pkg.license_title,
    dataset: pkg.name, fetchedAt };
}

function main(city) {
  const src = SOURCES[city];
  if (!src) { console.error('usage: node fetch-city-gtfs.cjs ' + Object.keys(SOURCES).join('|')); process.exit(1); }
  const out = path.join(__dirname, 'raw', 'gtfs-' + city);
  const curl = (args, opts) => execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl', ['-s', '-S', '--fail', '-L', '-A', UA].concat(args), Object.assign({ maxBuffer: 64 << 20 }, opts || {}));
  let pkg;
  try { pkg = JSON.parse(curl(['-m', '60', 'https://' + src.host + '/api/3/action/package_show?id=' + src.dataset], { encoding: 'utf8' })).result; }
  catch (e) { console.error(city + ': portal out of reach (' + String(e.message || e).split('\n')[0] + '). Nothing written.'); process.exit(2); }
  const res = pickResource(pkg.resources);
  if (!res) { console.error(city + ': the dataset has no ZIP'); process.exit(1); }
  const tmp = out + '.part';
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const zip = path.join(tmp, 'feed.zip');
  try { curl(['-m', '600', '-o', zip, res.url]); }
  catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); console.error(city + ': download out of reach. Nothing written.'); process.exit(2); }
  execFileSync('unzip', ['-o', '-j', zip, '-d', tmp], { stdio: 'ignore' });
  fs.rmSync(zip);
  const missing = NEED.filter(f => !fs.existsSync(path.join(tmp, f)));
  if (missing.length) { console.error(city + ': the feed lacks ' + missing.join(', ')); process.exit(1); }
  fs.writeFileSync(path.join(tmp, 'meta.json'), JSON.stringify(metaFor(city, pkg, res, new Date().toISOString()), null, 1) + '\n');
  /* the last good feed is moved aside, not deleted, until the new one is in place */
  const old = out + '.old';
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(out)) fs.renameSync(out, old);
  fs.renameSync(tmp, out);
  fs.rmSync(old, { recursive: true, force: true });
  const lines = f => fs.readFileSync(path.join(out, f), 'utf8').split(/\r?\n/).filter(Boolean).length - 1;
  console.log(city + ': ' + res.name + ' (' + String(res.last_modified || res.created).slice(0, 10) + '): ' + lines('routes.txt') + ' routes, ' +
    lines('stops.txt') + ' stops, ' + lines('trips.txt') + ' trips');
}

if (require.main === module) main(process.argv[2]);
module.exports = { SOURCES, pickResource, metaFor };
