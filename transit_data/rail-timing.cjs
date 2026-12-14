'use strict';
/* V6.0.2c: the app's timing row for a line ({spd, peak, off, hours}, as konya-timing.json) from an operator's own departure list.
 *   peak  = the shortest gap between two departures (min)      off = the usual gap: the median (min)
 *   hours = first – last departure                             spd = km ÷ the published ride time (km/h), when there is one
 *
 *   node transit_data/rail-timing.cjs     (after process-city.cjs adana sakarya)  ->  adana-timing.json, sakarya-timing.json
 *
 * Adana M1: weekday departures from Hastane (raw/adana-metro-1000001.json, fetch-adana-metro.cjs); the ride time is the
 * timetable's own Hastane -> Cumhuriyet time (the same trips at both stations), the km that stretch of M1's track.
 * Sakarya ADARAY: sakarya-adaray-timetable.json (the portal's 13 Dec 2026 table). The portal gives no ride time, so the speed is
 * the app's suburban estimate (ROUTE_SPEED_DEFAULT.suburban in src/03-data.js), said so in provenance.json. */
const fs = require('fs');
const path = require('path');

const ADARAY_EST_KMH = 45;   // ESTIMATE: the app's suburban default; ADARAY's ride time is not published

const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const fmt = m => { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

/* departures (any order, repeats allowed) -> sorted service-day minutes; a list that runs past midnight puts 00:xx after 23:xx */
function serviceMinutes(deps) {
  let ms = [...new Set(deps.map(toMin))];
  if (ms.some(m => m < 180) && ms.some(m => m >= 1200)) ms = ms.map(m => (m < 180 ? m + 1440 : m));
  return ms.sort((a, b) => a - b);
}
function timingFrom(deps, rideMin, km) {
  const ms = serviceMinutes(deps);
  const gaps = []; for (let i = 1; i < ms.length; i++) gaps.push(ms[i] - ms[i - 1]);
  const g = gaps.slice().sort((a, b) => a - b);
  const row = {};
  if (rideMin > 0 && km > 0) row.spd = Math.round(km / (rideMin / 60) * 10) / 10;
  row.peak = g[0];
  row.off = g[Math.floor(g.length / 2)];
  row.hours = fmt(ms[0]) + ' – ' + fmt(ms[ms.length - 1]);
  return row;
}
/* ADARAY: gaps from Mithatpaşa's departures, hours from the first to the last train of either end */
function adarayTiming(tt) {
  const d = tt.weekday;
  const row = timingFrom(d.mithatpasa, null, null);
  const all = serviceMinutes(d.mithatpasa.concat(d.arifiye));
  return { spd: ADARAY_EST_KMH, peak: row.peak, off: row.off, hours: fmt(all[0]) + ' – ' + fmt(all[all.length - 1]) };
}
/* Adana: a portal timetable's weekday departures in one direction ("0" = Hastane -> Akıncılar) */
function portalDeps(json, dir) {
  return (json.weekday || []).filter(x => String(x.Direction) === dir).map(x => String(x.PassTime).slice(0, 5));
}
/* the ride time between two stations of one direction: the median difference of their i-th departures (same trips) */
function rideMinutes(fromDeps, toDeps) {
  const a = serviceMinutes(fromDeps), b = serviceMinutes(toDeps);
  if (a.length !== b.length || !a.length) throw new Error('the two stations list ' + a.length + ' and ' + b.length + ' departures');
  const d = a.map((m, i) => b[i] - m).sort((x, y) => x - y);
  return d[Math.floor(d.length / 2)];
}

if (require.main === module) {
  const DIR = __dirname, RL = require('./rail-lines.cjs');
  const raw = f => JSON.parse(fs.readFileSync(path.join(DIR, 'raw', f), 'utf8'));
  /* Adana M1 */
  const m1 = JSON.parse(fs.readFileSync(path.join(DIR, 'adana-lines.json'), 'utf8')).find(l => l.ref === 'M1');
  const st = n => m1.stations.find(s => s.name === n);
  const track = m1.paths[0], sH = RL.project(track, [st('Hastane').lat, st('Hastane').lng]).s, sC = RL.project(track, [st('Cumhuriyet').lat, st('Cumhuriyet').lng]).s;
  const h = raw('adana-metro-1000001.json'), c = raw('adana-metro-1000012.json');
  const ride = rideMinutes(portalDeps(h, '0'), portalDeps(c, '0'));
  const km = Math.abs(sC - sH) / 1000;
  const adana = { M1: timingFrom(portalDeps(h, '0'), ride, km) };
  fs.writeFileSync(path.join(DIR, 'adana-timing.json'), JSON.stringify(adana));
  console.log('ADANA   M1', JSON.stringify(adana.M1), '· Hastane -> Cumhuriyet ' + ride + ' min over ' + km.toFixed(2) + ' km');
  /* Sakarya ADARAY */
  const sak = { A1: adarayTiming(JSON.parse(fs.readFileSync(path.join(DIR, 'sakarya-adaray-timetable.json'), 'utf8'))) };
  fs.writeFileSync(path.join(DIR, 'sakarya-timing.json'), JSON.stringify(sak));
  console.log('SAKARYA A1', JSON.stringify(sak.A1), '(speed: estimate)');
}

module.exports = { timingFrom, adarayTiming, portalDeps, rideMinutes, serviceMinutes, ADARAY_EST_KMH };
