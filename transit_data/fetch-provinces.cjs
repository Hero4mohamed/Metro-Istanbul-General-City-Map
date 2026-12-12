'use strict';
/* V6.0 Wave 1a: the 81 provinces from OpenStreetMap, for the Türkiye picker and the province screens.
 *
 * Writes (all committed):
 *   province-map.json   the borders as a shared-edge topology (province-geo.cjs), ≤ 200 KB
 *   provinces.json      each row gains osmId, osmIso, names {tr,en,ar,fr}, alt, center, box, tier, routingMode, noticesMode
 *   province-pois.json  per province: rail stations, airports (with IATA code), piers, bus terminals
 *
 * Run by hand:   node transit_data/fetch-provinces.cjs            (asks Overpass; raw answers kept in transit_data/raw/)
 *                node transit_data/fetch-provinces.cjs --cached   (re-derives from the kept raw answers, no network)
 * Exit 2 = every Overpass mirror was busy or down: nothing was written; try again later. Never hand-edit the outputs.
 *
 * Data: © OpenStreetMap contributors, ODbL (already credited in the app). curl, not Node's fetch: on the author's PC an
 * antivirus re-signs HTTPS and Node's own certificate list refuses it; curl uses the system's.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const G = require('./province-geo.cjs');
const { MIRRORS, classifyReply } = require('./overpass.cjs');

const DIR = __dirname;
const RAW = path.join(DIR, 'raw');
const UA = 'TurkMaps-data-check/1.0';
const CACHED = process.argv.includes('--cached');

const Q_BORDERS = '[out:json][timeout:600];rel["boundary"="administrative"]["admin_level"="4"]["ISO3166-2"~"^TR-"];out geom;';
const Q_POIS = '[out:json][timeout:600];area["ISO3166-1"="TR"][admin_level=2]->.tr;(' +
  'nwr["railway"="station"](area.tr);nwr["aeroway"="aerodrome"]["iata"](area.tr);' +
  'nwr["amenity"="ferry_terminal"](area.tr);nwr["amenity"="bus_station"](area.tr););out center tags;';

/* the 10 Dec 2026 healthy-lines table (Map Building/Ai opinions/All-Turkey/Claude-Review-of-Neon-Round-2-2026-12-10.md) */
const TIER1 = ['istanbul', 'ankara', 'izmir', 'bursa', 'antalya', 'kocaeli', 'konya', 'gaziantep'];
const TIER2 = ['adana', 'aydin', 'balikesir', 'bilecik', 'edirne', 'eskisehir', 'kayseri', 'manisa', 'mugla', 'nevsehir', 'rize', 'samsun', 'batman', 'bartin'];
const TIER3 = ['bolu', 'corum', 'denizli', 'diyarbakir', 'giresun', 'isparta', 'kars', 'kastamonu', 'malatya', 'sakarya', 'sinop', 'sivas', 'tekirdag', 'tokat', 'trabzon', 'zonguldak', 'ardahan', 'yalova'];
const OPEN = ['istanbul', 'ankara', 'izmir', 'bursa', 'antalya', 'kocaeli'];   // the six cities with their own lines and live notices
/* V6.0 Wave 1b: their own timetable feeds (scheduled), and OSM rail checked against the operator with estimated times */
const TIMETABLE = ['konya', 'gaziantep'];
const ESTIMATED = ['kayseri', 'samsun', 'bilecik'];
/* old or everyday names a rider may type (spec: "old names") */
const ALT = { sanliurfa: ['urfa'], kahramanmaras: ['maraş'], gaziantep: ['antep'], mersin: ['içel'], sakarya: ['adapazarı'],
  kocaeli: ['izmit'], elazig: ['elazığ'], afyonkarahisar: ['afyon'], hatay: ['antakya'] };

