'use strict';
/* TurkMaps V5.2 (route-planner follow-ups after V5.0). One shared test file: each V5.2 task appends its own section.
 * Each test runs the REAL built code: the ROUTERULES-PURE block is lifted out of the built page and run in vm. */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');

const APP = H.appScript().replace(/\r\n/g, '\n');
function region(name) {
  const a = APP.indexOf('/* ==' + name + '-PURE-START== */'), b = APP.indexOf('/* ==' + name + '-PURE-END== */');
  assert.ok(a >= 0 && b > a, 'the ' + name + '-PURE block is missing');
  return APP.slice(a, b);
}
const k = (() => {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(region('ROUTERULES') + '\nthis.f = { WALK_DETOUR, hubOf, changeMin };', ctx);
  return ctx.f;
})();

function live(ref, name) {
  const line = H.cities().istanbul.lines.find(l => l.ref === ref && l.scope !== 'planned');
  assert.ok(line, 'live İstanbul line ' + ref + ' is in the data');
  const s = (line.stations || []).find(x => x.name === name);
  assert.ok(s, ref + ' has a station called "' + name + '" in the data');
  return { ref, kind: line.kind, name: s.name, lat: s.lat, lng: s.lng };
}
function metres(a, b) {
  const rad = d => d * Math.PI / 180, R = 6371000, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat/2)**2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng/2)**2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* ===================== Task 1 (A1): a hub change never shows less than its walk ===================== */

test('v5.2: a hub change is never shorter than its street walk', () => {
  const a = live('M7', 'Kağıthane'), b = live('M11', 'Kağıthane');
  const m = metres(a, b);
  assert.ok(m > 250 && m < 350, 'Kağıthane M7 and M11 are about 299 m apart in the data (got ' + Math.round(m) + ')');
  const at = pace => k.changeMin(a.name, a.kind, a.ref, b.name, b.kind, b.ref, m, pace);
  assert.ok(Math.abs(at(80) - m * 1.35 / 80) < 1e-9, 'pace 80: the walk, not the 3.0 hub estimate');
  assert.ok(at(80) > 3.0, 'pace 80 is longer than the hub estimate');
  assert.ok(at(65) > at(80), 'a slower walker gets the longer walk');
  assert.ok(Math.abs(at(65) - m * 1.35 / 65) < 1e-9, 'pace 65 uses the rider\'s pace');
  // the floor lowers nothing: a close pair at Yenikapı keeps the hub minutes
  assert.strictEqual(k.changeMin('Yenikapı', 'marmaray', 'Marmaray', 'Yenikapı', 'subway', 'M2', 50, 80), 3.0);
  assert.strictEqual(k.changeMin('Sirkeci', 'marmaray', 'Marmaray', 'Sirkeci', 'tram', 'T1', 50, 80), 4.5);
});

/* ===================== Task 2 (B1 + B2): the walk wording ===================== */

function fnSrc(name) {
  const i = APP.indexOf('function ' + name + '(');
  assert.ok(i >= 0, 'function ' + name + ' not found');
  let depth = 0;
  for (let j = APP.indexOf('{', APP.indexOf(')', i)); j < APP.length; j++) {
    if (APP[j] === '{') depth++; else if (APP[j] === '}' && --depth === 0) return APP.slice(i, j + 1);
  }
  throw new Error('unbalanced ' + name);
}
function walkRows(lang, steps) {      // the REAL stepsHTML, run on walk-only steps
  const v = H.i18nValues()[lang];
  const ctx = { estimateFare: () => ({}), itinPlan: () => { throw new Error('no plan'); }, plannedStart: () => 0,
                t: key => v[key] };
  vm.createContext(ctx);
  vm.runInContext(fnSrc('stepsHTML') + '\nthis.f = stepsHTML;', ctx);
  return ctx.f({ steps });
}

