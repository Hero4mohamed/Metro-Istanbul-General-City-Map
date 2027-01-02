'use strict';
/* V6.0.2c: Adana M1, Sakarya ADARAY, Eskişehir EsTram, 14 Dec 2026 (plan docs/superpowers/plans/2026-12-14-v6-0-2c.md). */
const test = require('node:test');
const assert = require('node:assert');
const H = require('../testkit/helpers.cjs');
/* loaded through H.read, so the break-check (verify-suite.cjs, RAYNET_FILES) can hand the suite a broken copy */
const path = require('node:path');
const load = f => {   // a module's own relative requires and __dirname resolve beside it, as they would for node
  const dir = path.join(__dirname, '..', '..', path.dirname(f)), req = m => require(m.startsWith('.') ? path.join(dir, m) : m);
  const m = { exports: {} }; new Function('module', 'exports', 'require', '__dirname', H.read(f))(m, m.exports, req, dir); return m.exports;
};
const RL = load('transit_data/rail-lines.cjs');

/* a point `east`/`north` metres from (lat0, lng0) */
const R = 6371000, D2R = Math.PI / 180;
const off = (lat0, lng0, east, north) => [lat0 + north / R / D2R, lng0 + east / (R * Math.cos(lat0 * D2R)) / D2R];
const A = [39.77, 30.5];
const st = (name, ll) => ({ name, lat: ll[0], lng: ll[1] });

/* ---- Task 1: the line options ---- */
test('v602c: Turkish title case keeps İ and ı right', () => {
  assert.strictEqual(RL.trTitle('ANADOLU LİSESİ'), 'Anadolu Lisesi');
  assert.strictEqual(RL.trTitle('İSTİKLAL'), 'İstiklal');
  assert.strictEqual(RL.trTitle('AKINCILAR'), 'Akıncılar');
  assert.strictEqual(RL.trTitle('YEŞİLYURT'), 'Yeşilyurt');
  assert.strictEqual(RL.trTitle('YENİ TERMİNAL'), 'Yeni Terminal');
});
test('v602c: an operator station name loses its İSTASYONU / GAR word', () => {
  assert.strictEqual(RL.portalName('HASTANE İSTASYONU'), 'Hastane');
  assert.strictEqual(RL.portalName('A1 - MİTHATPAŞA GAR'), 'Mithatpaşa');
  assert.strictEqual(RL.portalName('A1 - OTUZİKİEVLER İSTASYONU'), 'Otuzikievler');
  assert.strictEqual(RL.portalName('A1 - YENİ TERMİNAL'), 'Yeni Terminal');
});
test('v602c: stops are taken by position within 30 m of the track, one per name, in ride order', () => {
  const track = [A, off(A[0], A[1], 1000, 0)];
  const pool = [
    st('Late', off(A[0], A[1], 800, 8)),
    st('Early', off(A[0], A[1], 100, -12)),
    st('Early', off(A[0], A[1], 104, 12)),          // the other platform: same stop
    st('Far', off(A[0], A[1], 500, 45)),
    st('Past the end', off(A[0], A[1], 1060, 0)),   // beyond the track's end
  ];
  assert.deepStrictEqual(RL.nearStops(track, pool, 30).map(s => s.name), ['Early', 'Late']);
  /* names that sort the other way round: the order is the track's, not the alphabet's */
  assert.deepStrictEqual(RL.nearStops(track, [st('Akasya', off(A[0], A[1], 900, 5)), st('Zeytin', off(A[0], A[1], 50, 5))], 30).map(s => s.name), ['Zeytin', 'Akasya']);
});
test('v602c: a stop of a parallel line 40 m away is not taken', () => {
  const track = [A, off(A[0], A[1], 1000, 0)];
  assert.deepStrictEqual(RL.nearStops(track, [st('Parallel', off(A[0], A[1], 500, 40))], 30), []);
});
test('v602c: a line whose ends are not the operator’s ends is refused', () => {
  const s = [{ name: 'Otogar' }, { name: 'Belediye' }, { name: 'SSK' }];
  assert.doesNotThrow(() => RL.checkEnds('1', s, ['SSK', 'Otogar']));
  assert.throws(() => RL.checkEnds('1', s, ['SSK', 'OGÜ']), /1: ends Otogar … SSK, the operator says SSK … OGÜ/);
});
test('v602c: a ring line starts at its first end and passes its far end', () => {
  const s = [{ name: 'SSK' }, { name: 'Batıkent' }, { name: 'Arıcılar' }];
  assert.doesNotThrow(() => RL.checkEnds('8', s, ['SSK', 'Batıkent'], true));
  assert.throws(() => RL.checkEnds('8', s, ['SSK', 'Çamlıca'], true), /8: a ring from SSK that does not pass Çamlıca/);
  assert.throws(() => RL.checkEnds('8', s.slice().reverse(), ['SSK', 'Batıkent'], true), /8: a ring from Arıcılar/);
});

