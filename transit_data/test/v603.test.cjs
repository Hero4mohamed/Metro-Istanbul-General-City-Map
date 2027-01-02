'use strict';
/* V6.0.3: the owner's review of 18 Dec 2026 — the Türkiye map's names were too small and shrank on zoom, a language
   change left panels in the old language, and the M3 Gebze–Sabiha Gökçen card contradicted itself ("soon" beside
   "No date announced", "1 station" for 24.4 km) and its line read as broken dots half hidden under the card. The owner
   also asked for every other card that contradicts itself to be found and fixed. */
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const SRC = f => H.read('transit_data/src/' + f);
function fnOf(file, name) {
  const s = SRC(file), at = s.search(new RegExp('(async )?function ' + name + '\\('));
  assert.ok(at >= 0, name + ' not in ' + file);
  let i = s.indexOf('{', at), d = 0;
  for (; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) break; }
  return s.slice(at, i + 1);
}
const words = H.i18nValues();   // { en: {key: text}, tr: …, ar: …, fr: … }

/* a card's functions in a sandbox with the real English words */
function card(network) {
  const ctx = {
    NETWORK: network || [],
    t: k => (k in words.en ? words.en[k] : '?' + k),
    distNum: x => x, distUnit: () => 'km',
    svgEsc: s => String(s), attrEsc: s => String(s),
    fold: s => String(s).toLowerCase(), isLive: l => !!l.live,
    fmtLaunch: d => d,
  };
  vm.createContext(ctx);
  vm.runInContext(['planTargetText', 'planYear', 'planAsOf', 'plannedStats', 'planStations', 'planGeometry', 'planSources'].map(n => fnOf('11a-planned-panel.js', n)).join('\n'), ctx);
  return ctx;
}
const cells = html => [...html.matchAll(/<b[^>]*>([^<]*)<\/b><span>([^<]*)<\/span>/g)].map(m => [m[1], m[2]]);

/* M3 Gebze–Sabiha Gökçen as planned-lines.json has it: from OpenStreetMap only, no date, one mapped station */
const M3 = { ref: 'M3 Gebze–Sabiha Gökçen Havalimanı', phase: 'vision', auto: true, verified: null, _len: 24400,
  stations: [{ name: 'Sabiha Gökçen Havalimanı', lat: 40.91, lng: 29.31 }],
  geometry: { kind: 'osm', mappedKm: 24.4 }, sources: [{ label: 'OpenStreetMap', url: 'https://www.openstreetmap.org/way/1217315686', note: 'alignment and stations — the only source' }] };

/* ---- Task 1: the three boxes on a future line's card ---- */
test('v603: a line with no date says so in the box: no "soon" beside "No date announced"', () => {
  const c = cells(card().plannedStats(M3));
  assert.notStrictEqual(c[2][0], words.en.soonWord, 'the third box must not claim "soon"');
  assert.strictEqual(c[2][0], '—');
  /* a dated line still shows its year */
  assert.strictEqual(cells(card().plannedStats(Object.assign({}, M3, { target: { end: '2029-12-31' } })))[2][0], '2029');
});
test('v603: a target that is not an opening (İzmir M2 Fuar: the tunnels by 2027) is not shown as the opening year', () => {
  const l = Object.assign({}, M3, { target: { text: 'End of 2027 for the tunnels', end: '2027-12-31', opening: false } });
  assert.strictEqual(cells(card().plannedStats(l))[2][0], '—');
  const live = H.json('planned-lines.json').cities.izmir.find(x => x.ref === 'M2 Fuar İzmir');
  assert.strictEqual(live.target.opening, false, 'the data says so');
});
test('v603: with no published station count the box shows — rather than whatever happens to be mapped', () => {
  assert.strictEqual(cells(card().plannedStats(M3))[1][0], '—');
  /* a published count still shows */
  assert.strictEqual(cells(card().plannedStats(Object.assign({}, M3, { stationCount: 11 })))[1][0], '11');
});
test('v603: a length measured off the map says "km mapped"; a published one says km', () => {
  assert.strictEqual(cells(card().plannedStats(M3))[0][1], words.en.vKmMapped.replace('{u}', 'km'));
  assert.strictEqual(cells(card().plannedStats(Object.assign({}, M3, { km: 15.4 })))[0][1], 'km');
});

