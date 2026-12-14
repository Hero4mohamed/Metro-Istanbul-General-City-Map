'use strict';
/* V6.0.2c: Adana M1, Sakarya ADARAY, Eskişehir EsTram, 14 Dec 2026 (plan docs/superpowers/plans/2026-12-14-v6-0-2c.md). */
const test = require('node:test');
const assert = require('node:assert');
const H = require('../testkit/helpers.cjs');
/* loaded through H.read, so the break-check (verify-suite.cjs, RAYNET_FILES) can hand the suite a broken copy */
const load = f => { const m = { exports: {} }; new Function('module', 'exports', 'require', H.read(f))(m, m.exports, require); return m.exports; };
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
  }
});
test('v602c: the timing rows: Adana from its timetable, ADARAY with an estimated speed', () => {
  assert.deepStrictEqual(H.json('adana-timing.json'), { M1: { spd: 32.5, peak: 10, off: 15, hours: '06:00 – 23:00' } });
  assert.deepStrictEqual(H.json('sakarya-timing.json'), { A1: { spd: 45, peak: 40, off: 60, hours: '07:11 – 22:40' } });
});