/* the track as an unordered bundle of ways, both directions, as EsTram's OSM relations hold it */
const P = (e, n) => off(A[0], A[1], e, n);
test('v602c: a line’s stops follow the track from one operator end to the other, whatever order its ways are in', () => {
  const ways = [
    [P(1000, 0), P(2000, 0)],            // eastbound, second half (listed first)
    [P(2000, 5), P(0, 5)],               // westbound track, 5 m north, drawn the other way
    [P(0, 0), P(1000, 0)],               // eastbound, first half
  ];
  const pool = [st('West', P(0, -8)), st('Mid', P(1000, 12)), st('East', P(2000, -8)), st('Elsewhere', P(1000, 300))];
  const r = RL.routeStops(ways, pool, ['West', 'East'], { maxM: 30 });
  assert.deepStrictEqual(r.map(s => s.name), ['West', 'Mid', 'East']);
  assert.deepStrictEqual(RL.routeStops(ways, pool, ['East', 'West'], { maxM: 30 }).map(s => s.name), ['East', 'Mid', 'West']);
  const tr = RL.routeLine(ways, pool, ['West', 'East'], { maxM: 30 }).track;
  let len = 0; for (let i = 1; i < tr.length; i++) len += RL.meters(tr[i - 1], tr[i]);
  assert.ok(Math.abs(len - 2000) < 5, 'the track drawn is the one route, not both directions (' + len.toFixed(0) + ' m)');
});
test('v602c: a ring line goes out to its far end and comes back round the other side of the loop', () => {
  // trunk A -> J, then a one-track loop J -> N1 -> far -> S1 -> J
  const ways = [[P(0, 0), P(1000, 0)], [P(1000, 0), P(1500, 400), P(2000, 0)], [P(2000, 0), P(1500, -400), P(1000, 0)]];
  const pool = [st('Start', P(0, 5)), st('North', P(1500, 405)), st('Far', P(2000, 5)), st('South', P(1500, -405))];
  const r = RL.routeStops(ways, pool, ['Start', 'Far'], { maxM: 30, ring: true }).map(s => s.name);
  assert.strictEqual(r[0], 'Start');
  assert.strictEqual(r.length, 4);
  assert.ok(r.indexOf('Far') === 2 && r.includes('North') && r.includes('South'), r.join());
  /* the track ends at the ring's last stop: drawn back along the trunk, the trunk's stops would sit on the way back too */
  const rl = RL.routeLine(ways, pool, ['Start', 'Far'], { maxM: 30, ring: true }), last = pool.find(s => s.name === r[3]);
  assert.ok(RL.meters(rl.track[rl.track.length - 1], [last.lat, last.lng]) < 30, 'ends at ' + r[3]);
  /* a ring whose way back meets no new stop is drawn the way out only */
  const ring2 = RL.routeLine(ways, pool.filter(s => s.name !== 'South' && s.name !== 'North'), ['Start', 'Far'], { maxM: 30, ring: true });
  assert.ok(RL.meters(ring2.track[ring2.track.length - 1], P(2000, 0)) < 1, 'ends at Far');
});
test('v602c: a stop beside the line’s track that the route does not pass stops the build', () => {
  // a spur the line owns but never rides between its ends
  const ways = [[P(0, 0), P(2000, 0)], [P(1000, 0), P(1000, 600)]];
  const pool = [st('West', P(0, 3)), st('East', P(2000, 3)), st('Spur end', P(1000, 600))];
  assert.throws(() => RL.routeStops(ways, pool, ['West', 'East'], { maxM: 30 }), /Spur end/);
  assert.deepStrictEqual(RL.routeStops(ways, pool, ['West', 'East'], { maxM: 30, allowOff: ['Spur end'] }).map(s => s.name), ['West', 'East'], 'unless a person has checked it and left it off');
});
test('v602c: two of the line’s ways that end within 20 m of each other are joined (OSM leaves small gaps)', () => {
  const ways = [[P(0, 0), P(1000, 0)], [P(1016, 0), P(2000, 0)]];
  const pool = [st('West', P(0, 3)), st('East', P(2000, 3))];
  assert.deepStrictEqual(RL.routeStops(ways, pool, ['West', 'East'], { maxM: 30 }).map(s => s.name), ['West', 'East']);
  assert.throws(() => RL.routeStops([[P(0, 0), P(1000, 0)], [P(1040, 0), P(2000, 0)]], pool, ['West', 'East'], { maxM: 30 }), /not joined/, 'a 40 m gap is not bridged');
});
test('v602c: an end stop up to 30 m from the track is on the line', () => {
  assert.deepStrictEqual(RL.routeStops([[P(0, 0), P(2000, 0)]], [st('West', P(0, 28)), st('East', P(2000, -28))], ['West', 'East'], { maxM: 30 }).map(s => s.name), ['West', 'East']);
});
test('v602c: an operator end with no stop near the track stops the build', () => {
  assert.throws(() => RL.routeStops([[P(0, 0), P(2000, 0)]], [st('West', P(0, 3))], ['West', 'Nowhere'], { maxM: 30 }), /Nowhere/);
});

