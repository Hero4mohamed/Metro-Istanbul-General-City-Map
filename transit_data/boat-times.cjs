/* Copies the boat times and the tour prices of Tourist mode (boats.json) from the pages of Şehir Hatları, so that nobody types a time
 * by hand. Run it when the times run out (90 days after `on`) or when the operator changes its timetable; read the list it prints,
 * then run the tests and commit the file.
 *
 *   node transit_data/boat-times.cjs            read the pages, say what changed, write boats.json
 *   node transit_data/boat-times.cjs --check    the same, without writing
 *   node transit_data/boat-times.cjs --routes   draw the lines of the trips again over water (no internet needed)
 *
 * A page that cannot be read, or reads differently than expected, stops the script: half a timetable is worse than an old one. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const FILE = path.join(__dirname, 'boats.json');
const ENT = { nbsp: ' ', amp: '&', quot: '"', uuml: 'ü', Uuml: 'Ü', ouml: 'ö', Ouml: 'Ö', ccedil: 'ç', Ccedil: 'Ç', rsquo: '’' };
const clean = s => s.replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&(\w+);/g, (x, n) => ENT[n] || x).replace(/\s+/g, ' ').trim().replace(/^(Rumeli|Anadolu)kavağı$/, '$1 Kavağı');
const TIME = /^\d\d:\d\d$/;

/* every timetable on a page: [{ d: 'week' | 'sun' | 'all', s: [pier, …], r: [[time or null, …], …] }]. Old tables stay in the page as comments. */
function readTables(html) {
  const out = []; let d = null, t = null;
  for (const m of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const c = [...m[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(x => clean(x[1])).filter((x, i, a) => x || a.length > 1), one = c.filter(Boolean);
    if (!one.length) continue;
    if (one.every(x => /^(kalkış|varış)$/.test(x.toLocaleLowerCase('tr')))) continue;
    if (one.length === 1 && !TIME.test(one[0])) { const s = one[0].toLocaleLowerCase('tr'); d = /pazar/.test(s) ? 'sun' : /hafta ?içi ve cumartesi/.test(s) ? 'week' : /her gün/.test(s) ? 'all' : d; t = null; continue; }
    if (c.every(x => TIME.test(x) || x === '-' || !x)) { if (!t || c.length !== t.s.length) throw new Error('a row that does not fit its table: ' + c.join(' | ')); t.r.push(c.map(x => TIME.test(x) ? x : null)); continue; }
    if (!d) throw new Error('a table without its days: ' + c.join(' | '));
    t = { d, s: c, r: [] }; out.push(t);
  }
  return out.filter((x, i) => x.r.length && out.findIndex(y => JSON.stringify(y) === JSON.stringify(x)) === i);      // the short tour's page prints its table twice
}
/* the price in the column "Yabancı Yolcu" (visitors from abroad) of the first row with this name */
function readPrice(html, name) {
  let col = -1;
  for (const m of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const c = [...m[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(x => clean(x[1]));
    if (col < 0) { col = c.indexOf('Yabancı Yolcu'); continue; }
    if (c[0] === name) { const v = /^₺(\d+)(?:,00)?$/.exec(c[col] || ''); if (v) return +v[1]; break; }
  }
  throw new Error('no visitors’ price for ' + name);
}
/* the full İstanbulkart fare: the first price in the row that starts with this name */
function readFare(html, name) {
  for (const m of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<tr[\s\S]*?<\/tr>/gi)) { const c = clean(m[0]), v = c.startsWith(name) && /(\d+)[.,](\d\d)/.exec(c); if (v) return +(v[1] + '.' + v[2]); }
  throw new Error('no fare for ' + name);
}
const get = u => { const s = execFileSync('curl', ['-sSfL', '-m', '40', ...(process.platform === 'win32' ? ['--ssl-no-revoke'] : []), '-A', 'TurkMaps-data-check/1.0', u], { encoding: 'utf8', maxBuffer: 1 << 24 }); if (s.length < 5000) throw new Error('an empty page: ' + u); return s; };
const plus = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const text = l => l.t.map(t => t.d + ' ' + t.s.join('>') + '\n' + t.r.map(r => '  ' + r.map(x => x || '-').join(' ')).join('\n')).join('\n');

/* the lines of the trips, pier to pier over the sea the map draws */
function routes(data) {
  const { loadMask, routeFerries } = require('./ferry-water.cjs'), P = data.piers;
  const lines = Object.entries(data.routes).map(([id, r]) => ({ ref: id, kind: 'ferry', stations: r.s.map(n => ({ name: n, lat: P[n][0], lng: P[n][1] })), paths: [r.s.map(n => P[n])] }));
  routeFerries(lines, loadMask().istanbul);
  lines.forEach(l => { data.routes[l.ref].p = l.paths[0].map(q => q.map(v => +v.toFixed(5))); });
}

/* one fact per line keeps the changes readable */
const write = d => fs.writeFileSync(FILE, JSON.stringify(d, null, 1).replace(/\[\s+((?:(?:"[^"\n]*"|null|-?[\d.]+),?\s+)+)\]/g, (_, x) => '[' + x.trim().replace(/\s*\n\s*/g, ' ') + ']') + '\n');

if (require.main === module) {
  const data = JSON.parse(fs.readFileSync(FILE, 'utf8')), today = new Date().toISOString().slice(0, 10), check = process.argv.includes('--check');
  if (process.argv.includes('--routes')) { routes(data); write(data); console.log('lines drawn:', Object.entries(data.routes).map(([k, r]) => k + ' ' + r.p.length).join(', ')); process.exit(0); }
  const tariff = get(data.tariff.src);
  for (const l of data.lines.concat(data.tours, data.ferry)) {
    const was = l.t ? text(l) : ''; l.t = readTables(get(l.src));
    if (!l.t.length) throw new Error('no timetable on ' + l.src);
    l.on = today; l.by = plus(today, 90);
    console.log((was === text(l) ? 'same     ' : was ? 'CHANGED  ' : 'new      ') + l.id + ': ' + l.t.map(t => t.d + ' ' + t.r.length).join(', '));
    if (l.row) { const tl = readPrice(tariff, l.row); if (l.price && l.price.tl !== tl) console.log('CHANGED  ' + l.id + ' price ' + l.price.tl + ' -> ' + tl); l.price = { tl, src: data.tariff.src, on: today, by: plus(today, 90) }; }
  }
  const fares = get(data.fare.src);
  for (const f of [data.fare, data.ferry.fare]) { const tl = readFare(fares, f.row); console.log((tl === f.tl ? 'same     ' : 'CHANGED  ') + f.row + ': ' + tl); f.tl = tl; f.on = today; f.by = plus(today, 90); }
  if (!check) write(data);
}
module.exports = { readTables, readPrice, readFare };
