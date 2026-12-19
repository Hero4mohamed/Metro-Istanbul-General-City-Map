'use strict';
/* V6.0.4 (named by the owner on 19 Dec 2026): M12 Göztepe–Ümraniye opened that day, and the app had not noticed.
   The owner asked why it did not update by itself and approved three fixes besides M12: an opening watcher, an honest
   card once a target date passes, and a weekly Vision job that stops failing. The owner's own report is the source for
   the opening (Metro İstanbul and İBB had posted nothing yet; OpenStreetMap already tagged the line railway=subway). */
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('fs');
const path = require('path');
const H = require('../testkit/helpers.cjs');
const SRC = f => H.read('transit_data/src/' + f);
function fnOf(file, name) {
  const s = SRC(file), at = s.search(new RegExp('(async )?function ' + name + '\\('));
  assert.ok(at >= 0, name + ' not in ' + file);
  let i = s.indexOf('{', at), d = 0;
  for (; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) break; }
  return s.slice(at, i + 1);
}
const words = H.i18nValues();
const ist = () => H.cities().istanbul;
/* a script loaded through H.read, so the break-check (testkit/verify-suite.cjs) can hand the tests a broken copy */
function mod(rel) {
  const Module = require('module'), file = path.join(H.ROOT, rel), m = new Module(file);
  m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file));
  m._compile(H.read(rel), file);
  return m.exports;
}