/* ---- Task 2: timing from official departure lists ---- */
const RT = load('transit_data/rail-timing.cjs');
test('v602c: a timing row from departures: shortest gap, usual gap, first – last, speed from the ride time', () => {
  assert.deepStrictEqual(RT.timingFrom(['06:00', '06:10', '06:25', '06:40', '06:55'], 22, 11), { spd: 30, peak: 10, off: 15, hours: '06:00 – 06:55' });
  assert.strictEqual(RT.timingFrom(['06:00', '06:10', '06:25', '06:40', '07:10'], null, null).off, 15, 'the usual gap, not the longest (30)');
  assert.deepStrictEqual(RT.timingFrom(['06:40', '06:00', '06:25', '06:10', '06:55', '06:25'], null, null), { peak: 10, off: 15, hours: '06:00 – 06:55' }, 'sorted, repeats dropped, no speed without a ride time');
});
test('v602c: ADARAY’s official 13 Dec 2026 timetable gives every 40–60 min, 07:11 – 22:40', () => {
  const tt = H.json('sakarya-adaray-timetable.json');
  assert.strictEqual(tt.weekday.mithatpasa.length, 16);
  assert.strictEqual(tt.weekday.arifiye.length, 16);
  assert.deepStrictEqual(tt.saturday, tt.weekday, 'the portal shows the same 16 trips every day');
  assert.deepStrictEqual(tt.sunday, tt.weekday);
  const row = RT.adarayTiming(tt);
  assert.deepStrictEqual(row, { spd: 45, peak: 40, off: 60, hours: '07:11 – 22:40' });
});
test('v602c: a departure after midnight counts after the evening ones', () => {
  assert.strictEqual(RT.timingFrom(['23:30', '23:50', '00:10'], null, null).hours, '23:30 – 00:10');
  assert.strictEqual(RT.timingFrom(['23:30', '23:50', '00:10'], null, null).peak, 20);
});

