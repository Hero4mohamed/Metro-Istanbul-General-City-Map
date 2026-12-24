'use strict';
/* V6.0 Wave 1b: Konya and Gaziantep from their own GTFS feeds, their fares, and verified rail in five more cities.
   Plan: docs/superpowers/plans/2026-12-12-v6-0-wave-1b.md */
const { test } = require('node:test');
const assert = require('node:assert');
const H = require('../testkit/helpers.cjs');

/* ---------- Task 1: fetching the feeds ---------- */
const F = require('../fetch-city-gtfs.cjs');
/* the shape the two portals' CKAN API answered on 12 Dec 2026 (Konya keeps last year's file beside this year's) */
const KONYA_PKG = { name: 'toplu-tasima-gtfs-verileri', license_title: 'Creative Commons Atıf 4.0 Uluslararası (CC BY 4.0)', resources: [
  { name: 'gtfs_11_2026.zip', format: 'ZIP', url: 'https://acikveri.konya.bel.tr/dataset/x/resource/a/download/gtfs_11_2026.zip', created: '2026-11-18T06:23:46.812851', last_modified: '2026-11-18T06:23:46.768982' },
  { name: 'gtfs_11_2025.zip', format: 'ZIP', url: 'https://acikveri.konya.bel.tr/dataset/x/resource/b/download/gtfs_11_2025.zip', created: '2025-11-10T12:51:32.976989', last_modified: '2025-11-10T12:51:32.945912' },
  { name: 'readme.pdf', format: 'PDF', url: 'https://acikveri.konya.bel.tr/x.pdf', created: '2026-12-01T00:00:00', last_modified: null } ] };
const GAZ_PKG = { name: 'toplu-ulasim-gtfs-verileri', license_title: 'Gaziantep Açık Veri Lisansı', resources: [
  { name: 'attached_gtfs.zip', format: 'ZIP', url: 'https://acikveri.gaziantep.bel.tr/dataset/y/resource/c/download/gtfs.zip', created: '2025-04-09T13:17:10.244919', last_modified: '2026-08-20T06:41:09.719410' } ] };

test('gtfs fetch: the newest zip is taken, never an older year or another kind of file', () => {
  assert.strictEqual(F.pickResource(KONYA_PKG.resources).name, 'gtfs_11_2026.zip');
  assert.strictEqual(F.pickResource(GAZ_PKG.resources).name, 'attached_gtfs.zip');
  assert.strictEqual(F.pickResource([{ format: 'PDF', name: 'x.pdf', created: '2026-01-01' }]), null);
});

test('gtfs fetch: meta names the url, the portal\'s upload date (never calendar.txt) and the licence', () => {
  const k = F.metaFor('konya', KONYA_PKG, F.pickResource(KONYA_PKG.resources), '2026-12-12T03:00:00Z');
  assert.deepStrictEqual(k, { city: 'konya', url: KONYA_PKG.resources[0].url, publishedAt: '2026-11-18', licence: 'Creative Commons Atıf 4.0 Uluslararası (CC BY 4.0)', dataset: 'toplu-tasima-gtfs-verileri', fetchedAt: '2026-12-12T03:00:00Z' });
  const g = F.metaFor('gaziantep', GAZ_PKG, F.pickResource(GAZ_PKG.resources), '2026-12-12T03:00:00Z');
  assert.strictEqual(g.publishedAt, '2026-08-20', 'an updated file counts from its update, not its first upload');
  assert.strictEqual(g.licence, 'Gaziantep Açık Veri Lisansı');
});

test('gtfs fetch: only the two known portals are asked', () => {
  assert.deepStrictEqual(Object.keys(F.SOURCES).sort(), ['gaziantep', 'konya']);
  for (const s of Object.values(F.SOURCES)) assert.match(s.host, /^acikveri\.(konya|gaziantep)\.bel\.tr$/);
});

/* ---------- Task 2: a GTFS feed in the app's own shapes ---------- */
const path = require('path');
const G = require('../gtfs-city.cjs');
const MINI = path.join(H.DATA, 'test', 'fixtures', 'gtfs-mini');
let _mini = null;
const mini = async () => (_mini ||= await G.parseGtfs(MINI));

