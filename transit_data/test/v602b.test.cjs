'use strict';
/* V6.0.2b: buses from Trabzon and Balıkesir open data, 14 Dec 2026 (plan docs/superpowers/plans/2026-12-14-v6-0-2b.md). */
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const path = require('node:path');
const H = require('../testkit/helpers.cjs');
/* loaded through H.read, so the break-check (verify-suite.cjs, RAYNET_FILES) can hand the suite a broken copy */
const OD = (() => { const m = { exports: {} }; new Function('module', 'exports', 'require', H.read('transit_data/opendata-bus.cjs'))(m, m.exports, require); return m.exports; })();

/* a point `m` metres east/north of (lat0, lng0) */
const R = 6371000, D2R = Math.PI / 180;
const off = (lat0, lng0, east, north) => [lat0 + north / R / D2R, lng0 + east / (R * Math.cos(lat0 * D2R)) / D2R];
const A = [41, 39.7];

/* ---- Task 1: the library ---- */
test('v602b: a stop is matched to a route only within 20 m on its right-hand side, in ride order', () => {
  const shape = [A, off(A[0], A[1], 1000, 0)];                    // eastbound: right-hand side is south
  const stops = [
    [...off(A[0], A[1], 700, -10), 'RIGHT LATE'],
    [...off(A[0], A[1], 200, -10), 'RIGHT EARLY'],
    [...off(A[0], A[1], 400, 10), 'LEFT'],
    [...off(A[0], A[1], 500, -30), 'TOO FAR'],
  ];
  assert.deepStrictEqual(OD.snapStops(shape, stops, { maxM: 20, side: 'right' }).map(s => s[2]), ['RIGHT EARLY', 'RIGHT LATE']);
  assert.deepStrictEqual(OD.snapStops(shape, stops, { maxM: 20, side: 'any' }).map(s => s[2]), ['RIGHT EARLY', 'LEFT', 'RIGHT LATE']);
  /* an L-shaped route: a stop inside its bounding box but 500 m from both legs is not on it */
  const ell = [A, off(A[0], A[1], 1000, 0), off(A[0], A[1], 1000, -1000)];
  assert.deepStrictEqual(OD.snapStops(ell, [[...off(A[0], A[1], 500, -500), 'MIDDLE'], [...off(A[0], A[1], 990, -600), 'ON THE BEND']], { maxM: 20, side: 'right' }).map(s => s[2]), ['ON THE BEND']);
});

test('v602b: line names compare equal across spacing, brackets, dash style, HATTI / GİDİŞ / DÖNÜŞ and underscores', () => {
  assert.strictEqual(OD.normLine('T.T.M - MACARLAR HATTI GİDİŞ'), OD.normLine('T.T.M-MACARLAR'));
  assert.strictEqual(OD.normLine('AYVALIK-ALİÇETİNKAYA-ÇAMLIK (LAKA )'), OD.normLine('AYVALIK – ALİÇETİNKAYA - ÇAMLIK(LAKA)'));
  assert.strictEqual(OD.normLine('TERMINAL_T.T.M._DONUS'), OD.normLine('TERMINAL T.T.M.'));
  assert.notStrictEqual(OD.normLine('B7 DİNKÇİLER'), OD.normLine('B7 GÖÇMEN KONUTLARI'));
  assert.strictEqual(OD.displayName('Edremit - Avcılar Hattı'), 'Edremit - Avcılar', 'the words go in any casing');
  assert.strictEqual(OD.displayName('B4 A HATTI GİDİŞ'), 'B4 A');
});

test('v602b: a line code is read from the start of a name', () => {
  assert.strictEqual(OD.lineCode('D9A T.T.M.-PLEVNE 2 RİNG'), 'D9A');
  assert.strictEqual(OD.lineCode('46GB TTM-BAHÇELİEVLER'), '46GB');
  assert.strictEqual(OD.lineCode('K5'), 'K5');
  assert.strictEqual(OD.lineCode('T.T.M-MACARLAR'), null);
  assert.strictEqual(OD.lineCode('AYVALIK-MUTLUKÖY'), null);
});