/* ---- the built lines (process-city.cjs adana sakarya eskisehir, rail-timing.cjs) ---- */
const lenOf = p => { let s = 0; for (let i = 1; i < p.length; i++) s += RL.meters(p[i - 1], p[i]); return s; };
test('v602c: Adana M1 has the portal’s 13 stations in its order, Hastane to Akıncılar', () => {
  const [m1, ...rest] = H.json('adana-lines.json');
  assert.strictEqual(rest.length, 0);
  assert.strictEqual(m1.ref, 'M1');
  assert.deepStrictEqual(m1.stations.map(s => s.name), ['Hastane', 'Anadolu Lisesi', 'Huzurevi', 'Mavi Bulvar', 'Yurt', 'Yeşilyurt', 'Fatih',
    'Vilayet', 'İstiklal', 'Kocavezir', 'Hürriyet', 'Cumhuriyet', 'Akıncılar']);
  assert.strictEqual(m1.verifiedBy, 'https://ulasimbilgi.adana.bel.tr/metro');
  for (const s of m1.stations) assert.ok(RL.project(m1.paths[0], [s.lat, s.lng]).d < 150, s.name + ' lies on the track');
});
test('v602c: ADARAY runs Mithatpaşa – Arifiye only, on the five stations the portal lists', () => {
  const [a1, ...rest] = H.json('sakarya-lines.json');
  assert.strictEqual(rest.length, 0);
  assert.deepStrictEqual([a1.ref, a1.kind], ['A1', 'suburban']);
  assert.deepStrictEqual(a1.stations.map(s => s.name), ['Mithatpaşa', 'Otuzikievler', 'Yeni Terminal', 'Bahçelievler', 'Arifiye']);
  assert.strictEqual(a1.paths.length, 1);
  const km = lenOf(a1.paths[0]) / 1000;
  assert.ok(km > 5 && km < 7, 'the track is cut at Mithatpaşa (' + km.toFixed(1) + ' km), not the whole line to Adapazarı');
  assert.ok(RL.meters(a1.paths[0][0], [a1.stations[0].lat, a1.stations[0].lng]) < 100, 'it starts at Mithatpaşa');
});
test('v602c: the nine EsTram lines carry the operator’s numbers and ends', () => {
  const L = H.json('eskisehir-lines.json');
  assert.deepStrictEqual(L.map(l => l.ref), ['1', '3', '4', '7', '8', '9', '10', '12', '36']);
  const ends = l => [l.stations[0].name, l.stations[l.stations.length - 1].name].sort().join(' – ');
  const by = Object.fromEntries(L.map(l => [l.ref, l]));
  assert.strictEqual(ends(by['1']), 'Otogar – SSK');
  assert.strictEqual(ends(by['3']), 'Osmangazi Üniversitesi – SSK');
  assert.strictEqual(ends(by['4']), 'Osmangazi Üniversitesi – Otogar');
  assert.strictEqual(ends(by['10']), 'Kumlubel – Şehir Hastanesi');
  assert.strictEqual(ends(by['12']), '75.Yıl – Osmangazi Üniversitesi');
  assert.strictEqual(ends(by['36']), 'Osmangazi Üniversitesi – Otogar');
  for (const r of ['7', '8', '9']) assert.ok(by[r].official.endsWith('ring'));
  assert.strictEqual(by['7'].stations[0].name, 'Osmangazi Üniversitesi');
  assert.ok(by['8'].stations.some(s => s.name === 'Batıkent') && by['9'].stations.some(s => s.name === 'Çamlıca'));
  assert.ok(!by['1'].stations.some(s => s.name === 'Uluönder') && by['8'].stations.some(s => s.name === 'Uluönder'), 'lines 1 and 3 end at SSK');
  for (const l of L) {
    assert.strictEqual(l.paths.length, 1, l.ref + ' is drawn as the one route it rides');
    assert.strictEqual(new Set(l.stations.map(s => s.name)).size, l.stations.length, l.ref + ': one stop per name');
    for (const s of l.stations) assert.ok(RL.project(l.paths[0], [s.lat, s.lng]).d <= 30, l.ref + ': ' + s.name + ' is on its route');
    /* the app places a station at its nearest point on paths[0] (04-preprocess project()): in station order those points must run
       forward, or a ride between two neighbours is measured the long way round (a ring drawn out and back sent line 8 round its loop) */
    const ss = l.stations.map(s => RL.project(l.paths[0], [s.lat, s.lng]).s);
    for (let i = 1; i < ss.length; i++) assert.ok(ss[i] > ss[i - 1], l.ref + ': ' + l.stations[i].name + ' lies before ' + l.stations[i - 1].name + ' on its track');
  }
});
test('v602c: the timing rows: Adana from its timetable, ADARAY with an estimated speed', () => {
  assert.deepStrictEqual(H.json('adana-timing.json'), { M1: { spd: 32.5, peak: 10, off: 15, hours: '06:00 – 23:00' } });
  assert.deepStrictEqual(H.json('sakarya-timing.json'), { A1: { spd: 45, peak: 40, off: 60, hours: '07:11 – 22:40' } });
});