/* ---- Task 2: the station list agrees with the box ---- */
test('v603: an official list longer than this stage says it is the whole project’s (M1B Halkalı: 5 here, 10 in the project)', () => {
  const l = { ref: 'M1B Halkalı', stationCount: 5, stationNames: ['Kirazlı', 'Barbaros', 'Malazgirt', 'Mimar Sinan', 'Fatih', 'Halkalı Merkez', 'Hastane', 'Toplu Konut', 'Yarımburgaz', 'Halkalı'], stations: [] };
  const h = card().planStations(l);
  assert.ok(h.includes(words.en.vWholeStns + ' · 10'), h.slice(0, 200));
  /* a list that matches the count keeps the plain heading */
  const ok = card().planStations(Object.assign({}, l, { stationNames: l.stationNames.slice(0, 5) }));
  assert.ok(ok.includes(words.en.vOfficialStns + ' · 5'));
});
test('v603: the station where an extension joins its parent line is marked and not counted (M14 Spor Köyü: 4, not 5)', () => {
  const parent = { ref: 'M14', live: true, stations: [{ name: 'Altunizade' }, { name: 'Bosna Bulvarı' }] };
  const l = { ref: 'M14 Spor Köyü', partOf: 'M14', stationCount: 4, stations: ['Bosna Bulvarı', 'Yavuztürk Mahallesi', 'Kazım Karabekir', 'Topağacı Mahallesi', 'Ümraniye Spor Köyü'].map((name, i) => ({ name, lat: 41 + i / 100, lng: 29 })) };
  const h = card([parent, l]).planStations(l);
  assert.ok(h.includes(words.en.vStations + ' · 4'), h.slice(0, 200));
  assert.ok(h.includes(words.en.vJoinsLine.replace('{l}', 'M14')), 'Bosna Bulvarı is tagged as where it joins M14');
});
test('v603: with no published count the list says "mapped so far"', () => {
  const h = card().planStations(M3);
  assert.ok(h.includes(words.en.vMappedSoFar + ' · 1'), h.slice(0, 200));
});
test('v603: a line whose only source is OpenStreetMap already says so under Sources (no second sentence)', () => {
  const h = card().planSources(M3);
  assert.ok(h.includes(words.en.vUnverified), h);
});
test('v603: every new word exists in all four languages', () => {
  for (const k of ['vKmMapped', 'vWholeStns', 'vMappedSoFar', 'vJoinsLine', 'lnNoConn', 'lnNoExp'])
    for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(words[l][k], l + '.' + k);
  for (const l of ['en', 'tr', 'ar', 'fr']) { assert.ok(words[l].vJoinsLine.includes('{l}'), l + '.vJoinsLine keeps {l}'); assert.ok(words[l].vKmMapped.includes('{u}'), l + '.vKmMapped keeps {u}'); }
});

