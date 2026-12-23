// fetch-accessibility.cjs — build per-station step-free / accessibility data from real sources:
//   (1) İBB Open Data · "Raylı Sistemlere Ait İstasyon Bilgileri" — authoritative elevator + escalator
//       counts per rail station (CKAN datastore, clean JSON). 177 metro/rail stations.
//   (2) OpenStreetMap (Overpass) — wheelchair=yes/limited/no tags on rail stations (adds coverage for
//       trams/Marmaray/funiculars the İBB set may omit, and an accessibility semantic beyond raw counts).
// Output: transit_data/accessibility.json  — an ARRAY of records with the ORIGINAL station names, so the
//   app folds them with its own fold() at runtime (no build-time name-matching drift).
//
// Run:  node transit_data/fetch-accessibility.cjs
//
// WHEN A SOURCE DOES NOT ANSWER (23 Dec 2026)
//   İBB is the backbone: with no İBB answer nothing is written and the exit code is 2, which the workflow makes a warning.
//     GitHub's servers have not been able to reach data.ibb.gov.tr since late Oct 2026; run this from a machine in Turkey.
//   OpenStreetMap only adds tags: when it does not answer, the tags already in accessibility.json are kept. Before,
//     one busy answer (HTTP 429, 1 Oct 2026) meant a file with every tag empty.
//   Anything else (the dataset moved, an empty or far shorter list, a query OpenStreetMap cannot parse) exits 1 and emails.
const fs = require('fs'), path = require('path');
const { askOverpass } = require('./overpass.cjs');
const { outOfReach, isOutOfReach, exitCodeFor, netReason, withRetry } = require('./source-reach.cjs');
const OUT = path.join(__dirname, 'accessibility.json');

// same normalisation the app's fold() uses (Turkish lowercase + collapse spaces), for internal merging
const fold = s => (s || '').toString().toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();

const IBB = 'https://data.ibb.gov.tr/api/3/action/datastore_search?resource_id=9baff1fa-54f3-480c-91ae-986e582d42c7&limit=1000';
const UA = process.env.FETCH_USER_AGENT || 'istanbul-rail-network/1.0 (accessibility refresh)';

async function httpGet(url) {
  const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': UA }, signal: AbortSignal.timeout(60000) });
  return { status: r.status, body: await r.text() };
}

/* -> Map of stations; throws "out of reach" (after three tries) or a genuine error */
async function askIBB({ get = httpGet, sleep, log = () => {} } = {}) {
  return withRetry(async () => {
    let r, j;
    try { r = await get(IBB); } catch (e) { throw outOfReach('İBB: ' + netReason(e)); }
    if (r.status === 429 || r.status >= 500) throw outOfReach('İBB: HTTP ' + r.status);
    if (r.status !== 200) throw new Error('İBB: HTTP ' + r.status);
    try { j = JSON.parse(r.body); } catch (e) { throw outOfReach('İBB: HTTP 200 but not JSON (a block or maintenance page)'); }
    const map = parseIBB(j);
    if (!map.size) throw new Error('İBB answered with no stations');
    return map;
  }, { sleep, log });
}

/* the dataset grows as lines open; losing a fifth of it is a partial answer, not news */
function refuseShrunk(count, held) {
  const had = held.filter(r => r.elevators != null).length;
  if (count < had * 0.8) throw new Error('İBB lists ' + count + ' stations, the file has ' + had + ': not trusted, nothing written');
}

function parseIBB(j) {
  const recs = (j.result && j.result.records) || [];
  const map = new Map();   // foldedName -> {name, lines:Set, elevators, escalators, size, district}
  for (const rec of recs) {
    const name = (rec['Istasyon Adi'] || rec['Istasyon_Adi'] || '').trim();
    if (!name) continue;
    const key = fold(name);
    const ele = num(rec['Asansor Sayisi']);
    const esc = num(rec['Yuruyen Merdiven Sayisi']);
    const size = num(rec['Istasyon Buyuklugu']);
    const line = (rec['Hat Adi'] || rec['Hat_Adi'] || '').trim();
    const dist = (rec['Ilce Adi'] || '').trim();
    let e = map.get(key);
    if (!e) { e = { name, lines: new Set(), elevators: 0, escalators: 0, size: 0, district: dist }; map.set(key, e); }
    // physical station facilities = the max reported across its lines
    if (ele != null) e.elevators = Math.max(e.elevators, ele);
    if (esc != null) e.escalators = Math.max(e.escalators, esc);
    if (size != null) e.size = Math.max(e.size, size);
    if (line) e.lines.add(line);
    if (!e.district && dist) e.district = dist;
  }
  return map;
}
const num = v => { if (v == null || v === '') return null; const n = +('' + v).replace(/[^\d.-]/g, ''); return isNaN(n) ? null : n; };