/* a minimal .xlsx: one sheet of shared strings, built here so the reader is tested on real zip bytes */
function makeXlsx(rows) {
  const strs = [], idx = s => { let i = strs.indexOf(s); if (i < 0) { strs.push(s); i = strs.length - 1; } return i; };
  const sheet = '<worksheet><sheetData>' + rows.map((r, ri) => '<row r="' + (ri + 1) + '">' +
    r.map((v, ci) => '<c r="' + String.fromCharCode(65 + ci) + (ri + 1) + '" t="s"><v>' + idx(v) + '</v></c>').join('') + '</row>').join('') + '</sheetData></worksheet>';
  const sst = '<sst>' + strs.map(s => '<si><t>' + s.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</t></si>').join('') + '</sst>';
  const files = [['xl/worksheets/sheet1.xml', sheet], ['xl/sharedStrings.xml', sst]];
  const locals = [], centrals = []; let offset = 0;
  for (const [name, text] of files) {
    const raw = Buffer.from(text, 'utf8'), comp = zlib.deflateRawSync(raw), nm = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, nm, comp); centrals.push(ch, nm); offset += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
test('v602b: the XLSX reader reads the first sheet\'s rows, shared strings resolved', () => {
  const rows = OD.readXlsxRows(makeXlsx([['ID', 'İlçe Adı'], ['1', 'EDREMİT'], ['2', 'K&R <x>']]));
  assert.deepStrictEqual(rows, [{ A: 'ID', B: 'İlçe Adı' }, { A: '1', B: 'EDREMİT' }, { A: '2', B: 'K&R <x>' }]);
});

/* a tiny KML in the portal's shape: nested folders, SimpleData on some placemarks */
const pm = (name, coords, data) => '<Placemark><name>' + name + '</name>' + (data ? '<ExtendedData><SchemaData>' +
  Object.entries(data).map(([k, v]) => '<SimpleData name="' + k + '">' + v + '</SimpleData>').join('') + '</SchemaData></ExtendedData>' : '') +
  '<LineString><coordinates>' + coords.map(c => c[1] + ',' + c[0] + ',0').join(' ') + '</coordinates></LineString></Placemark>';
const folder = (name, inner) => '<Folder><name>' + name + '</name>' + inner + '</Folder>';
test('v602b: the KML reader keeps folders, names, SimpleData and line coordinates as [lat, lng]', () => {
  const k = '<kml><Document><name>doc</name>' + folder('TOP', folder('MERKEZ', pm('X GİDİŞ', [[39.6, 27.9], [39.61, 27.91]], { Hat_Adi: 'X HATTI' }))) + '</Document></kml>';
  const out = OD.parseKml(k);
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual(out[0].path, ['TOP', 'MERKEZ']);
  assert.strictEqual(out[0].name, 'X GİDİŞ');
  assert.strictEqual(out[0].data.Hat_Adi, 'X HATTI');
  assert.deepStrictEqual(out[0].lines, [[[39.6, 27.9], [39.61, 27.91]]]);
});

/* Balıkesir: a line is used only when the stop file names it; Bandırma is left to OSM; a bare unique code joins */
function balFixture() {
  const B = [39.64, 27.88];
  const east = n => [B, off(B[0], B[1], n, 0)], west = n => [off(B[0], B[1], n, 0), B];
  const k = '<kml><Document>' +
    folder('BTT', folder('MERKEZ',
      folder('T.T.M - MACARLAR HATTI', pm('T.T.M - MACARLAR HATTI GİDİŞ', east(800)) + pm('T.T.M - MACARLAR HATTI DÖNÜŞ', west(800))) +
      folder('D5', pm('D5 GİDİŞ', east(600)) + pm('D5 DÖNÜŞ', west(600))) +
      folder('KİMSE YOK', pm('KİMSE YOK GİDİŞ', east(500))) +
      /* the city lines sit straight in a category folder, each placemark named "<code> HATTI GİDİŞ" (as in the real file) */
      folder('ŞEHİR İÇİ HATLARIMIZ', pm('K5 HATTI GİDİŞ', east(900)) + pm('K5 HATTI DÖNÜŞ', west(900)) +
        pm('B7 HATTI GİDİŞ DİNKÇİLER', east(500)) + pm('B4 A HATTI GİDİŞ', east(700)) + pm('B4 HATTI GİDİŞ', east(650)))) +
      folder('BANDIRMA', folder('BANDIRMA HAT', pm('BANDIRMA HAT GİDİŞ', [[40.35, 27.96], [40.36, 27.97]])))) +
    '</Document></kml>';
  const at = (e, n) => { const p = off(B[0], B[1], e, n); return 'POINT (' + p[1] + ' ' + p[0] + ')'; };
  const rows = [
    { A: 'ID', B: 'İlçe Adı', E: 'Durak Adı', F: 'Duraktan Geçen Hatlar', G: 'Koordinat' },
    { A: '1', B: 'KARESİ', E: 'BİR', F: 'T.T.M-MACARLAR HATTI,<br/> D5 T.T.M.-HASAN BASRİ ÇANTAY RİNG', G: at(100, -8) },
    { A: '2', B: 'KARESİ', E: 'İKİ', F: 'T.T.M-MACARLAR HATTI', G: at(500, -8) },
    { A: '3', B: 'KARESİ', E: 'KARŞI', F: 'T.T.M-MACARLAR HATTI', G: at(300, 8) },
    { A: '3b', B: 'KARESİ', E: 'DÖRT', F: 'T.T.M-MACARLAR HATTI', G: at(700, 8) },
    { A: '4', B: 'KARESİ', E: 'ÜÇ', F: 'D5 T.T.M.-HASAN BASRİ ÇANTAY RİNG', G: at(400, -8) },
    { A: '5', B: 'KARESİ', E: 'UZAK', F: 'T.T.M-MACARLAR HATTI', G: at(400, -400) },
    { A: '6', B: 'KARESİ', E: 'B7 DURAK', F: 'B7 T.T.M.-GÖÇMEN KONUTLARI RİNG', G: at(200, -8) },
    { A: '6b', B: 'KARESİ', E: 'K5 A', F: 'K5 T.T.M.-ATATÜRK MAH. RİNG,<br/> B4A T.T.M.-KUVA-Yİ MİLLİYE 2 RİNG', G: at(150, -8) },
    { A: '6c', B: 'KARESİ', E: 'K5 B', F: 'K5 T.T.M.-ATATÜRK MAH. RİNG,<br/> B4A T.T.M.-KUVA-Yİ MİLLİYE 2 RİNG', G: at(450, -8) },
    { A: '7', B: 'BANDIRMA', E: 'LİMAN', F: 'BANDIRMA HAT', G: 'POINT (27.965 40.355)' },
    /* filed under another district but on the Bandırma route: the route itself must stay out */
    { A: '8', B: 'KARESİ', E: 'YOLDA 1', F: 'BANDIRMA HAT', G: 'POINT (27.962 40.352)' },
    { A: '9', B: 'KARESİ', E: 'YOLDA 2', F: 'BANDIRMA HAT', G: 'POINT (27.966 40.356)' },
  ];
  return OD.buildBalikesir(k, rows);
}
test('v602b: Balıkesir keeps only the lines its stop file names, never Bandırma, and joins a bare unique code', () => {
  const r = balFixture();
  assert.deepStrictEqual(r.dir.map(d => [d.ref, d.desc]).sort(), [
    ['B4A', 'B4A T.T.M.-KUVA-Yİ MİLLİYE 2 RİNG'], ['D5', 'D5 T.T.M.-HASAN BASRİ ÇANTAY RİNG'], ['K5', 'K5 T.T.M.-ATATÜRK MAH. RİNG'],
    ['T.T.M - MACARLAR', 'T.T.M - MACARLAR']], 'used lines: a code join is shown by the stop file\'s fuller name');
  assert.ok(!r.graph.some(g => g.stops.some(s => s[0] > 40.2)), 'a Bandırma stop was used');
  assert.deepStrictEqual(r.report.code.map(p => p[1]).sort(), ['B4 A HATTI GİDİŞ', 'D5 GİDİŞ', 'K5 HATTI GİDİŞ'], 'each code join is reported with the route name it joined');
  assert.ok(r.report.unmatched.includes('B7 T.T.M.-GÖÇMEN KONUTLARI RİNG'), 'B7 has a name of its own on the route side, so it is not joined');
  assert.deepStrictEqual(r.graph.filter(g => g.ref === 'K5').map(g => g.dir), [0], 'K5: both its stops are on the outbound side');
  const mac = r.dir.find(d => d.desc === 'T.T.M - MACARLAR');
  const out = r.graph.find(g => g.ref === mac.ref && g.dir === 0);
  assert.deepStrictEqual(out.stops.map(s => s[2]), ['BİR', 'İKİ'], 'outbound: its right-hand stops in order');
  const back = r.graph.find(g => g.ref === mac.ref && g.dir === 1);
  assert.deepStrictEqual(back.stops.map(s => s[2]), ['DÖRT', 'KARŞI'], 'return: the stops across the road, in its own ride order');
  assert.ok(r.report.dropped >= 1, 'a stop 400 m off both directions is dropped and counted');
});

/* Trabzon: "<ref> <name> G|D", stop names lose their code prefix */
test('v602b: Trabzon directions come from G / D features, stops matched by position with their code prefix removed', () => {
  const T = [41.0, 39.7];
  const line = (name, pts) => ({ type: 'Feature', properties: { Name: name }, geometry: { type: 'MultiLineString', coordinates: [pts.map(p => [p[1], p[0], 0])] } });
  const stop = (name, p) => ({ type: 'Feature', properties: { Name: name }, geometry: { type: 'Point', coordinates: [p[1], p[0], 0] } });
  const hat = { type: 'FeatureCollection', features: [
    line('103 KARSIYAKA-SAHİL PERON G', [T, off(T[0], T[1], 1000, 0)]),
    line('103 KARSIYAKA-SAHİL PERON D', [off(T[0], T[1], 1000, 0), T]),
  ] };
  const durak = { type: 'FeatureCollection', features: [
    stop('1001 FARABİ SON DURAK', off(T[0], T[1], 100, -8)),
    stop('1002 ATAPARK 1', off(T[0], T[1], 600, -8)),
    stop('1003 ATAPARK 2', off(T[0], T[1], 600, 8)),
  ] };
  const r = OD.buildTrabzon(hat, durak);
  assert.deepStrictEqual(r.dir.map(d => [d.ref, d.desc]), [['103', 'KARSIYAKA-SAHİL PERON']]);
  assert.deepStrictEqual(r.graph.find(g => g.dir === 0).stops.map(s => s[2]), ['FARABİ SON DURAK', 'ATAPARK 1']);
  const back = r.graph.find(g => g.dir === 1);
  assert.ok(!back, 'a direction with fewer than 2 stops stays out of the graph');
  assert.strictEqual(r.geom['103'].length, 2, 'both shapes are still drawn');
  assert.strictEqual(r.dir[0].src, 'od');
});

/* ---- Task 2: the processed files (opendata/<slug>.json, committed; the raw downloads are not) ---- */
const odFile = slug => JSON.parse(H.read('transit_data/opendata/' + slug + '.json'));
test('v602b: Trabzon has all 117 official lines, every direction with at least two stops, stop names kept', () => {
  const o = odFile('trabzon');
  assert.strictEqual(o.mode, 'replace');
  assert.strictEqual(o.bus.dir.length, 117);
  assert.ok(o.bus.graph.length >= 200, 'directions: ' + o.bus.graph.length);
  for (const g of o.bus.graph) {
    assert.ok(g.stops.length >= 2, g.ref + '/' + g.dir + ' has ' + g.stops.length + ' stops');
    for (const s of g.stops) assert.ok(s[2] && !/^\d+$/.test(s[2]), 'a stop with no name, or only its code: ' + s[2]);   // "15 TEMMUZ …" is a real name
  }
  assert.ok(o.bus.dir.every(d => d.src === 'od' && o.bus.geom[d.ref]), 'every line is open data and has a shape');
  assert.strictEqual(o.source.publishedAt, '2026-03-31');
  assert.strictEqual(o.source.licenceUrl, 'https://acikveri.trabzon.bel.tr/license');
});
test('v602b: Balıkesir adds city and district lines, none of them in Bandırma, each in the graph with at least two stops', () => {
  const o = odFile('balikesir');
  assert.strictEqual(o.mode, 'add');
  assert.ok(o.bus.dir.length >= 40, 'lines: ' + o.bus.dir.length);
  const inGraph = new Set(o.bus.graph.map(g => g.ref));
  for (const d of o.bus.dir) assert.ok(inGraph.has(d.ref), d.ref + ' is listed but cannot be routed');
  for (const g of o.bus.graph) {
    assert.ok(g.stops.length >= 2);
    for (const s of g.stops) assert.ok(s[0] < 40.2, g.ref + ': a stop in Bandırma (' + s[0] + ')');
  }
  for (const ref of ['K1', 'D5', 'B4A', 'G1A']) assert.ok(inGraph.has(ref), 'city line ' + ref);
  assert.strictEqual(new Set(o.bus.dir.map(d => d.ref)).size, o.bus.dir.length, 'a ref used twice');
  assert.strictEqual(o.source.publishedAt, '2025-01-08');
  assert.ok(!JSON.stringify(o).includes('Ucret'), 'no fare from the January 2025 table');
});

/* ---- Task 3: the build merges the open data into the province's buses ---- */
test('v602b: mergeBus replaces, adds, and refuses a ref used twice', () => {
  const base = { dir: [{ ref: '5', id: 0 }], graph: [{ ref: '5', dir: 0, stops: [] }], sched: {}, geom: { '5': [[[1, 2]]] } };
  const od = mode => ({ mode, bus: { dir: [{ ref: 'K1', id: 0, src: 'od' }], graph: [{ ref: 'K1', dir: 0, stops: [] }], geom: { K1: [[[3, 4]]] } } });
  const rep = OD.mergeBus(base, od('replace'));
  assert.deepStrictEqual(rep.dir.map(d => d.ref), ['K1']);
  const add = OD.mergeBus(base, od('add'));
  assert.deepStrictEqual(add.dir.map(d => [d.ref, d.id]), [['5', 0], ['K1', 1]]);
  assert.deepStrictEqual(Object.keys(add.geom).sort(), ['5', 'K1']);
  assert.deepStrictEqual(add.sched, {});
  assert.deepStrictEqual(OD.mergeBus(null, od('add')).dir.map(d => d.ref), ['K1'], 'no OSM buses to add to');
  const clash = { mode: 'add', bus: { dir: [{ ref: '5', id: 0 }], graph: [], geom: {} } };
  assert.throws(() => OD.mergeBus(base, clash), /5/);
});
const builtCity = id => JSON.parse(H.read('transit_data/city-' + id + '.json'));
test('v602b: Trabzon\'s built city has the 117 official lines and says where they come from', () => {
  const f = builtCity('trabzon');
  assert.strictEqual(f.bus.length, 117);
  assert.ok(f.bus.every(d => d.src === 'od'));
  assert.strictEqual(f.city.busSource, 'od');
  assert.deepStrictEqual(f.city.openData, { label: 'Trabzon Büyükşehir Belediyesi Açık Veri', asOf: '2026-03-31', lines: 117, how: 'position',
    licenceUrl: 'https://acikveri.trabzon.bel.tr/license' });
  assert.ok(f.city.osm, 'still an OpenStreetMap province for its stations and terminals');
  assert.strictEqual(f.city.osmCounts.bus, 0, 'the OSM buses it had are replaced, so the note must not count them');
  const data = JSON.parse(H.read('transit_data/bus-data-trabzon.json'));
  assert.strictEqual(data.graph.length, odFile('trabzon').bus.graph.length);
});
test('v602b: Balıkesir\'s built city keeps Bandırma\'s OSM lines and adds the open-data ones', () => {
  const f = builtCity('balikesir'), od = f.bus.filter(d => d.src === 'od'), osm = f.bus.filter(d => d.src !== 'od');
  assert.strictEqual(od.length, odFile('balikesir').bus.dir.length);
  assert.ok(osm.length >= 20, 'OSM lines kept: ' + osm.length);
  for (const r of ['5', '2', 'ATIL']) assert.ok(osm.some(d => d.ref === r), 'Bandırma line ' + r);
  assert.strictEqual(f.city.busSource, 'osm');
  assert.strictEqual(f.city.openData.how, 'named');
  assert.strictEqual(f.city.openData.asOf, '2025-01-08');
  assert.strictEqual(new Set(f.bus.map(d => d.ref)).size, f.bus.length, 'a ref used twice');
});
test('v602b: the open-data sources are declared in provenance as official', () => {
  const p = JSON.parse(H.read('transit_data/provenance.json')).datasets['opendata-sources.json'];
  assert.ok(p, 'opendata-sources.json has no provenance entry');
  assert.strictEqual(p.kind, 'official');
  for (const k of ['covers', 'covers_tr', 'covers_ar', 'covers_fr']) assert.ok(p[k], k);
});

/* ---- Task 4: what the screen says ---- */
const vmm = require('node:vm');
function fnOf(file, name) {
  const s = H.read('transit_data/src/' + file), at = s.search(new RegExp('function ' + name + '\\('));
  assert.ok(at >= 0, name + ' not in ' + file);
  let i = s.indexOf('{', at), d = 0;
  for (; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) break; }
  return s.slice(at, i + 1);
}
const NOTE_KEYS = ['provDataAsOf', 'provOsmBus1', 'provOsmBusN', 'provOsmTrolley1', 'provOsmTrolleyN', 'provOsmFerry1', 'provOsmFerryN', 'provOsmNoBus',
  'provOsmEstimated', 'provMapOnly', 'provNoteEstimated', 'provNoBusMapped', 'provNoteOpenData', 'provNoteLater', 'provOdBusN', 'provOdPosition', 'provOdNamed', 'provOdEstimated'];
function noteFor(id, lang) {
  const ctx = {}; vmm.createContext(ctx);
  vmm.runInContext(['provFmtDate', 'provNoteFor', 'provNoteLine'].map(n => fnOf('24c-province-search.js', n)).join('\n') +
    '\nthis.provNoteFor = provNoteFor; this.provNoteLine = provNoteLine;', ctx);
  const V = H.i18nValues()[lang], W = {}; for (const k of NOTE_KEYS) W[k] = V[k];
  const c = builtCity(id).city;
  return ctx.provNoteLine(ctx.provNoteFor(c), c.label, W, lang);
}
test('v602b: Trabzon\'s note names the open data, its date and how stops were placed, and is not called community-mapped', () => {
  const s = noteFor('trabzon', 'en');
  assert.match(s, /117 bus lines from Trabzon Büyükşehir Belediyesi Açık Veri \(31 Mar 2026\)/);
  assert.ok(s.includes(H.i18nValues().en.provOdPosition), s);
  assert.ok(!s.includes(H.i18nValues().en.provOsmEstimated), 'called community-mapped: ' + s);
  assert.ok(!s.includes(H.i18nValues().en.provOsmNoBus), 'says no buses: ' + s);
  assert.ok(s.includes(H.i18nValues().en.provOdEstimated), 'says its times are estimates: ' + s);
});
test('v602b: Balıkesir\'s note counts the OSM lines and the open-data lines, each with its own source', () => {
  const s = noteFor('balikesir', 'en');
  assert.match(s, /bus lines/);
  assert.match(s, /52 bus lines from Balıkesir Büyükşehir Belediyesi Açık Veri \(8 Jan 2025\)/);
  assert.ok(s.includes(H.i18nValues().en.provOdNamed), s);
  assert.ok(s.includes(H.i18nValues().en.provOsmEstimated), 'the OSM lines are still called community-mapped: ' + s);
});
test('v602b: an OSM-only province\'s note is unchanged', () => {
  const s = noteFor('manisa', 'en');
  assert.ok(!/Açık Veri/.test(s), s);
  assert.ok(s.includes(H.i18nValues().en.provOsmEstimated));
});
test('v602b: the bus list says where open-data lines come from, and the OSM note stays only where OSM lines remain', () => {
  const ctx = {}; vmm.createContext(ctx);
  vmm.runInContext(fnOf('24c-province-search.js', 'provFmtDate') + '\n' + fnOf('16-intercity.js', 'busSourceNotes') + '\nthis.busSourceNotes = busSourceNotes;', ctx);
  const V = H.i18nValues().en, t = k => V[k];
  const tz = ctx.busSourceNotes(builtCity('trabzon').city, t, 'en'), bl = ctx.busSourceNotes(builtCity('balikesir').city, t, 'en');
  assert.strictEqual(tz.length, 1, 'Trabzon: one note');
  assert.match(tz[0], /117 lines come from Trabzon Büyükşehir Belediyesi Açık Veri, 31 Mar 2026/);
  assert.ok(tz[0].includes(V.busOdPosition));
  assert.strictEqual(bl.length, 2, 'Balıkesir: the OSM note and the open-data note');
  assert.strictEqual(bl[0], V.busOsmNoteProv);
  assert.ok(bl[1].includes(V.busOdNamed));
  assert.deepStrictEqual([...ctx.busSourceNotes(builtCity('manisa').city, t, 'en')], [V.busOsmNoteProv]);   // spread: an array from the vm realm
});
test('v602b: every new word is in all four languages', () => {
  const V = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) for (const k of ['provOdBusN', 'provOdPosition', 'provOdNamed', 'provOdEstimated', 'busOdNote', 'busOdPosition', 'busOdNamed'])
    assert.ok(V[l][k], l + '.' + k);
});

/* ---- Task 5: credits (both licences require attribution with a link to the licence) ---- */
test('v602b: the credits pages (EN and TR) and DATA-SOURCES.md credit both portals with a link to their licence', () => {
  for (const f of ['legal/credits.html', 'legal/credits.tr.html', 'DATA-SOURCES.md']) {
    const s = H.read(f);
    for (const url of ['https://acikveri.trabzon.bel.tr/license', 'https://acikveri.balikesir.bel.tr/license']) assert.ok(s.includes(url), f + ' lacks ' + url);
    assert.ok(/Trabzon Büyükşehir/.test(s) && /Balıkesir Büyükşehir/.test(s), f + ' does not name both municipalities');
  }
});