/* ---- Task 3: the provinces ---- */
test('v602c: the monthly OSM refresh keeps a province with verified rail plannable (tier 2 at most, estimated)', () => {
  const POT = load('transit_data/process-osm-transit.cjs');
  const reg = { provinces: [{ slug: 'sakarya', tier: 2, routingMode: 'estimated' }, { slug: 'eskisehir', tier: 2, routingMode: 'estimated' }, { slug: 'bolu', tier: 3, routingMode: 'estimated' }] };
  const summary = { sakarya: { tier: 3, routingMode: 'map_only' }, eskisehir: { tier: 4, routingMode: 'none' }, bolu: { tier: 3, routingMode: 'map_only' } };
  POT.applySummary(reg, summary, ['adana', 'sakarya', 'eskisehir']);
  assert.deepStrictEqual(reg.provinces.map(p => [p.slug, p.tier, p.routingMode]), [['sakarya', 2, 'estimated'], ['eskisehir', 2, 'estimated'], ['bolu', 3, 'map_only']]);
});
const cityOf = id => JSON.parse(H.read('transit_data/city-' + id + '.json'));
test('v602c: the three provinces keep their stations, terminals, weather and buses, and gain their rail', () => {
  const a = cityOf('adana'), s = cityOf('sakarya'), e = cityOf('eskisehir');
  for (const [f, refs] of [[a, ['M1']], [s, ['A1']], [e, ['1', '3', '4', '7', '8', '9', '10', '12', '36']]]) {
    const c = f.city;
    assert.deepStrictEqual(c.lines.filter(l => l.scope === 'active').map(l => l.ref), refs, c.label);
    assert.ok(!c.shell && c.osm, c.label + ' is a full province');
    assert.ok(c.pois.rail.length && c.pois.terminals.length, c.label + ' keeps its stations and terminals');
    assert.ok(c.districts.length >= 10, c.label + ' keeps weather by district');
    assert.strictEqual(c.routingMode, 'estimated', c.label + ' can be planned on');
    const busRefs = new Set(f.bus.map(d => String(d.ref)));
    for (const r of refs) assert.ok(!busRefs.has(r), c.label + ': rail ' + r + ' shares a bus ref');
  }
  assert.ok(a.bus.length >= 15 && s.bus.length >= 2, 'the OSM buses stay');
  assert.deepStrictEqual(a.city.timing, { M1: { spd: 32.5, peak: 10, off: 15, hours: '06:00 – 23:00' } });
  assert.strictEqual(a.city.has.lineTiming, true);
  assert.strictEqual(e.city.has.lineTiming, false, 'EsTram times are estimates');
  for (const id of ['eskisehir', 'sakarya']) assert.strictEqual(H.json('provinces.json').provinces.find(p => p.slug === id).tier, 2);
});
test('v602c: EsTram’s fare is the operator’s: 50 ₺ a boarding, 25 ₺ reduced, 3 ₺ a transfer (from 1 Jan 2027); Adana and Sakarya stay unpriced', () => {
  const e = cityOf('eskisehir').city;
  assert.strictEqual(e.noFare, undefined);
  assert.deepStrictEqual([e.fare.base, e.fare.xfer], [50, [3]]);
  assert.deepStrictEqual([e.fare.cards.indirimli.base, e.fare.cards.indirimli.xfer], [25, [3]]);
  assert.strictEqual(e.fare.noteKey, 'fareNoteEsk');
  assert.strictEqual(e.fare.source, 'https://www.estram.com.tr/sayfalar.php?sayfalar_id=6');
  assert.strictEqual(e.card, 'EsKart');
  for (const id of ['adana', 'sakarya']) { const c = cityOf(id).city; assert.strictEqual(c.noFare, 'unchecked', id); assert.strictEqual(c.fare, undefined, id); }
});
const vm = require('node:vm');
function fnOf(file, name) {
  const s = H.read('transit_data/src/' + file), at = s.search(new RegExp('function ' + name + '\\('));
  assert.ok(at >= 0, name + ' not in ' + file);
  let i = s.indexOf('{', at), d = 0;
  for (; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) break; }
  return s.slice(at, i + 1);
}
function noteFor(id, lang) {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(['provFmtDate', 'provNoteFor', 'provNoteLine'].map(n => fnOf('24c-province-search.js', n)).join('\n') +
    '\nthis.provNoteFor = provNoteFor; this.provNoteLine = provNoteLine;', ctx);
  const c = cityOf(id).city;
  return ctx.provNoteLine(ctx.provNoteFor(c), c.label, H.i18nValues()[lang], lang);
}
test('v602c: Adana’s note keeps its buses’ estimate and names M1’s timetable and its source', () => {
  const s = noteFor('adana', 'en'), V = H.i18nValues().en;
  assert.ok(s.includes(V.provOsmEstimated), 'the buses are still called estimates: ' + s);
  assert.ok(s.endsWith(' Adana Metro M1: stations and timetable from Adana Büyükşehir Belediyesi (30 Oct 2026).'), s);
  assert.ok(s.indexOf(V.provOsmEstimated) < s.indexOf('Adana Metro M1'), 'the bus estimate is said before the rail');
});
test('v602c: Sakarya’s note is plannable now, names ADARAY’s timetable and the works', () => {
  const s = noteFor('sakarya', 'en'), V = H.i18nValues().en;
  assert.ok(!s.includes(V.provMapOnly), 'still says trips cannot be planned: ' + s);
  assert.ok(s.includes('ADARAY A1: stations and timetable from Sakarya Büyükşehir Belediyesi (13 Dec 2026).'), s);
  assert.ok(s.endsWith(V.provRailAdaray), s);
});
test('v602c: Eskişehir’s note: no buses, nine tram lines checked against EsTram, stops by position', () => {
  const s = noteFor('eskisehir', 'en'), V = H.i18nValues().en;
  assert.ok(s.startsWith('Data as of 14 Dec 2026 · OpenStreetMap (ODbL). ' + V.provOsmNoBus), s);
  assert.ok(s.endsWith(' 9 tram lines, each checked against EsTram’s list of lines; their stops are matched by position.'), s);
});
test('v602c: every new string is in all four languages, with the same placeholders', () => {
  const ph = v => (v.match(/\{[a-z]+\}/g) || []).sort().join();
  for (const k of ['provRailTimed', 'provRailChecked', 'provRailAdaray', 'fareNoteEsk']) {
    const en = H.i18nValues().en[k];
    assert.ok(en, 'en.' + k);
    for (const l of ['tr', 'ar', 'fr']) { const v = H.i18nValues()[l][k]; assert.ok(v && v !== en, l + '.' + k); assert.strictEqual(ph(v), ph(en), l + '.' + k); }
  }
  for (const l of ['en', 'tr', 'ar', 'fr']) for (const n of ['50', '25', '3', '2027']) assert.ok(H.i18nValues()[l].fareNoteEsk.includes(n), l + ' fare note has ' + n);
});
test('v602c: the province screen hands the note every word it uses (a missing one threw in the app)', () => {
  const used = [...new Set([...fnOf('24c-province-search.js', 'provNoteLine').matchAll(/\bW\.([A-Za-z0-9]+)/g)].map(m => m[1]))];
  const src = H.read('transit_data/src/24e-province-shell.js'), m = /const W = \{\}; for \(const k of \[([^\]]*)\]\) W\[k\] = t\(k\);/.exec(src);
  assert.ok(m, 'the word list of 24e-province-shell.js was not found');
  const given = [...m[1].matchAll(/'([A-Za-z0-9]+)'/g)].map(x => x[1]);
  assert.deepStrictEqual(used.filter(k => !given.includes(k)), []);
});
test('v602c: on every new line the stations run forward along its track (M1 is listed Hastane first, its OSM track ran the other way)', () => {
  for (const f of ['adana', 'sakarya', 'eskisehir']) for (const l of H.json(f + '-lines.json')) {
    const ss = l.stations.map(s => RL.project(l.paths[0], [s.lat, s.lng]).s);
    for (let i = 1; i < ss.length; i++) assert.ok(ss[i] > ss[i - 1], f + ' ' + l.ref + ': ' + l.stations[i].name + ' lies before ' + l.stations[i - 1].name);
  }
});