test('gtfs: tram lines, one drawn from its shape and one from its stops (no shape)', async () => {
  const L = G.railLines(await mini(), 'testcity');
  assert.deepStrictEqual(L.map(l => l.ref), ['T1', 'T2', 'T3']);
  const [t1, t2] = L;
  assert.deepStrictEqual(Object.keys(t1), ['ref', 'kind', 'color', 'paths', 'stations', 'scope', 'official', 'city'], 'the lines.json shape');
  assert.strictEqual(t1.kind, 'tram');
  assert.deepStrictEqual(t1.paths, [[[37, 37], [37.001, 37.005], [37, 37.01], [37, 37.02]]]);
  assert.deepStrictEqual(t2.paths, [[[37.1, 37], [37.1, 37.02]]], 'no shape: the stops in order');
  assert.deepStrictEqual(t1.stations.map(s => s.name), ['Gar', 'Orta', 'Adliye'], 'the stray combining dot is gone');
  assert.deepStrictEqual(t1.stations[0], { name: 'Gar', lat: 37, lng: 37 });
  assert.strictEqual(t1.scope, 'active'); assert.strictEqual(t1.official, true); assert.strictEqual(t1.city, 'testcity');
});

test('gtfs: a route colour that is not a colour falls back to the tram colour', async () => {
  const L = G.railLines(await mini(), 'x');
  assert.strictEqual(L[0].color, '#FF0000');
  assert.strictEqual(L[1].color, G.KIND_COLOR.tram);
});

test('gtfs: 25:10 counts as 01:10, and T2 runs 05:30 – 01:10', async () => {
  assert.strictEqual(G.secs('25:10:00'), 25 * 3600 + 600);
  assert.strictEqual(G.hhmm(25 * 3600 + 600), '01:10');
  assert.strictEqual(G.lineTiming(await mini()).T2.hours, '05:30 – 01:10');
});

test('gtfs: peak and off-peak headways come from the weekday service; speed from the trip time', async () => {
  const t = G.lineTiming(await mini()).T1;
  assert.strictEqual(t.peak, 10);
  assert.strictEqual(t.off, 30);
  assert.strictEqual(t.hours, '07:00 – 10:30');
  assert.ok(t.spd > 10 && t.spd < 40, 'about 1.9 km in 8 min, so ~14 km/h: ' + t.spd);
});

test('gtfs: bus line 7 of two operators stays two lines, both named with their operator', async () => {
  const B = G.busData(await mini());
  /* review fix 3: two operators whose names start alike (Gaziantep's Özel Halk Otobüsleri (Mavi) and (Sarı)) keep apart */
  assert.deepStrictEqual(B.directory.map(d => d.ref).sort(), ['Alpha 7', 'Beta Halk, Ltd 7', 'Beta Mavi 7']);
  assert.deepStrictEqual(B.directory.map(d => d.op).sort(), ['Alpha Bus', 'Beta Halk, Ltd', 'Beta Mavi']);
});

test('gtfs: the bus files have exactly the İzmir / Kocaeli shapes the app reads', async () => {
  const B = G.busData(await mini());
  const d = B.directory.find(x => x.ref === 'Alpha 7');
  assert.deepStrictEqual(Object.keys(d), ['ref', 'from', 'to', 'id', 'op', 'desc']);
  assert.deepStrictEqual([d.from, d.to], ['Otogar', 'Çarşı']);
  const g = B.graph.find(x => x.ref === 'Alpha 7');
  assert.deepStrictEqual(Object.keys(g), ['ref', 'dir', 'head', 'stops']);
  assert.deepStrictEqual(g.stops, [[37.2, 37, 'Otogar'], [37.2, 37.02, 'Çarşı']]);
  const s = B.schedules['Beta Halk, Ltd 7'][0];
  assert.deepStrictEqual(Object.keys(s), ['dir', 'head', 'wd', 'sat', 'sun']);
  assert.deepStrictEqual(s.wd, { first: '08:00', last: '08:00', hw: null, n: 1 });
  assert.deepStrictEqual(s.sat, { first: '09:00', last: '09:00', hw: null, n: 1 });
  assert.strictEqual(s.sun, null, 'no Sunday service is null, as İstanbul\'s file has it');
  assert.strictEqual(B.schedules['Alpha 7'][0].wd.hw, 20);
  assert.deepStrictEqual(B.geom['Alpha 7'], [[[37.2, 37], [37.2, 37.02]]]);
});

