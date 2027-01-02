'use strict';
/* 2 Jan 2027: a running line's page listed extensions typed by hand in Oct 2026. They had no source and had gone wrong: "M12
   under construction" after it opened, "Mecidiyeköy – Kabataş operational, 2024" while the Vision tab had it under construction
   until 2028. The page now lists the sourced planned lines instead, so the two places cannot disagree. Same day: the 2027
   prices, M13's unconfirmed date taken off, and the Gebze–Darıca metro's new one. */
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const SRC = f => H.read('transit_data/src/' + f);
const words = H.i18nValues();
function fnOf(file, name) {
  const s = SRC(file), at = s.search(new RegExp('function ' + name + '\\('));
  assert.ok(at >= 0, name + ' not in ' + file);
  let i = s.indexOf('{', at), d = 0;
  for (; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) break; }
  return s.slice(at, i + 1);
}
const NAMES = (() => {
  const s = SRC('11-line-panel.js'), at = s.indexOf('const LINE_META'), ctx = {};
  vm.createContext(ctx);
  vm.runInContext(s.slice(at, s.indexOf('};', at) + 2) + '\nthis.M = LINE_META;', ctx);
  return JSON.parse(JSON.stringify(ctx.M));
})();
const PLANNED = H.json('planned-lines.json').cities;
function page(network, now) {
  const ctx = {
    NETWORK: network, lang: 'en', t: k => (k in words.en ? words.en[k] : '?' + k),
    svgEsc: String, attrEsc: String, isLive: l => l.scope !== 'planned', fmtLaunch: d => d,
    PHASE_STATUS: { construction: 'Under construction', hold: 'On hold', planned: 'Planned', vision: 'Long-term plan' },
    transStatus: s => s, Date: class extends Date { static now() { return Date.parse(now || '2027-01-02T12:00:00Z'); } },
  };
  vm.createContext(ctx);
  vm.runInContext(['phaseOf', 'phaseLabel', 'plannedName', 'planTargetText', 'planOverdue', 'planAsOf', 'lineExtensions', 'lineExtensionsHTML']
    .map(n => fnOf('11a-planned-panel.js', n)).join('\n'), ctx);
  return ctx;
}

