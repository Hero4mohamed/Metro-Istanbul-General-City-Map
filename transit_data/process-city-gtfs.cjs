'use strict';
/* V6.0 Wave 1b: turn a fetched GTFS feed (fetch-city-gtfs.cjs) into the app's files for that city.
 *
 *   node transit_data/process-city-gtfs.cjs konya|gaziantep
 *
 * Reads transit_data/raw/gtfs-<city>/ and writes, next to the other cities' files:
 *   <city>-lines.json          trams / metro / local trains (lines.json shape)
 *   <city>-timing.json         { ref: { spd, peak, off, hours } } from the timetable
 *   <city>-bus-directory.json, <city>-bus-graph.json, <city>-bus-schedules.json, <city>-bus-geom.json (the İzmir / Kocaeli shapes)
 *   <city>-gtfs-meta.json      the feed's url, publishedAt (the portal's upload date) and licence
 */
const fs = require('fs');
const path = require('path');
const G = require('./gtfs-city.cjs');

async function main(city) {
  const raw = path.join(__dirname, 'raw', 'gtfs-' + city);
  if (!fs.existsSync(path.join(raw, 'meta.json'))) { console.error(city + ': fetch it first (node transit_data/fetch-city-gtfs.cjs ' + city + ')'); process.exit(1); }
  const g = await G.parseGtfs(raw);
  const lines = G.railLines(g, city), timing = G.lineTiming(g), bus = G.busData(g);
  const meta = JSON.parse(fs.readFileSync(path.join(raw, 'meta.json'), 'utf8'));
  const w = (name, v) => fs.writeFileSync(path.join(__dirname, city + '-' + name + '.json'), JSON.stringify(v));
  w('lines', lines); w('timing', timing);
  w('bus-directory', bus.directory); w('bus-graph', bus.graph); w('bus-schedules', bus.schedules); w('bus-geom', bus.geom);
  fs.writeFileSync(path.join(__dirname, city + '-gtfs-meta.json'), JSON.stringify({ url: meta.url, publishedAt: meta.publishedAt, licence: meta.licence, dataset: meta.dataset }, null, 1) + '\n');
  /* the credits page and the "Data as of" note read provenance.json: keep each file's date and link the feed's own */
  const pf = path.join(__dirname, 'provenance.json'), prov = JSON.parse(fs.readFileSync(pf, 'utf8'));
  for (const f of ['lines', 'timing', 'bus-directory', 'bus-graph', 'bus-schedules', 'bus-geom']) {
    const d = prov.datasets[city + '-' + f + '.json'];
    if (!d) { console.error(city + '-' + f + '.json has no provenance entry'); process.exit(1); }
    d.publishedAt = meta.publishedAt; d.url = meta.url;
  }
  fs.writeFileSync(pf, JSON.stringify(prov, null, 2) + '\n');
  console.log(city + ': ' + lines.length + ' rail lines (' + lines.map(l => l.ref + ' ' + l.kind + ' ' + l.stations.length + ' stops').join(', ') + '); ' +
    bus.directory.length + ' bus lines, ' + bus.graph.length + ' directions, ' + Object.keys(bus.geom).length + ' with road shapes');
  for (const [ref, t] of Object.entries(timing)) console.log('  ' + ref + ': every ' + t.peak + ' min at peak, ' + t.off + ' off-peak, ' + t.hours + ', ' + t.spd + ' km/h');
}
if (require.main === module) main(process.argv[2]).catch(e => { console.error(e); process.exit(1); });