/* ---- Task 3: the line is one line on the map, and it is not hidden under its own card ---- */
test('v603: a long-term plan is drawn with a continuous thread under its dots', () => {
  const s = SRC('08-map.js');
  assert.match(s, /vision:\s*\{[^}]*thread:\s*true/, 'the vision look asks for a thread');
  assert.match(s, /thread:\s*!!\(look && look\.thread\)/, 'the glow entry remembers it');
  /* both map styles draw the thread rather than hiding it */
  const apply = s.slice(s.indexOf('function applyLineStyle'), s.indexOf('function applyLineStyle') + 4000);
  assert.match(apply, /o\.thread/, 'applyLineStyle styles the thread');
});
test('v603: the line is framed above the card where the card WILL be, not where it is mid-slide', () => {
  const f = fnOf('18b-sheet-drag.js', 'fitLineInView');
  /* the card is set to its low height by a MutationObserver AFTER openLine frames the map, and slides in with a transform:
     neither its current rect nor its current height is where it will settle */
  assert.match(f, /dragHeights\(/, 'the height the card opens at (its low detent)');
});

/* ---- Task 4: a language change redraws everything already on screen ---- */
test('v603: a language change redraws Settings, Friends, the account box, the province picker and an open line card', () => {
  const r = fnOf('01-i18n.js', 'relocalise');
  /* the sweep (languageRenderers) reaches every zero-argument render*; the rest are called by name */
  assert.match(r, /languageRenderers\(\)/, 'relocalise sweeps the render functions');
  for (const [fn, file] of [['renderRemList', '22b-reminders.js'], ['renderAccount', '22c-account.js'], ['renderFriends', '22d-friends.js']])
    assert.match(SRC(file), new RegExp('function ' + fn + '\\(\\)'), fn + ' takes no argument, so the sweep reaches it');
  for (const fn of ['offRender', 'refreshInstallRow', 'refreshDiagRow', 'ppRelocalise', 'refreshOpenLine'])
    assert.ok(new RegExp('\\b' + fn + '\\(').test(r), 'relocalise calls ' + fn);
});
test('v603: an open picker redraws its words, names, chips, region strip and region crumb', () => {
  const f = fnOf('24d-province-picker.js', 'ppRelocalise');
  for (const fn of ['ppWords', 'ppLabelWords', 'ppChips', 'ppRegionStrip']) assert.ok(new RegExp('\\b' + fn + '\\(').test(f), fn);
  assert.match(f, /ppCrumbReg/);
  assert.match(fnOf('24d-province-picker.js', 'ppShowCountry'), /ppRegionStrip\(\)/, 'the country level still builds the strip');
});
test('v603: refreshOpenLine redraws an open line card without moving the map', () => {
  const ctx = { calls: [], lastLine: { ref: 'M3' }, document: { getElementById: id => (id === 'linp' ? { classList: { contains: c => c === 'show' } } : null) },
    openLine: (l, o) => ctx.calls.push([l.ref, o && o.keepView]) };
  vm.createContext(ctx);
  vm.runInContext(fnOf('12-strip-maps.js', 'refreshOpenLine') + '\nrefreshOpenLine();', ctx);
  assert.deepStrictEqual(ctx.calls, [['M3', true]]);
  assert.match(fnOf('12-strip-maps.js', 'openLine'), /keepView/, 'openLine leaves the map alone when asked');
});

/* ---- Task 5: the Türkiye map's names are a readable size on the screen and grow a little as you zoom ---- */
test('v603: the picker names are sized in screen pixels (--pp-u), not drawing units', () => {
  const css = H.read('transit_data/app.template.html');
  for (const cls of ['pp-pl', 'pp-rl']) {
    const rule = css.match(new RegExp('\\.' + cls + '\\{[^}]*\\}'))[0];
    assert.match(rule, /font:\d+ calc\(\d+px \* var\(--pp-u,1\)/, cls + ': its font size is in screen pixels');
    assert.match(rule, /var\(--pp-zl/, cls + ' uses the label zoom');
  }
  assert.match(fnOf('24d-province-picker.js', 'ppFitView'), /--pp-u/, 'ppFitView sets units per screen pixel');
});
test('v603: zooming in makes the names a little bigger on screen (up to 1.6×), never smaller', () => {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(fnOf('24c-province-search.js', 'provLabelZoom') + '\nthis.f = provLabelZoom;', ctx);
  let last = 0;
  for (const k of [1, 1.6, 2.56, 4.096, 8]) {
    const onScreen = k / ctx.f(k);          // what a label's size is multiplied by on screen
    assert.ok(onScreen >= last - 1e-9, 'not smaller at ' + k);
    assert.ok(onScreen <= 1.6 + 1e-9, 'capped at ' + k);
    last = onScreen;
  }
  assert.strictEqual(ctx.f(1), 1);
});
test('v603: a running line card says “no interchanges” and “no extension projects” in the reader’s language', () => {
  const f = fnOf('12-strip-maps.js', 'openLine');
  assert.match(f, /t\('lnNoConn'\)/); assert.match(fnOf('11a-planned-panel.js', 'lineExtensionsHTML'), /t\('lnNoExp'\)/);
  assert.doesNotMatch(f, /Terminus-to-terminus|No active expansion projects/, 'no English left in the card');
});