test('v5.2: the walk to the destination says "from the platform"', () => {
  const html = walkRows('en', [
    { type: 'walk', to: 'Kadıköy', mins: 7, accessMin: 3 },
    { type: 'walk', dest: true, mins: 9, accessMin: 4 }]);
  const rows = html.split('<div class="step">').filter(Boolean);
  assert.strictEqual(rows.length, 2);
  assert.ok(/to the platform/.test(rows[0]) && !/from the platform/.test(rows[0]), 'the first walk still says "to the platform"');
  assert.ok(/incl\. 4 min from the platform/.test(rows[1]) && !/to the platform/.test(rows[1]), 'the last walk says "from the platform"');
});

test('v5.2: every language has walkInclAccessOut', () => {
  const v = H.i18nValues();
  const want = { en: 'incl. {n} min from the platform', tr: '{n} dk peron çıkışı dahil', ar: 'تشمل {n} دقيقة من الرصيف', fr: 'dont {n} min depuis le quai' };
  for (const lang in want) {
    assert.strictEqual(v[lang].walkInclAccessOut, want[lang], lang + '.walkInclAccessOut');
    assert.ok(v[lang].walkInclAccessOut.includes('{n}'), lang + ' keeps its {n}');
  }
  assert.ok(/walkInclAccessOut/.test(fnSrc('stepsHTML')), 'the step card reads the new key');
});

test('v5.2: the Turkish walk card says Yürüyerek', () => {
  const v = H.i18nValues();
  assert.strictEqual(v.tr.optWalkOnly, 'Yürüyerek');
  assert.strictEqual(v.en.optWalkOnly, 'Walk');
});

/* ===================== Task 3 (B3): a language change after Clear does not bring the trip back ===================== */

/* langKit: the app's own relocalise, selectOption, abandonSearch and the Clear / clear-route handlers, with the DOM and the drawing
   stubbed and everything else relocalise calls left undefined (it wraps each call in its own try). A search is: two cards open. */
