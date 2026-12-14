'use strict';
/* V6.0.2b: turn the raw open-data files (fetch-opendata-bus.cjs) into transit_data/opendata/<slug>.json, which build.cjs merges
 * into the province's buses: Trabzon's replace its OpenStreetMap buses, Balıkesir's are added to Bandırma's OSM lines.
 * No fares (Balıkesir's table is from January 2025; Trabzon publishes none) and no timetables (neither publishes one).
 * The same raw files always give the same bytes: sorted output, coordinates at 5 decimals.
 *
 * Usage: node process-opendata-bus.cjs */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const OD = require('./opendata-bus.cjs');
const RAW = path.join(__dirname, 'opendata', 'raw');
const { sources } = require('./opendata-sources.json');

for (const s of sources) {
  const file = role => s.files.find(f => f.role === role).file;
  const buf = f => fs.readFileSync(path.join(RAW, f));
  const sha256 = Object.fromEntries(s.files.map(f => [f.file, crypto.createHash('sha256').update(buf(f.file)).digest('hex')]));
  const r = s.slug === 'trabzon'
    ? OD.buildTrabzon(JSON.parse(buf(file('routes')).toString('utf8')), JSON.parse(buf(file('stops')).toString('utf8')))
    : OD.buildBalikesir(buf(file('routes')).toString('utf8'), OD.readXlsxRows(buf(file('stops'))));
  const out = {
    slug: s.slug, mode: s.mode,
    source: { label: s.label, publisher: s.publisher, licence: s.licence, licenceUrl: s.licenceUrl, datasetUrls: s.datasetUrls, publishedAt: s.publishedAt, how: s.how, sha256 },
    bus: { dir: r.dir, graph: r.graph, geom: r.geom },
    report: r.report,
  };
  fs.mkdirSync(path.join(__dirname, 'opendata'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'opendata', s.slug + '.json'), JSON.stringify(out));
  const stops = r.graph.reduce((a, g) => a + g.stops.length, 0);
  console.log(s.slug + ': ' + r.dir.length + ' lines, ' + r.graph.length + ' directions, ' + stops + ' stops (' +
    (stops / (r.graph.length || 1)).toFixed(0) + ' per direction)');
  const rep = Object.assign({}, r.report);
  for (const k of ['exact', 'code', 'unmatched', 'skipped', 'notRoutable']) if (Array.isArray(rep[k])) rep[k] = rep[k].length;
  console.log('   report', JSON.stringify(rep));
}
