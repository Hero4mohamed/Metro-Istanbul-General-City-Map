'use strict';
/* V6.0.2c: provinces that are built from OpenStreetMap (or as a shell) but carry verified urban rail. One list for the two places
 * that need it: build.cjs adds each one's lines, timing and fare to its city, and process-osm-transit.cjs keeps it plannable
 * (tier 2 at most, routingMode estimated) when the monthly OSM refresh rewrites the province registry from bus counts.
 *   lines / timing  files in transit_data (process-city.cjs, rail-timing.cjs); data.test holds each to provenance.json
 *   src             whose stations and timetable they are (the province note says so)
 *   works           ADARAY: the note adds that it runs only Mithatpaşa – Arifiye during the works
 *   operator, card  for a province with no OSM buses: the operator and fare card the screen names
 *   osmAsOf         the day fetch-city-rail.cjs v602c read OSM, said for a province with no OSM buses */
const RAIL_PROV = {
  adana:     { lines: 'adana-lines.json', timing: 'adana-timing.json', src: 'Adana Büyükşehir Belediyesi' },
  sakarya:   { lines: 'sakarya-lines.json', timing: 'sakarya-timing.json', src: 'Sakarya Büyükşehir Belediyesi', works: true },
  eskisehir: { lines: 'eskisehir-lines.json', src: 'EsTram', operator: 'EsTram', card: 'EsKart', osmAsOf: '2026-12-14' },
};
module.exports = { RAIL_PROV };
