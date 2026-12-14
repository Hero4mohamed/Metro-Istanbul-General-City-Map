'use strict';
/* V6.0.2c: Adana Metro M1 from Adana Büyükşehir Belediyesi's transport portal (ulasimbilgi.adana.bel.tr), the API its own
 * metro page reads:
 *   GET  /api/metro              the 13 stations (id, name, lat, lon), ids 1000001 Hastane … 1000013 Akıncılar in line order
 *   POST /api/metro {stopId}     that station's departures {weekday, saturday, sunday}, each with PassTime and Direction
 *                                ("0" = HASTANE -> AKINCILAR)
 *
 *   node transit_data/fetch-adana-metro.cjs      then   node transit_data/process-city.cjs adana   and   node transit_data/rail-timing.cjs
 *
 * Writes transit_data/raw/adana-metro-stations.json and raw/adana-metro-<stopId>.json for Hastane (1000001), Cumhuriyet
 * (1000012) and Akıncılar (1000013) (git-ignored). The owner accepted using this published timetable, credited to Adana
 * Büyükşehir Belediyesi (14 Dec 2026). curl, not fetch (this PC re-signs HTTPS). The answers are data: parsed, never run.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const BASE = 'https://ulasimbilgi.adana.bel.tr/api/metro';
const RAW = path.join(__dirname, 'raw');
const STOPS = ['1000001', '1000012', '1000013'];

function curl(args, out) {
  const status = +execFileSync('curl.exe', ['-s', '-m', '60', '-A', 'TurkMaps-data-check/1.0', '-o', out + '.part', '-w', '%{http_code}', ...args], { encoding: 'utf8' }).trim();
  const body = fs.readFileSync(out + '.part', 'utf8');
  if (status !== 200) throw new Error(out + ': HTTP ' + status);
  JSON.parse(body);                                    // must be JSON; throws otherwise
  fs.renameSync(out + '.part', out);
  return body.length;
}
if (require.main === module) {
  fs.mkdirSync(RAW, { recursive: true });
  try {
    const n = curl([BASE], path.join(RAW, 'adana-metro-stations.json'));
    console.log('stations: ' + n + ' bytes');
    for (const id of STOPS) {
      const m = curl(['-X', 'POST', '-H', 'Content-Type: application/json', '--data', JSON.stringify({ stopId: id }), BASE], path.join(RAW, 'adana-metro-' + id + '.json'));
      console.log(id + ': ' + m + ' bytes');
    }
  } catch (e) {
    console.error('Adana portal out of reach or changed: ' + e.message + '. Nothing replaced.');
    process.exit(2);
  }
}