function langKit() {
  const els = {}, el = () => ({ classList: { add() {}, remove() {}, toggle() {} }, style: {}, innerHTML: '' });
  const ctx = { optsGen: 0, currentOpts: [], currentOptIdx: 0, routeToken: 0, goState: null, chips: 0, shown: [], focus: 0,
    routeLayer: { clearLayers() {} }, clearRouteFocus() {}, setPoint() {}, setRouteFocus() { ctx.focus++; },
    renderOptChips() { ctx.chips++; }, showItinerary(res, it) { ctx.shown.push(it); ctx.goCurrent = { res, it }; }, goCurrent: null,
    plannerMode: 'trip', endpointLayer: { clearLayers() {} }, pickMode: null, renderEndpoints() {}, rebuildAdvRows() {}, drawAdvMarkers() {}, itinRefs: () => new Set(),
    document: { getElementById: id => els[id] || (els[id] = el()), querySelectorAll: () => [] } };
  vm.createContext(ctx);
  const handler = id => { const m = new RegExp("getElementById\\('" + id + "'\\)[\\s\\S]{0,40}?addEventListener\\('click', \\(\\)=>\\{([\\s\\S]*?)\\n\\s*\\}\\);").exec(APP);
    assert.ok(m, 'the ' + id + ' handler is found'); return m[1]; };
  const rf = /const reflow = \(\) => \{ if\(goCurrent\) showItinerary\(goCurrent\.res, goCurrent\.it\); \};/.exec(APP);
  assert.ok(rf, 'the Now/Depart/Arrive reflow is found');
  vm.runInContext([fnSrc('abandonSearch'), ...(APP.includes('function dropTrip(') ? [fnSrc('dropTrip')] : []), fnSrc('setPlannerTab'), fnSrc('selectOption'), fnSrc('relocalise'), rf[0] + ' this.reflow = reflow;',
    'this.clearClick = () => {' + handler('clear') + '};', 'this.clearRouteClick = () => {' + handler('clearRouteBtn') + '};'].join('\n'), ctx);
  ctx.search = () => { ctx.currentOpts = [{ res: {}, it: { n: 1 } }, { res: {}, it: { n: 2 } }]; ctx.currentOptIdx = 0; ++ctx.optsGen; };
  ctx.reset = () => { ctx.chips = 0; ctx.shown.length = 0; ctx.focus = 0; };
  return ctx;
}
test('v5.2: a language change after Clear does not bring the cleared trip back', () => {
  for (const how of ['clearClick', 'clearRouteClick']) {
    const x = langKit(); x.search(); x[how](); x.reset();
    x.relocalise();
    assert.strictEqual(x.shown.length, 0, how + ': showItinerary is not called after a language change');
    assert.strictEqual(x.focus, 0, how + ': the route focus is not set again');
    assert.strictEqual(x.chips, 0, how + ': the option chips are not redrawn');
  }
  // a NEW search after Clear is drawn again in the new language
  const n = langKit(); n.search(); n.clearClick(); n.search(); n.reset(); n.relocalise();
  assert.strictEqual(n.shown.length, 1, 'a new search after Clear is redrawn on a language change');
});
test('v5.2: a language change with an open trip redraws the open card in the new language', () => {
  const x = langKit(); x.search(); x.currentOptIdx = 1; x.reset();
  x.relocalise();
  assert.strictEqual(x.chips, 1, 'the chips are rebuilt');
  assert.deepStrictEqual(x.shown.map(s => s.n), [2], 'the open (second) card is drawn again');
});
test('v5.2: peeking at the Adventure tab and coming back keeps the trip (chips tap, count)', () => {
  const x = langKit(); x.search(); x.selectOption(0);
  x.setPlannerTab('adv'); x.setPlannerTab('trip'); x.reset();
  assert.strictEqual(x.currentOpts.length, 2, 'the cards are still there');
  x.selectOption(1);
  assert.deepStrictEqual(x.shown.map(v => v.n), [2], 'tapping a chip draws its card');
});
test('v5.2: after Clear a Now/Depart/Arrive change does not draw the cleared trip', () => {
  for (const how of ['clearClick', 'clearRouteClick']) {
    const x = langKit(); x.search(); x.selectOption(0); x[how](); x.reset();
    x.reflow();
    assert.strictEqual(x.shown.length, 0, how + ': the time-mode reflow draws nothing');
    assert.strictEqual(x.goCurrent, null, how + ': nothing remembered for Go');
  }
  const y = langKit(); y.search(); y.selectOption(0); y.reset(); y.reflow();
  assert.strictEqual(y.shown.length, 1, 'with an open trip the reflow still redraws it');
});
test('v5.2: a language change on the Adventure tab does not draw the trip over it', () => {
  const x = langKit(); x.search(); x.setPlannerTab('adv'); x.reset();
  x.relocalise();
  assert.strictEqual(x.shown.length, 0, 'no trip drawn on the Adventure tab');
  assert.strictEqual(x.chips, 0);
});

/* ===================== Task 3b (B4): Go shows the walk a dropped bus hop left ===================== */

function goKit(gapM, hub) {
  const R = 6371000, rad = d => d * Math.PI / 180;
  const metersBetween = (a, b) => {
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]), la1 = rad(a[0]), la2 = rad(b[0]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const at = n => ({ lat: 41 + n / 111195, lng: 29 });
  const nodeMeta = {
    a1: { ref: 'A', kind: 'subway', name: 'Alpha', ...at(0) },    a2: { ref: 'A', kind: 'subway', name: 'Beta', ...at(2000) },
    b1: { ref: '15', kind: 'bus', name: 'Gamma', ...at(2000 + gapM) }, b2: { ref: '15', kind: 'bus', name: 'Delta', ...at(4000 + gapM) },
  };
  if (hub) {   // a deep-side hub pair: Marmaray Yenikapı to the metro's Yenikapı
    for (const n of ['a1', 'a2']) Object.assign(nodeMeta[n], { ref: 'MARMARAY', kind: 'marmaray' }); nodeMeta.a2.name = 'Yenikapı';
    for (const n of ['b1', 'b2']) Object.assign(nodeMeta[n], { ref: 'T1', kind: 'tram' }); nodeMeta.b1.name = 'Yenikapı';
  }
  const ctx = { nodeMeta, metersBetween, WALK: 80, t: s => s, Date, Math };
  vm.createContext(ctx);
  vm.runInContext(region('ROUTERULES') + '\n' + fnSrc('itDoor') + '\n' + fnSrc('buildGoPlan') + '\nthis.go = buildGoPlan;', ctx);
  const res = { path: ['a1', 'a2', 'b1', 'b2'], origin: { name: 'O', ...at(0) }, dest: { name: 'D', ...at(4000 + gapM) } };
  const it = { steps: [], total: 40, doorTotal: 40 };
  return { go: () => ctx.go(res, it), it, ctx, res };
}