const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/* one Overpass question through curl, every mirror, up to 5 rounds; -> parsed JSON, or exit 2 when all were busy */
function ask(name, q) {
  const raw = path.join(RAW, 'provinces-' + name + '.json');
  if (CACHED) return JSON.parse(fs.readFileSync(raw, 'utf8'));
  fs.mkdirSync(RAW, { recursive: true });
  const qf = path.join(os.tmpdir(), 'tm-prov-' + process.pid + '.overpassql');
  fs.writeFileSync(qf, q);
  const tried = [];
  for (let round = 1; round <= 5; round++) {
    for (const m of MIRRORS) {
      let status = 0, body = '';
      try {
        status = +execFileSync('curl.exe', ['-s', '-m', '900', '--compressed', '-A', UA, '--data-urlencode', 'data@' + qf,
          '-o', raw + '.part', '-w', '%{http_code}', 'https://' + m.host + m.path], { encoding: 'utf8', maxBuffer: 1 << 20 }).trim();
        body = fs.readFileSync(raw + '.part', 'utf8');
      } catch (e) { status = 0; body = String(e.message || e); }
      const v = classifyReply(status, body);
      if (v.ok) { fs.renameSync(raw + '.part', raw); fs.rmSync(qf, { force: true }); console.log(name + ': ' + m.host + ' answered, ' + v.json.elements.length + ' elements'); return v.json; }
      tried.push(m.host + ': ' + v.reason);
      if (!v.transient) { console.error(name + ': Overpass refused the query: ' + v.reason); process.exit(1); }
    }
    if (round < 5) { console.log(name + ': every mirror busy (round ' + round + '), waiting ' + 30 * round + ' s'); sleep(30000 * round); }
  }
  fs.rmSync(qf, { force: true }); fs.rmSync(raw + '.part', { force: true });
  console.error(name + ': out of reach - every Overpass mirror was busy or down. Nothing was written.\n  ' + tried.slice(-3).join('\n  '));
  process.exit(2);
}