/* ---------- Task 3: fares from the operators' own pages (owner, 12 Dec 2026: "research fares now") ---------- */
const FARES = () => H.json('feed-fares.json');

test('fares: Konya and Gaziantep have a base fare, an official source and the day it was checked', () => {
  const F = FARES();
  assert.strictEqual(F.konya.base, 35);
  assert.match(F.konya.source, /^https:\/\/konyakart\.konya\.bel\.tr\//);
  assert.strictEqual(F.gaziantep.base, 45);
  assert.match(F.gaziantep.source, /^https:\/\/gaziulas\.com\.tr\//);
  assert.match(F.gaziantep.transferSource, /^https:\/\/gaziulas\.com\.tr\/gaziantepkart\/ucretsiz-aktarma-sistemi/);
  for (const c of ['konya', 'gaziantep']) assert.match(F[c].checkedAt, /^\d{4}-\d{2}-\d{2}$/, c);
});

test('fares: the numbers are the published ones (KONYAKART 35 / 15, abonman 2,170 / 565; Gaziantep Kart 45 / 42 / 22.50)', () => {
  const k = FARES().konya.cards, g = FARES().gaziantep.cards;
  assert.deepStrictEqual([k.tam.base, k.indirimli.base, k.abonman.monthly, k.abonmanInd.monthly], [35, 15, 2170, 565]);
  assert.deepStrictEqual([g.tam.base, g.indirimli.base, g.ogrenci.base], [45, 42, 22.5]);
});

test('fares: transfers follow the published rules (Gaziantep: 2nd ride free; Konya: 2nd ride 40% off)', () => {
  const k = FARES().konya.cards, g = FARES().gaziantep.cards;
  assert.deepStrictEqual(g.tam.xfer, [0, 45]);
  assert.deepStrictEqual(k.tam.xfer, [21]);
  assert.deepStrictEqual(k.indirimli.xfer, [9]);
});

test('fares: Başpınar (S06, S07) and Nizip (N01–N05) lines keep their own prices, and those lines exist', () => {
  const L = FARES().gaziantep.lineFares, dir = new Set(H.json('gaziantep-bus-directory.json').map(d => d.ref));
  for (const r of ['S06', 'S07']) assert.deepStrictEqual(L[r], { tam: 59, indirimli: 53, ogrenci: 22.5 }, r);
  for (const r of ['N01', 'N02', 'N03', 'N04', 'N05']) assert.deepStrictEqual(L[r], { tam: 43, indirimli: 34, ogrenci: 21.5 }, r);
  for (const r of Object.keys(L)) assert.ok(dir.has(r), r + ' is not a Gaziantep line');
});

test('fares: every card works in the fare code (a base and a transfer list, or an unlimited pass)', () => {
  for (const [city, f] of Object.entries(FARES()).filter(([, v]) => v && v.cards)) for (const [id, c] of Object.entries(f.cards)) {
    assert.ok(typeof c.label === 'string' && c.label.length > 3, city + '.' + id);
    if (c.unlimited) assert.ok(c.monthly > 0, city + '.' + id);
    else { assert.strictEqual(typeof c.base, 'number', city + '.' + id); assert.ok(Array.isArray(c.xfer), city + '.' + id); }
  }
});

test('fares: the fare notes exist in four languages and name their source', () => {
  const V = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) for (const k of ['fareNoteKon', 'fareNoteGaz']) assert.ok(V[l][k] && V[l][k].length > 40, l + '.' + k);
  assert.match(V.en.fareNoteKon, /Konya/); assert.match(V.en.fareNoteGaz, /Gaziulaş/);
});

/* ---------- Task 4: urban rail from OSM, checked against the operators' own pages (12 Dec 2026) ---------- */
const lines = c => H.json(c + '-lines.json');
const count = (c, ref) => (lines(c).find(l => l.ref === ref) || { stations: [] }).stations.length;

/* V6.0.2a: T2 ships, its 18th stop (Talas Cemil Baba) added from OSM after the operator's own stop list was checked (13 Dec 2026) */
test('rail: Kayseri T1, T2, T3 and T4 with the operator\'s station counts (43, 18, 49, 17)', () => {
  assert.deepStrictEqual(lines('kayseri').map(l => l.ref), ['T1', 'T2', 'T3', 'T4']);
  assert.deepStrictEqual(['T1', 'T2', 'T3', 'T4'].map(r => count('kayseri', r)), [43, 18, 49, 17]);
});

test('rail: Samsun\'s three lines match the operator\'s three stages (21, 15 + Gar, 7 + one shared)', () => {
  assert.deepStrictEqual(lines('samsun').map(l => [l.ref, l.stations.length]), [['1', 21], ['2', 16], ['3', 8]]);
});

test('rail: Boztram has its 20 stations and says it is in Bozüyük', () => {
  const [b] = lines('bilecik');
  assert.strictEqual(b.stations.length, 20);
  assert.strictEqual(b.district, 'bozuyuk');
});

test('rail: every shipped line names the operator page it was checked against (Eskişehir and Adana since V6.0.2c)', () => {
  for (const c of ['kayseri', 'samsun', 'bilecik']) for (const l of lines(c)) {
    assert.match(l.verifiedBy || '', /^https:\/\/www\.(kayseri\.bel\.tr|kayseriulasim\.com|samulas\.com\.tr|bozuyuk\.bel\.tr)\//, c + ' ' + l.ref);
    assert.strictEqual(l.scope, 'active');
  }
  /* V6.0.2c: Eskişehir's lines checked against estram.com.tr's line list, Adana's against its transport portal */
  for (const l of lines('eskisehir')) assert.match(l.verifiedBy || '', /^https:\/\/www\.estram\.com\.tr\//, 'eskisehir ' + l.ref);
  for (const l of lines('adana')) assert.strictEqual(l.verifiedBy, 'https://ulasimbilgi.adana.bel.tr/metro', 'adana ' + l.ref);
});

/* ---------- Task 5: five new full cities ---------- */
const NEW5 = ['konya', 'gaziantep', 'kayseri', 'samsun', 'bilecik'];
const cityFile = id => JSON.parse(H.read('transit_data/city-' + id + '.json'));

test('cities: five new full cities, 70 shells left', () => {
  const ids = Object.keys(H.bootFiles().cities);
  assert.strictEqual(ids.length, 81);
  const shells = ids.filter(id => cityFile(id).city.shell);
  const osm = require('fs').readdirSync(require('path').join(__dirname, '..', 'osm')).filter(f => /^[a-z]+\.json$/.test(f)).map(f => f.slice(0, -5));
  const railOnly = Object.keys(require('../rail-provinces.cjs').RAIL_PROV).filter(id => !osm.includes(id));   // V6.0.2c: Eskişehir
  assert.strictEqual(shells.length, 70 - osm.length - railOnly.length, 'Wave 2: the OpenStreetMap provinces are full too; V6.0.2c: and the rail-only ones');
  for (const id of NEW5) assert.ok(!cityFile(id).city.shell, id + ' is still a shell');
});

test('cities: Konya has its 3 trams with timetable timings, its buses and its fares', () => {
  const f = cityFile('konya'), c = f.city;
  assert.deepStrictEqual(c.lines.filter(l => l.scope === 'active').map(l => l.ref), ['150-A', '150-B', '151-A']);
  assert.strictEqual(c.has.bus, true); assert.strictEqual(c.has.lineTiming, true);
  assert.deepStrictEqual(Object.keys(c.timing).sort(), ['150-A', '150-B', '151-A']);
  assert.ok(f.bus.length >= 160, 'Konya bus directory: ' + f.bus.length);   // V6.0.1: the 10 routes the feed lists with no trip are left out (176 → 166)
  assert.strictEqual(c.fare.base, 35);
  assert.strictEqual(c.label, 'Konya'); assert.strictEqual(c.name, 'KONYA');
});

test('cities: Gaziantep has Gaziray and trams T1–T3, its buses and its fares', () => {
  const f = cityFile('gaziantep'), c = f.city;
  assert.deepStrictEqual(c.lines.filter(l => l.scope === 'active').map(l => l.ref).sort(), ['Gr01', 'T1', 'T2', 'T3']);
  assert.strictEqual(c.lines.find(l => l.ref === 'Gr01').kind, 'suburban');
  assert.ok(f.bus.length >= 160);
  assert.strictEqual(c.fare.lineFares.S06.tam, 59);
});

test('cities: Kayseri, Samsun and Bozüyük have their trams and estimated times (no timetable)', () => {
  for (const id of ['kayseri', 'samsun', 'bilecik']) {
    const c = cityFile(id).city;
    assert.ok(c.lines.length >= 1, id);
    assert.ok(!c.has.lineTiming, id + ' must not claim a timetable');
    assert.ok(!c.has.bus, id + ' has no buses mapped');
  }
});

test('cities: the six original cities\' files are untouched (the V5.2 pin still runs, not skipped)', () => {
  const { pinVerdict, inputHashes } = require('../testkit/wave0-snapshot.cjs');
  const FIX = H.json('test/fixtures/wave0-data-hashes.json');
  /* V6.0.4: the Vision data the weekly job refreshes (planned.yml) is not part of the pin: it changes by design, and with it
     counted every refresh failed here and nothing was published (16 Nov - 14 Dec 2026). planned.test.cjs guards that data.
     23 Dec 2026: the same for accessibility.json (accessibility.yml); step-free.test.cjs guards it. */
  const VISION_INPUTS = new Set(['planned-lines.json', 'planned-registry.json', 'planned-facts-mi.json', 'openings.json', 'accessibility.json']);
  const changed = pinVerdict(FIX, inputHashes(Object.keys(FIX.inputs))).changed.filter(f => !VISION_INPUTS.has(f));
  assert.deepStrictEqual(changed, [], 'an input of the six cities changed');
});

test('provinces: routing modes - the six and Konya/Gaziantep scheduled, Kayseri/Samsun/Bilecik estimated, the rest none', () => {
  const mode = Object.fromEntries(H.json('provinces.json').provinces.map(p => [p.slug, p.routingMode]));
  for (const id of ['istanbul', 'ankara', 'izmir', 'bursa', 'antalya', 'kocaeli', 'konya', 'gaziantep']) assert.strictEqual(mode[id], 'scheduled', id);
  for (const id of ['kayseri', 'samsun', 'bilecik']) assert.strictEqual(mode[id], 'estimated', id);
  assert.strictEqual(mode.bayburt, 'none');
});

test('provenance: the two feeds and the OSM rail are declared, with the feeds\' upload dates', () => {
  const P = H.json('provenance.json').datasets;
  assert.match(P['konya-lines.json'].licence, /CC BY 4\.0/);
  assert.match(P['gaziantep-lines.json'].licence, /Gaziantep Açık Veri Lisansı/);
  /* not pinned to a day: the monthly job (city-gtfs.yml) brings newer feeds, and it runs this suite before it commits */
  for (const c of ['konya', 'gaziantep']) assert.match(P[c + '-lines.json'].publishedAt, /^\d{4}-\d{2}-\d{2}$/, c);
  for (const f of ['kayseri-lines.json', 'samsun-lines.json', 'bilecik-lines.json']) assert.match(P[f].licence, /ODbL/, f);
});

test('worker: the new cities are kept when opened (recent), not at install', () => {
  const pre = H.bootFiles().precache;
  assert.strictEqual(pre.length, 16, 'the six, intercity, the province map and the update notes, the tourist walk (4) and Tourist mode (3)');
  for (const id of NEW5) assert.ok(!pre.some(p => p.includes('city-' + id + '.json')), id);
});

/* a trip that runs out and back in one go (Konya's trams do) is one line of its outbound stations, not a loop of repeats */
test('gtfs: an out-and-back trip becomes its outbound stations, and its path stops at the turn', async () => {
  const t3 = G.railLines(await G.parseGtfs(MINI), 'x').find(l => l.ref === 'T3');
  assert.deepStrictEqual(t3.stations.map(s => s.name), ['Gar', 'Orta', 'Adliye']);
  assert.deepStrictEqual(t3.paths, [[[37, 37], [37, 37.01], [37, 37.02]]]);
});

test('gtfs: Konya\'s trams list each station once', () => {
  for (const l of H.json('konya-lines.json')) {
    const n = l.stations.map(s => s.name);
    assert.strictEqual(new Set(n).size, n.length, l.ref + ' repeats ' + n.filter((x, i) => n.indexOf(x) !== i).join(', '));
  }
});

/* ---- Task 6: what the screen says about where the times and lines come from ---- */
const NOTE = () => new Function(H.read('transit_data/src/24c-province-search.js') + '\nreturn { provNoteFor, provNoteLine };')();
const EN = () => H.i18nValues().en;
test('labels: Kayseri says its times are estimates and that no buses are mapped', () => {
  const N = NOTE(), n = N.provNoteFor(cityFile('kayseri').city);
  assert.deepStrictEqual(n && { kind: n.kind, noBus: n.noBus }, { kind: 'estimated', noBus: true });
  assert.strictEqual(N.provNoteLine(n, 'Kayseri', EN(), 'en'), 'Times in Kayseri are estimates: the operator publishes no timetable. No buses mapped.');
});
const asOfEn = c => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(H.json(c + '-gtfs-meta.json').publishedAt + 'T12:00:00Z'));
test('labels: Konya says "Data as of <its feed\'s date> · Konya Büyükşehir GTFS (CC BY 4.0)"', () => {
  assert.strictEqual(new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date('2026-11-18T12:00:00Z')), '18 Nov 2026');
  const N = NOTE(), n = N.provNoteFor(cityFile('konya').city);
  assert.strictEqual(n && n.kind, 'source');
  assert.strictEqual(N.provNoteLine(n, 'Konya', EN(), 'en'), 'Data as of ' + asOfEn('konya') + ' · Konya Büyükşehir GTFS (CC BY 4.0)');
  assert.strictEqual(N.provNoteLine(N.provNoteFor(cityFile('gaziantep').city), 'Gaziantep', EN(), 'en'), 'Data as of ' + asOfEn('gaziantep') + ' · Gaziantep Büyükşehir GTFS (Gaziantep Açık Veri Lisansı)');
});
test('labels: the six cities and the shells keep what they showed', () => {
  const N = NOTE();
  for (const id of ['istanbul', 'antalya', 'bursa']) assert.strictEqual(N.provNoteFor(cityFile(id).city), null, id);
  /* a tier-4 shell: "local buses are not in open data yet" (Eskişehir was the example until V6.0.2c shipped its trams) */
  assert.strictEqual(N.provNoteFor(cityFile('bayburt').city).kind, 'opendata');
});

/* the cities from feeds have no land-use or places file yet (a later update): the page must not ask for one (a 404 per visit) */
test('feeds: a city from a feed asks for no land-use or places file it does not have', () => {
  for (const id of ['konya', 'gaziantep', 'kayseri', 'samsun', 'bilecik']) {
    assert.strictEqual(cityFile(id).city.fromFeed, true, id);
    for (const pre of ['landuse-', 'places-']) assert.ok(!require('fs').existsSync(require('path').join(__dirname, '..', pre + id + '.json')), pre + id + ' exists: drop the gate');
  }
  /* and its Alerts card says "No live alerts" (no notices are read for it), not "network running normally" */
  for (const f of ['08-basemap.js', '06b-gazetteer.js', '17-boot.js']) assert.match(H.read('transit_data/src/' + f), /CITY\.shell \|\| CITY\.fromFeed/, f);
});

/* ---- Task 7: the monthly refresh ---- */
test('refresh: each feed file\'s provenance carries the feed\'s own date and link, and the processor keeps them in step', () => {
  const prov = H.json('provenance.json').datasets;
  for (const c of ['konya', 'gaziantep']) {
    const m = H.json(c + '-gtfs-meta.json');
    for (const f of ['lines', 'timing', 'bus-directory', 'bus-graph', 'bus-schedules', 'bus-geom'])
      assert.deepStrictEqual([prov[c + '-' + f + '.json'].publishedAt, prov[c + '-' + f + '.json'].url], [m.publishedAt, m.url], c + '-' + f);
  }
  assert.match(H.read('transit_data/process-city-gtfs.cjs'), /provenance\.json/, 'process-city-gtfs.cjs does not update provenance.json');
});
test('refresh: the monthly job fetches and processes both cities, tests, and commits their files and the city files', () => {
  const y = H.read('.github/workflows/city-gtfs.yml');
  assert.match(y, /cron:/);
  for (const c of ['konya', 'gaziantep']) assert.match(y, new RegExp(c));
  assert.match(y, /fetch-city-gtfs\.cjs/); assert.match(y, /process-city-gtfs\.cjs/); assert.match(y, /npm test/);
  assert.match(y, /"\$code" -eq 2/, 'exit 2 (portal out of reach) must be a warning, not a failure');
  assert.match(y, /transit_data\/provenance\.json/);
});
test('refresh: the fetcher runs curl by the name the machine has (curl.exe only on Windows; the job runs on Linux)', () => {
  const src = H.read('transit_data/fetch-city-gtfs.cjs');
  assert.match(src, /process\.platform === 'win32' \? 'curl\.exe' : 'curl'/);
});

/* Bozüyük publishes no fare: a trip there is priced at nothing (no "NaN ₺"), and says so */
test('fares: a city with no published fare prices a trip at nothing and says so', () => {
  const src = H.read('transit_data/src/02-settings.js'), at = src.indexOf('function estimateFare(it){');
  let i = src.indexOf('{', at), depth = 0;
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  const known = src.slice(src.indexOf('function fareKnown(){'), at);
  const estimateFare = new Function('FARE', known + src.slice(at, i + 1) + '\nreturn estimateFare;')({});
  const f = estimateFare({ steps: [{ type: 'walk' }, { type: 'ride', ref: 'Boztram' }] });
  assert.deepStrictEqual([f.tl, f.taps, f.noFare], [0, 0, true]);
});

/* ---- final review fixes ---- */
test('review: every bus line of a feed city has a name of its own (a clash would merge two timetables)', () => {
  for (const c of ['konya', 'gaziantep']) {
    const refs = H.json(c + '-bus-directory.json').map(d => d.ref);
    assert.deepStrictEqual(refs.filter((r, i) => refs.indexOf(r) !== i), [], c);
  }
});
test('review: a portal answer with no date is refused, not shipped as "undefined"', () => {
  const F = require('../fetch-city-gtfs.cjs');
  assert.throws(() => F.metaFor('konya', { license_title: 'x', name: 'y' }, { url: 'https://a/b.zip' }, '2026-12-12T00:00:00Z'), /date/);
});
test('review: the credits name every fare page the fares come from', () => {
  const s = H.json('provenance.json').datasets['feed-fares.json'].source;
  for (const host of ['konyakart.konya.bel.tr', 'gaziulas.com.tr', 'kayseriulasim.com', 'samulas.com.tr']) assert.ok(s.includes(host), host);
});
test('review: where no fare is published, no screen shows a price, the Cheapest sort or another city\'s fare note', () => {
  const src = f => H.read('transit_data/src/' + f);
  assert.match(src('02-settings.js'), /function fareKnown\(\)/);
  assert.ok(src('13-planner.js').includes(".filter(sv=> sv[0]!=='fare' || fareKnown())"), 'the Cheapest chip');
  const al = src('14-alerts.js');
  assert.ok((al.match(/fareKnown\(\)/g) || []).length >= 4, 'print sheet (figure, total, note) and share text');
  assert.ok(al.includes("(fareKnown() ? ` · ${advFareTotal().tl} ₺` : '')"), 'share text');
  assert.ok((src('19-assistant.js').match(/fareKnown\(\)/g) || []).length >= 2, 'the assistant: fare_info and the quick fare answer');
  const V = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(V[l].fareNone, l + ': fareNone');
});

/* ---- the bot review on PR #56 ---- */
test('review: Eskişehir and Adana were kept apart until checked; V6.0.2c checked and ships them, every line with its operator page', () => {
  const P = require('../process-city.cjs');
  assert.ok(('eskisehir' in P.CITY_LINES) && ('adana' in P.CITY_LINES));
  assert.deepStrictEqual(P.NOT_SHIPPED, {});
  for (const c of ['eskisehir', 'adana', 'sakarya']) for (const l of P.CITY_LINES[c]) assert.match(l.verifiedBy, /^https:\/\//, c + ' ' + l.ref);
});
test('review: a GTFS stop with no coordinates is left out, never placed at 0,0', async () => {
  const g = await G.parseGtfs(MINI);
  assert.ok(!g.stops.has('S9'), 'S9 has blank coordinates');
  for (const s of g.stops.values()) assert.ok(s.lat !== 0 && s.lng !== 0);
});