async function fetchOSM() {
  // rail stations across the İstanbul metropolitan bbox (south,west,north,east)
  const q = `[out:json][timeout:120];
(
  node["railway"="station"](40.75,28.30,41.40,29.80);
  node["railway"="halt"](40.75,28.30,41.40,29.80);
  node["station"="subway"](40.75,28.30,41.40,29.80);
  node["public_transport"="station"]["train"="yes"](40.75,28.30,41.40,29.80);
);
out tags;`;
  return askOverpass(q, { ua: UA, log: m => console.log(m) });
}

function parseOSM(j) {
  const wc = new Map();  // foldedName -> {name, wheelchair}
  for (const el of (j.elements || [])) {
    const tg = el.tags || {}; const name = (tg.name || tg['name:tr'] || '').trim();
    if (!name || !tg.wheelchair) continue;
    const key = fold(name);
    if (!wc.has(key)) wc.set(key, { name, wheelchair: tg.wheelchair });
    else if (wc.get(key).wheelchair !== tg.wheelchair) wc.get(key).disagree = true;
  }
  for (const [key, w] of wc) if (w.disagree) wc.delete(key);      // "yes" and "no" for one name: not known, so not said
  return wc;
}

function stepFreeOf(ele, wheelchair) {
  if (ele != null && ele > 0) return true;
  if (wheelchair === 'yes') return true;
  if (ele === 0) return false;
  if (wheelchair === 'no') return false;
  return null;                                   // unknown — never asserted
}

/* osm === null means "OpenStreetMap did not answer": what `prev` learned from it is kept, tag by tag */
function merge(ibb, osm, prev) {
  if (!osm) {
    osm = new Map();
    for (const r of prev || []) if (r.wheelchair) osm.set(fold(r.name), { name: r.name, wheelchair: r.wheelchair });
  }
  const out = new Map();   // foldedName -> record
  for (const [key, e] of ibb) {
    out.set(key, { name: e.name, elevators: e.elevators, escalators: e.escalators,
                   size: e.size || null, district: e.district || null, wheelchair: null, lines: [...e.lines] });
  }
  for (const [key, w] of osm) {
    const r = out.get(key);
    if (r) r.wheelchair = w.wheelchair;
    else out.set(key, { name: w.name, wheelchair: w.wheelchair });   // a tag only; these records go into the page, so no empty fields
  }
  return [...out.values()].map(r => ({ ...r, stepFree: stepFreeOf(r.elevators, r.wheelchair) }))
                          .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

/* -> the exit code */
async function run({ read, write, ibb = () => askIBB({ log: console.log }), osm = fetchOSM, log = console.log }) {
  const prev = read();
  try {
    const stations = await ibb();
    refuseShrunk(stations.size, prev);
    log('İBB stations: ' + stations.size);
    let tags = null;
    try {
      tags = parseOSM(await osm());
      if (!tags.size) tags = null;          // rail stations carry hundreds of tags; none at all is a bad answer
    } catch (e) { if (!isOutOfReach(e)) throw e; log('OpenStreetMap: ' + e.message); }
    if (!tags) log('::warning title=Wheelchair tags not refreshed::OpenStreetMap did not answer; the ' + prev.filter(r => r.wheelchair).length + ' wheelchair tags already held were kept.');
    const arr = merge(stations, tags, prev);
    write(arr);
    const n = f => arr.filter(f).length;
    log('stats: ' + JSON.stringify({ total: arr.length, withElevatorData: n(r => r.elevators != null), stepFree: n(r => r.stepFree === true),
      notStepFree: n(r => r.stepFree === false), unknown: n(r => r.stepFree === null), withWheelchairTag: n(r => r.wheelchair) }));
    return 0;
  } catch (e) { log((isOutOfReach(e) ? 'out of reach: ' : 'FAILED: ') + e.message + ' (file left untouched)'); return exitCodeFor([e]); }
}

if (require.main === module) {
  run({
    read: () => fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : [],
    write: arr => { fs.writeFileSync(OUT, JSON.stringify(arr)); console.log('WROTE', OUT, '·', arr.length, 'stations'); },
  }).then(code => { process.exitCode = code; });
}

module.exports = { parseIBB, parseOSM, askIBB, refuseShrunk, merge, run };