/* join a relation's member ways into closed rings (each way may run either way round) */
function joinRings(ways) {
  const open = ways.map(w => w.slice()), rings = [];
  const k = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  while (open.length) {
    let ring = open.shift();
    let guard = 0;
    while (k(ring[0]) !== k(ring[ring.length - 1]) && guard++ < 100000) {
      const end = k(ring[ring.length - 1]);
      const i = open.findIndex(w => k(w[0]) === end || k(w[w.length - 1]) === end);
      if (i < 0) break;                                  // an unclosed ring (broken relation): kept as is, closed by the drawing
      const w = open.splice(i, 1)[0];
      ring = ring.concat((k(w[0]) === end ? w : w.slice().reverse()).slice(1));
    }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}

const REG_FILE = path.join(DIR, 'provinces.json');
const reg = JSON.parse(fs.readFileSync(REG_FILE, 'utf8'));
const byPlate = Object.fromEntries(reg.provinces.map(r => [r.plate, r]));

/* ---- borders and facts ---- */
const borders = ask('borders', Q_BORDERS);
const shapes = [], facts = {};
for (const rel of borders.elements.filter(e => e.type === 'relation')) {
  const iso = rel.tags['ISO3166-2'], row = byPlate[(iso || '').slice(3)];
  if (!row) { console.error('no registry row for ' + iso + ' (' + rel.tags.name + ')'); process.exit(1); }
  const outer = [], inner = [];
  let centre = null, label = null;
  for (const m of rel.members) {
    if (m.type === 'way' && m.geometry) (m.role === 'inner' ? inner : outer).push(m.geometry.map(g => [g.lat, g.lon]));
    if (m.type === 'node' && m.role === 'admin_centre') centre = [m.lat, m.lon];
    if (m.type === 'node' && m.role === 'label') label = [m.lat, m.lon];
  }
  const rings = joinRings(outer).concat(joinRings(inner));
  const all = rings.flat();
  const box = { s: Math.min(...all.map(p => p[0])), n: Math.max(...all.map(p => p[0])), w: Math.min(...all.map(p => p[1])), e: Math.max(...all.map(p => p[1])) };
  const r6 = v => Math.round(v * 1e6) / 1e6;
  shapes.push({ slug: row.slug, region: row.region, rings });
  facts[row.slug] = {
    osmId: rel.id, osmIso: iso,
    names: { tr: row.name, en: rel.tags['name:en'] || row.name, ar: rel.tags['name:ar'] || row.name, fr: rel.tags['name:fr'] || row.name },
    alt: ALT[row.slug] || [],
    centre: centre || label, label,
    box: { s: r6(box.s), n: r6(box.n), w: r6(box.w), e: r6(box.e) },
  };
}
if (shapes.length !== 81) { console.error('expected 81 province relations, got ' + shapes.length); process.exit(1); }

/* names OSM lacks (30 Arabic and 64 French ones on 11 Dec 2026, Ankara's Arabic among them) come from the Wikidata item the
   relation links to (CC0). Wikidata labels the province item "ولاية أنقرة" ("province of Ankara"); the picker wants the bare
   name, as OSM spells it, so that word is taken off. */
{
  const relOf = Object.fromEntries(borders.elements.filter(e => e.type === 'relation').map(e => [e.tags['ISO3166-2'].slice(3), e]));
  const need = reg.provinces.filter(r => facts[r.slug].names.ar === r.name || facts[r.slug].names.fr === r.name);
  const ids = need.map(r => relOf[r.plate].tags.wikidata).filter(Boolean);
  const raw = path.join(RAW, 'provinces-wikidata.json');
  let labels = {};
  if (CACHED && fs.existsSync(raw)) labels = JSON.parse(fs.readFileSync(raw, "utf8"));
  else {
    for (let i = 0; i < ids.length; i += 50) {
      const url = 'https://www.wikidata.org/w/api.php?action=wbgetentities&props=labels&languages=ar|fr&format=json&ids=' + ids.slice(i, i + 50).join('|');
      let j;
      try { j = JSON.parse(execFileSync('curl.exe', ['-s', '--fail', '-m', '60', '-A', UA, url], { encoding: 'utf8', maxBuffer: 8 << 20 })); }
      catch (e) { console.error('wikidata: out of reach (' + (e.message || e).toString().slice(0, 120) + '). Nothing was written.'); process.exit(2); }
      for (const [id, ent] of Object.entries(j.entities || {})) labels[id] = { ar: ent.labels?.ar?.value, fr: ent.labels?.fr?.value };
    }
    fs.writeFileSync(raw, JSON.stringify(labels));
  }
  const bare = { ar: s => s.replace(/^(ولاية|محافظة)\s+/, ''), fr: s => s.replace(/^province d(e |')/i, '') };
  for (const r of need) {
    const l = labels[relOf[r.plate].tags.wikidata] || {};
    for (const lang of ['ar', 'fr']) if (facts[r.slug].names[lang] === r.name && l[lang]) facts[r.slug].names[lang] = bare[lang](l[lang]);
  }
}

const topo = G.buildTopology(shapes, { tolerance: 0.6 });
const mapJson = JSON.stringify(topo);

/* the centre: the relation's admin_centre (the provincial capital), else its label node; it must sit in (or just off the
   coast of) its own province on the simplified map */
for (const row of reg.provinces) {
  const f = facts[row.slug];
  const ok = p => p && G.nearestProvince(topo, p, 3) === row.slug;
  const c = ok(f.centre) ? f.centre : ok(f.label) ? f.label : null;
  if (!c) { console.error(row.slug + ': neither the admin centre nor the label node lies in the province'); process.exit(1); }
  f.center = [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5];
}

/* ---- points of interest ---- */
const pois = ask('pois', Q_POIS);
const out = Object.fromEntries(reg.provinces.map(r => [r.slug, { rail: [], airports: [], piers: [], terminals: [] }]));
const NOT_RAIL = /^(subway|light_rail|monorail|funicular)$/;
let unplaced = 0;
for (const e of pois.elements) {
  const t = e.tags || {}, lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
  if (!t.name || lat == null) continue;
  let kind = null, extra = {};
  if (t.railway === 'station' && !NOT_RAIL.test(t.station || '') && t.usage !== 'tourism' && !t['railway:preserved']) kind = 'rail';
  else if (t.aeroway === 'aerodrome' && /^[A-Z]{3}$/.test(t.iata || '') && !t.military && t['aerodrome:type'] !== 'military' && t.landuse !== 'military') { kind = 'airports'; extra = { code: t.iata }; }
  else if (t.amenity === 'ferry_terminal') kind = 'piers';
  else if (t.amenity === 'bus_station' && /otogar|terminal/i.test(t.name)) kind = 'terminals';
  if (!kind) continue;
  const slug = G.nearestProvince(topo, [lat, lng], 3);
  if (!slug) { unplaced++; continue; }
  const list = out[slug][kind];
  const p = Object.assign({ name: t.name, lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 }, extra);
  /* one pier mapped as both a node and an area, or a station split in two: keep one per name within 300 m */
  if (!list.some(q => q.name === p.name && Math.hypot(q.lat - p.lat, (q.lng - p.lng) * 0.78) < 0.003)) list.push(p);
}
for (const k of Object.values(out)) for (const l of Object.values(k)) l.sort((a, b) => a.name.localeCompare(b.name, 'tr'));

/* ---- write ---- */
for (const row of reg.provinces) {
  const f = facts[row.slug];
  Object.assign(row, {
    osmId: f.osmId, osmIso: f.osmIso, names: f.names, alt: f.alt, center: f.center, box: f.box,
    tier: TIER1.includes(row.slug) ? 1 : TIER2.includes(row.slug) ? 2 : TIER3.includes(row.slug) ? 3 : 4,
    routingMode: OPEN.includes(row.slug) || TIMETABLE.includes(row.slug) ? 'scheduled' : ESTIMATED.includes(row.slug) ? 'estimated' : 'none',
    noticesMode: OPEN.includes(row.slug) ? 'live' : 'none',
  });
}
reg.source = reg.source.replace(/ Wave 1 adds[^.]*\./, '').replace(/ Wave 1a \(fetch-provinces[\s\S]*$/, '') + ' Wave 1a (fetch-provinces.cjs, ' + new Date().toISOString().slice(0, 10) + '): OSM ids, names in four languages (OSM name:en/ar/fr, else the Turkish name), centres, boxes; tier from the 10 Dec 2026 healthy-lines table.';
fs.writeFileSync(REG_FILE, JSON.stringify(reg, null, 1) + '\n');
/* the picker reads each province's plate, region, names and old names from the map file it fetches anyway, so the page itself
   stays small */
topo.meta = Object.fromEntries(reg.provinces.map(r => [r.slug, { plate: r.plate, region: r.region, names: r.names, alt: r.alt, center: r.center }]));
fs.writeFileSync(path.join(DIR, 'province-map.json'), JSON.stringify(topo));
fs.writeFileSync(path.join(DIR, 'province-pois.json'), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), source: 'OpenStreetMap contributors (ODbL)', provinces: out }));

const count = k => Object.values(out).reduce((a, x) => a + x[k].length, 0);
const regions = {}; for (const r of reg.provinces) regions[r.region] = (regions[r.region] || 0) + 1;
console.log('81 provinces; regions ' + Object.values(regions).join('/') + '; province-map.json ' + Math.round(JSON.stringify(topo).length / 1024) + ' KB, ' + topo.arcs.length + ' arcs');
console.log('POIs: rail ' + count('rail') + ', airports ' + count('airports') + ', piers ' + count('piers') + ', terminals ' + count('terminals') + '; not in any province: ' + unplaced);
console.log("names still Turkish after OSM + Wikidata: ar " + reg.provinces.filter(r => r.names.ar === r.name).length + ", fr " + reg.provinces.filter(r => r.names.fr === r.name).length + " (French often IS the Turkish name)");