/* ---- M12 is a running line ---- */
test('v604: M12 runs, with its 9 open stations from 60.Yıl Parkı to Kazım Karabekir', () => {
  const m12 = ist().lines.filter(l => l.ref === 'M12');
  assert.strictEqual(m12.length, 1, 'M12 is drawn once');
  const l = m12[0];
  assert.strictEqual(l.scope, 'active');
  assert.strictEqual(l.kind, 'subway');
  const names = l.stations.map(s => s.name);
  assert.strictEqual(names.length, 9);
  assert.strictEqual(names[0], '60.Yıl Parkı');
  assert.strictEqual(names[8], 'Kazım Karabekir');
  for (const shut of ['Atakent', 'SBÜ Hastanesi']) assert.ok(!names.includes(shut), shut + ' is not open yet');
  assert.ok(l.paths.length >= 1 && l.paths[0].length > 20, 'drawn from the surveyed alignment, not a straight line');
});
test('v604: the two stations that are not open yet are named on the line, with when they are expected', () => {
  const l = ist().lines.find(x => x.ref === 'M12');
  assert.deepStrictEqual(l.notYetOpen.stations, ['Atakent', 'SBÜ Hastanesi']);
  assert.strictEqual(l.notYetOpen.year, 2027);
  assert.ok(l.notYetOpen.src, 'says where that comes from');
});
test('v604: M12 left the Vision tab and the "opening soon" list', () => {
  assert.ok(!H.json('planned-registry.json').projects.some(p => p.id === 'm12'), 'still a planned project');
  assert.ok(!H.json('planned-lines.json').cities.istanbul.some(l => l.ref === 'M12'), 'still drawn as planned');
  assert.ok(!H.json('openings.json').some(o => o.ref === 'M12'), 'still announced as opening soon');
  assert.ok(!ist().lines.some(l => l.ref === 'M12' && l.scope === 'planned'));
});
test('v604: M12 changes to M4 at Yenisahra, M5 at Çarşı and Marmaray at Göztepe (all within the walking limit)', () => {
  const L = ist().lines, R = 6371000, rad = x => x * Math.PI / 180;
  const m = (a, b) => { const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const st = (ref, name) => L.find(l => l.ref === ref).stations.find(s => s.name === name);
  assert.ok(m(st('M12', 'Yenisahra'), st('M4', 'Yenisahra')) < 400);
  assert.ok(m(st('M12', 'Çarşı'), st('M5', 'Çarşı')) < 400);
  assert.ok(m(st('M12', 'Tütüncü Mehmet Efendi'), st('Marmaray', 'Göztepe')) < 400);
});
test('v604: the line card shows the not-open stations in the notices box', () => {
  const ctx = { t: k => words.en[k], svgEsc: s => String(s), fmtNum: n => String(n) };
  vm.createContext(ctx);
  vm.runInContext(fnOf('12-strip-maps.js', 'notYetOpenHTML'), ctx);
  const h = ctx.notYetOpenHTML({ notYetOpen: { stations: ['Atakent', 'SBÜ Hastanesi'], year: 2027 } });
  assert.match(h, /Atakent, SBÜ Hastanesi/);
  assert.match(h, /2027/);
  assert.strictEqual(ctx.notYetOpenHTML({}), '');
  assert.match(SRC('12-strip-maps.js'), /box\.innerHTML = live \? notYetOpenHTML\(line\) \+ lineNoticesHTML/);
});

/* ---- a target date that has passed ---- */
function panel(now) {
  const ctx = { Date: { now: () => now, parse: Date.parse } };
  vm.createContext(ctx);
  vm.runInContext(fnOf('11a-planned-panel.js', 'planOverdue'), ctx);
  return ctx;
}
const DAY = Date.parse('2026-12-20T09:00:00+03:00');
test('v604: a target date that has passed is "overdue"; a future one, an end-of-month one not yet over, and a non-opening are not', () => {
  const c = panel(DAY);
  assert.strictEqual(c.planOverdue({ date: '2026-12-19' }), true);
  assert.strictEqual(c.planOverdue({ date: '2026-12-24' }), false);
  assert.strictEqual(c.planOverdue({ end: '2026-12-31' }), false);
  assert.strictEqual(c.planOverdue({ end: '2026-11' }), true, 'a month counts to its last day');
  assert.strictEqual(c.planOverdue({ end: '2026-12' }), false);
  assert.strictEqual(c.planOverdue({ date: '2026-12-01', opening: false }), false, 'not an opening date');
  assert.strictEqual(c.planOverdue({ text: 'Soon' }), false);
  assert.strictEqual(c.planOverdue(null), false);
});
test('v604: the Vision card says "Was due … not yet confirmed open" instead of "Target" once the date passed', () => {
  const s = fnOf('11a-planned-panel.js', 'plannedPanelHTML');
  assert.match(s, /planOverdue\(tg\)/);
  assert.match(s, /t\('vWasDue'\)/);
  assert.match(s, /t\('vNotConfirmed'\)/);
});
test('v604: the alerts list says the same for an opening whose day has passed', () => {
  const s = fnOf('17-boot.js', 'renderAnnouncements');
  assert.match(s, /t\('vWasDue'\)/);
  assert.match(s, /t\('vNotConfirmed'\)/);
});
test('v604: every new word exists in all four languages', () => {
  for (const lang of ['en', 'tr', 'ar', 'fr'])
    for (const k of ['vWasDue', 'vNotConfirmed', 'lnNotYetOpen']) assert.ok(words[lang][k], lang + ': ' + k);
  for (const lang of ['en', 'tr', 'ar', 'fr']) {
    assert.match(words[lang].lnNotYetOpen, /\{s\}/, lang);
    assert.match(words[lang].lnNotYetOpen, /\{y\}/, lang);
  }
});

/* ---- the weekly Vision job keeps a renamed project's alignment ---- */
const PP = mod('transit_data/process-planned.cjs');
test('v604: a project OpenStreetMap no longer matches keeps its last alignment, and is reported', () => {
  const prev = { id: 'm10', paths: [[[40.9, 29.3], [40.91, 29.31]]], stations: [{ name: 'A', lat: 40.9, lng: 29.3 }],
                 geometry: { kind: 'osm', status: 'construction', osmWays: 2, mappedKm: 3.9, osmBase: '2026-07-28T02:16:18Z', source: 'OpenStreetMap contributors (ODbL)' } };
  const out = { id: 'm10' }, report = { lostMatch: [] };
  assert.strictEqual(PP.keepLastKnown(out, prev, report), true);
  assert.deepStrictEqual(out.paths, prev.paths);
  assert.deepStrictEqual(out.stations, prev.stations);
  assert.strictEqual(out.geometry.kept, true);
  assert.strictEqual(out.geometry.osmBase, '2026-07-28T02:16:18Z', 'keeps the date the alignment was true');
  assert.strictEqual(report.lostMatch.length, 1);
  assert.match(report.lostMatch[0], /m10/);
  /* nothing to keep: nothing is invented */
  const out2 = { id: 'x' }, r2 = { lostMatch: [] };
  assert.strictEqual(PP.keepLastKnown(out2, null, r2), false);
  assert.strictEqual(PP.keepLastKnown(out2, { id: 'x', paths: [], geometry: { kind: 'none' } }, r2), false);
  assert.strictEqual(r2.lostMatch.length, 0);
});
test('v604: a way a mapper tags railway=planned counts as proposed (Antalya\'s 4th stage was retagged so in Dec 2026)', () => {
  assert.strictEqual(PP.wayStatus({ railway: 'planned' }), 'proposed');
  assert.strictEqual(PP.wayStatus({ railway: 'construction' }), 'construction');
  assert.strictEqual(PP.wayStatus({ railway: 'rail' }), null);
  const l = H.json('planned-lines.json').cities.antalya.find(x => x.id === 'antalya-4-etap');
  assert.ok(l.geometry.mappedKm > 10, 'the 4th stage is mapped again: ' + l.geometry.mappedKm + ' km');
});
test('v604: build() uses the committed planned-lines.json as the last known alignment', () => {
  const s = H.read('transit_data/process-planned.cjs');
  assert.match(s, /keepLastKnown\(out, prevById\.get\(p\.id\), report\)/);
  assert.match(s, /lostMatch: \[\]/);
});
test('v604: the weekly job lists lost matches for a person, and the six-city pin no longer blocks its refresh', () => {
  assert.match(H.read('.github/workflows/planned.yml'), /"lostMatch"/);
  const t = H.read('transit_data/test/wave1b.test.cjs');
  assert.match(t, /VISION_INPUTS/);
});
test('v604: an offline pack is judged on the running lines; the weekly Vision refresh does not make it "out of date"', () => {
  assert.match(H.read('transit_data/test/offline-maps.test.cjs'), /P\.tilesFor\(lines\.filter\(l => l\.scope !== 'planned'\)\)/);
});

/* ---- the opening watcher ---- */
const W = mod('transit_data/check-openings.cjs');
test('v604: watcher: reads the lines Metro İstanbul lists as running from its page', () => {
  const html = '<a href="/Hatlarimiz/HatDetay?hat=M5">x</a><a href="/Hatlarimiz/HatDetay?hat=M12">y</a><a href="/Hatlarimiz/HatDetay?hat=M5">z</a><a href="/Hatlarimiz/HatDetay?hat=T1">t</a>';
  assert.deepStrictEqual(W.inServiceRefs(html), ['M12', 'M5', 'T1']);
  assert.deepStrictEqual(W.inServiceRefs('<html>maintenance</html>'), []);
});
test('v604: watcher: flags a line Metro İstanbul runs that the app does not, a passed target date, and a lost match', () => {
  const registry = { projects: [
    { id: 'm13', ref: 'M13', status: 'Under construction', target: { date: '2026-12-24', text: '24 Dec 2026' } },
    { id: 'm10', ref: 'M10', status: 'Under construction', target: { date: '2026-12-01', text: 'Dec 2026' } },
    { id: 'izm', ref: 'M2 Fuar', status: 'Under construction', target: { end: '2026-06-30', opening: false } },
    { id: 'm5x', ref: 'M5', partOf: 'M5', status: 'Under construction', target: { end: '2026-01-31' } },
  ] };
  const planned = { cities: { istanbul: [{ id: 'm7-hastane', ref: 'M7 Hastane', geometry: { kind: 'osm', kept: true, osmBase: '2026-07-28T00:00:00Z' } }] } };
  const running = ['M1A', 'M5', 'T1'];
  const f = W.findings({ registry, planned, running, inService: ['M5', 'M12', 'T1'], today: '2026-12-20' });
  const kinds = f.map(x => x.kind + ':' + x.ref).sort();
  assert.deepStrictEqual(kinds, ['due:M10', 'due:M5', 'in-service:M12', 'lost-match:M7 Hastane']);
  /* without the Metro İstanbul page (GitHub cannot reach it) the other two checks still run */
  assert.ok(!W.findings({ registry, planned, running, inService: null, today: '2026-12-20' }).some(x => x.kind === 'in-service'));
});
test('v604: watcher: nothing to report gives an empty message; something gives a dated list', () => {
  assert.strictEqual(W.issueBody([], '2026-12-20'), '');
  const b = W.issueBody([{ kind: 'due', ref: 'M10', text: 'x' }], '2026-12-20');
  assert.match(b, /M10/);
  assert.match(b, /2026-12-20/);
});
test('v604: the daily watcher job runs on GitHub and writes one issue, with no secret beyond GitHub\'s own token', () => {
  const y = H.read('.github/workflows/openings-watch.yml');
  assert.match(y, /schedule:/);
  assert.match(y, /issues: write/);
  assert.match(y, /check-openings\.cjs --issue/);
  assert.ok(!/secrets\.(?!GITHUB_TOKEN)/.test(y), 'only GITHUB_TOKEN');
  assert.ok(!/--mi\b/.test(y), 'GitHub cannot reach metro.istanbul: the phone reads it');
});
const KIT = path.join(H.ROOT, '..', 'Career building', 'Project Sectors', 'Map Building', 'A02-Server', 'kit', 'notices-dryrun.sh');
/* the kit lives in the owner's records folder, outside the repository: checked where it exists, skipped on GitHub */
test('v604: the phone runs the watcher with Metro İstanbul\'s list after the notices, and only logs it', { skip: !fs.existsSync(KIT) && 'the kit lives outside the repository' }, () => {
  const k = fs.readFileSync(KIT, 'utf8');
  assert.match(k, /check-openings\.cjs --mi/);
  assert.match(k, /openings\.log/);
  assert.ok(!/--issue/.test(k), 'the phone publishes nothing');
});