test('v5.2: Go shows the walk between two rides that a dropped bus hop left', () => {
  const x = goKit(600), steps = x.go().steps;
  assert.deepStrictEqual(Array.from(steps, s => s.type), ['ride', 'walk', 'ride'], 'ride, walk, ride: ' + steps.map(s => s.type));
  const w = steps[1];
  assert.ok(w.to === 'Gamma' && !w.dest, 'the walk leads to the next boarding stop');
  assert.ok(Math.abs(w.metres - 600) < 5, 'about 600 m: ' + w.metres);
  assert.ok(Math.abs(w.mins - 600 * 1.35 / 80) < 0.1, 'real metres x 1.35 / pace: ' + w.mins);
  assert.ok(w.toLat === steps[2].stops[0].lat, 'it ends where the next ride starts');
  // the card's own middle walk, when it has one, is the one shown
  x.it.steps.push({ type: 'ride' }, { type: 'walk', mins: 9.5, to: 'Gamma', metres: 640 }, { type: 'ride' });
  const w2 = x.go().steps[1];
  assert.ok(w2.mins === 9.5 && w2.metres === 640, 'the card\'s minutes and metres: ' + w2.mins + ' / ' + w2.metres);
  assert.strictEqual(x.go().steps.filter(s => s.type === 'walk').length, 1, 'and it is not taken for the first walk');
});
test('v5.2: a same-platform change gets no extra walk step', () => {
  const steps = goKit(20).go().steps;
  assert.ok(!steps.some(s => s.type === 'walk'), 'no walk: ' + steps.map(s => s.type));
  assert.strictEqual(steps.filter(s => s.type === 'transfer').length, 1, 'the change prompt stays');
});
test('v5.2: a hub change Go walks shows the card change minutes, the hub floor included', () => {
  const x = goKit(160, true), w = x.go().steps[1];
  assert.strictEqual(w.type, 'walk', 'a walk at 160 m');
  assert.strictEqual(w.mins, 4.5, 'the deep-side hub floor, as the card budgets it (not ~2.7): ' + w.mins);
  const y = goKit(600, false).go().steps[1];
  assert.ok(Math.abs(y.mins - 600 * 1.35 / 80) < 0.1, 'away from a hub it is the street walk: ' + y.mins);
  // a middle walk with no stop name does not match every gap
  const z = goKit(600); z.it.steps.push({ type: 'ride' }, { type: 'walk', mins: 1, metres: 5 }, { type: 'ride' });
  assert.ok(Math.abs(z.go().steps[1].mins - 600 * 1.35 / 80) < 0.1, 'a nameless walk is not taken for this gap');
});
test('v5.2: the Go walk at a change still says which line to take', () => {
  const x = goKit(600), plan = x.go(), html = {};
  const ctx = x.ctx;
  Object.assign(ctx, { goState: { plan, si: 1, stopIdx: 0 }, BUS_COLOR: '#bus', colorForLine: r => '#c' + r, inkOn: () => '#000',
    mGlyph: () => 'M', lineByRef: {}, svgEsc: v => String(v), LOCALE: {}, lang: 'en', timeOpts: o => o, Intl, Date,
    t: k => ({ take: 'take', walkToShort: 'walk to', minUnit: 'min' }[k] || k),
    document: { getElementById: id => ({ set innerHTML(v) { html[id] = v; }, set textContent(v) { html[id] = v; } }) } });
  vm.runInContext(fnSrc('renderGo') + ';renderGo();', ctx);
  assert.ok(/take 15/.test(html.goNow), 'the text says take 15: ' + html.goNow);
  assert.ok(/class="badge"[^>]*>15</.test(html.goNow), 'and the line badge shows 15: ' + html.goNow);
  assert.ok(/walk to Gamma/.test(html.goNow), 'still a walk to the stop');
});