test('line notes: a running line lists its planned extensions from the sourced list, with who-knows-when dates dated', () => {
  const net = [{ ref: 'M7', scope: 'active' }, { ref: 'M5', scope: 'active' }].concat(PLANNED.istanbul);
  const p = page(net), h = p.lineExtensionsHTML(net[0]);
  const want = PLANNED.istanbul.filter(l => l.partOf === 'M7');
  assert.ok(want.length >= 3);
  for (const l of want) assert.ok(h.includes(l.official), l.official);
  assert.match(h, /Yıldız – Kabataş[\s\S]*Under construction[\s\S]*2028/);
  assert.match(h, /On hold[\s\S]*No date|On hold/);
  assert.ok(h.includes(words.en.vAsOf), 'a target carries its as-of day');
  assert.ok(h.includes(words.en.vNoTarget), 'a project with no target says so');
  assert.ok(p.lineExtensionsHTML(net[1]).includes(words.en.lnNoExp), 'a line with none says so');
});
test('line notes: an extension whose date has passed says it was due, not that it is coming', () => {
  const net = [{ ref: 'M4', scope: 'active' }, { ref: 'M4 X', partOf: 'M4', scope: 'planned', official: 'X', status: 'Under construction', target: { text: 'End of 2026', end: '2026-12-31', asOf: '2026-04-01' } }];
  const h = page(net).lineExtensionsHTML(net[0]);
  assert.ok(h.includes(words.en.vWasDue) && h.includes(words.en.vNotConfirmed), h);
  assert.ok(!page(net, '2026-06-01T00:00:00Z').lineExtensionsHTML(net[0]).includes(words.en.vWasDue));
});
test('line notes: no extension is typed by hand any more, and the page uses the sourced list', () => {
  for (const r in NAMES) assert.ok(!('exp' in NAMES[r]), r + ' has a typed note');
  const f = fnOf('12-strip-maps.js', 'openLine');
  assert.match(f, /lineExtensionsHTML\(line\)/);
  assert.ok(!/meta\.exp/.test(f));
});
test('line notes: a metro line’s name runs between the stations it runs between (M7 was "– Kabataş", M5 "– Çekmeköy")', () => {
  const key = s => s.toLocaleLowerCase('tr').replace(/[^a-zçğıöşü0-9]/g, '');
  const first = s => key(s.split(/[\s/\-]/)[0]);
  for (const l of H.json('lines.json')) {
    if (!/^M\d/.test(l.ref) || !NAMES[l.ref] || l.ref === 'M1B') continue;   // M1B: its last station, Kirazlı, is kept on M3 (06a-timetable.js)
    const name = key(NAMES[l.ref].official);
    for (const s of [l.stations[0], l.stations[l.stations.length - 1]]) assert.ok(name.includes(first(s.name)), l.ref + ': "' + NAMES[l.ref].official + '" leaves out ' + s.name);
  }
  assert.ok(!/Kabataş/.test(NAMES.M7.official), 'M7 does not reach Kabataş yet');
  assert.ok(!NAMES.T7, 'T7 is not running');
});
test('line notes: M13 has no date (no official one exists); Gebze–Darıca is spring 2027, from the city itself', () => {
  const reg = H.json('planned-registry.json'), get = id => reg.projects.find(p => p.id === id);
  const shown = (c, ref) => PLANNED[c].find(l => l.ref === ref);
  for (const l of [get('m13-emek-yenidogan'), shown('istanbul', 'M13')]) {
    assert.ok(!l.target, 'M13 target');
    assert.ok(l.notes.some(n => /no official opening date/i.test(n)));
    assert.strictEqual(l.progress.pct, 8);
  }
  for (const l of [get('m1-gebze-darica'), shown('kocaeli', 'M1')]) {
    assert.strictEqual(l.target.text, 'Spring 2027');
    assert.strictEqual(l.target.end, '2027-05-31');
  }
  assert.match(reg.sources[get('m1-gebze-darica').target.src].url, /^https:\/\/www\.kocaeli\.bel\.tr\//);
  /* what the app shows is what the registry says */
  for (const [id, c, ref] of [['m13-emek-yenidogan', 'istanbul', 'M13'], ['m1-gebze-darica', 'kocaeli', 'M1']]) {
    assert.deepStrictEqual(shown(c, ref).notes, get(id).notes);
    assert.deepStrictEqual(shown(c, ref).sources.filter(s => s.label !== 'OpenStreetMap' && !/openstreetmap/.test(s.url)).map(s => s.url).sort().filter(u => get(id).sources.some(k => reg.sources[k].url === u)),
      get(id).sources.map(k => reg.sources[k].url).sort());
  }
});
test('prices 2027: Eskişehir is EsTram’s table from 1 Jan 2027, in the fares and in the note', () => {
  const f = H.json('feed-fares.json').eskisehir;
  assert.deepStrictEqual([f.base, f.xfer, f.cards.tam.base, f.cards.tam.xfer, f.cards.indirimli.base, f.cards.indirimli.xfer], [50, [3], 50, [3], 25, [3]]);
  assert.strictEqual(f.checkedAt, '2027-01-02');
  for (const l of ['en', 'tr', 'ar', 'fr']) {
    const n = words[l].fareNoteEsk;
    for (const x of ['50₺', '25₺', '3₺', '2027']) assert.ok(n.includes(x), l + ' ' + x);
    assert.ok(!/40₺|20₺|2[.,]50₺/.test(n), l + ' still has an old price');
  }
});
test('prices 2027: Kocaeli’s note says the fares rose and that the tram amount shown may be the old one', () => {
  for (const l of ['en', 'tr', 'ar', 'fr']) {
    assert.match(words[l].fareNoteKoc, /2027|٢٠٢٧/, l);
    assert.match(words[l].fareNoteKoc, /742|٧٤٢/, l + ' names the council decision');
    assert.match(words[l].fareNoteKoc, /32[.,]50|٣٢٫٥٠/, l + ' gives the new bus fare');
  }
});
test('prices 2027: the five tourist tickets that changed, and every one re-read on 2 Jan', () => {
  const T = H.json('tourist.json').places, W = {};
  for (const w of H.json('walks.json').walks) Object.assign(W, w.stops);
  assert.deepStrictEqual([W.top.price.tl, T.dol.price.tl, T.bey.price.tl, T.mod.price.tl, T.kiz.price.eur], [3300, 2500, 1000, 1150, 27]);
  for (const [k, s] of Object.entries({ cis: W.cis, top: W.top, mev: W.mev, gal: W.gal, mod: T.mod, dol: T.dol, rum: T.rum, bey: T.bey, min: T.min, kiz: T.kiz, pan: T.pan })) {
    assert.deepStrictEqual([s.price.on, s.price.by], ['2027-01-02', '2027-04-02'], k);
  }
});
