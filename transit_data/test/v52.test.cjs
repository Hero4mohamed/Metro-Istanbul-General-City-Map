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
/* a function's source when the build has it, else nothing: a helper a later fix added, loaded where the code under test may call it */
function fnSrcIf(name) { return APP.indexOf('function ' + name + '(') >= 0 ? fnSrc(name) : ''; }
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
  // relocalise sweeps the zero-argument render* functions; RELOCALISE_SKIP is the app's opt-out list
  const RELOCALISE_SKIP = new Set(['renderOptChips']);
  const ctx = { RELOCALISE_SKIP, optsGen: 0, currentOpts: [], currentOptIdx: 0, routeToken: 0, goState: null, chips: 0, shown: [], focus: 0,
    routeLayer: { clearLayers() {} }, clearRouteFocus() {}, setPoint() {}, setRouteFocus() { ctx.focus++; },
    renderOptChips() { ctx.chips++; }, showItinerary(res, it) { ctx.shown.push(it); ctx.goCurrent = { res, it }; }, goCurrent: null,
    plannerMode: 'trip', endpointLayer: { clearLayers() {} }, routeToken: 0, pickMode: null, renderEndpoints() {}, rebuildAdvRows() {}, drawAdvMarkers() {}, itinRefs: () => new Set(),
    document: { getElementById: id => els[id] || (els[id] = el()), querySelectorAll: () => [] } };
  vm.createContext(ctx);
  /* V6.0.1: a button may name its function (the Clear button calls clearTrip) instead of an inline arrow */
  const handler = id => { const m = new RegExp("getElementById\\('" + id + "'\\)[\\s\\S]{0,40}?addEventListener\\('click', \\(\\)=>\\{([\\s\\S]*?)\\n\\s*\\}\\);").exec(APP)
      || new RegExp("getElementById\\('" + id + "'\\)\\.addEventListener\\('click', (\\w+)\\);").exec(APP);
    assert.ok(m, 'the ' + id + ' handler is found'); return /^\w+$/.test(m[1]) ? m[1] + '();' : m[1]; };
  const rf = /const reflow = \(\) => \{ if\(goCurrent\) showItinerary\(goCurrent\.res, goCurrent\.it\); \};/.exec(APP);
  assert.ok(rf, 'the Now/Depart/Arrive reflow is found');
  vm.runInContext([fnSrc('abandonSearch'), ...(APP.includes('function dropTrip(') ? [fnSrc('dropTrip')] : []), ...(APP.includes('function clearTrip(') ? [fnSrc('clearTrip')] : []), fnSrc('setPlannerTab'), fnSrc('selectOption'), fnSrc('i18nRoot'), fnSrc('languageRenderers'), fnSrc('relocalise'), rf[0] + ' this.reflow = reflow;',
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
  const ctx = { nodeMeta, metersBetween, WALK: 80, t: s => s, Date, Math, transferBuffer: () => 1 };
  vm.createContext(ctx);
  vm.runInContext(region('ROUTERULES') + '\n' + fnSrc('itDoor') + '\n' + fnSrcIf('changeWalkMin') + '\n' + fnSrc('buildGoPlan') + '\nthis.go = buildGoPlan;', ctx);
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

/* ===================== Task 4 (B5): peak hours follow the day you travel ===================== */

/* dayKit: the app's own planDayType / planDay / searchDay / useRouteDay, on a stubbed clock: `now` is İstanbul's minute of day
   and `wd` its weekday ('Mon' … 'Sun', what istWeekday reads off the clock). */
function dayKit(now, wd, when) {
  const ctx = { nowIstanbulMin: () => now, istWeekday: () => wd, planWhen: when || { mode: 'now', min: null }, _waitFacts: [] };
  vm.createContext(ctx);
  vm.runInContext([fnSrc('weekdayType'), fnSrc('depDayType'), fnSrc('planDayType'), fnSrc('planDay'), fnSrc('searchDay'),
    fnSrc('useRouteDay'), 'var _routeDay = null;', 'this.f = { planDayType, planDay, searchDay, useRouteDay, day: () => _routeDay };'].join('\n'), ctx);
  return { ctx, ...ctx.f };
}
const HM = s => +s.slice(0, 2) * 60 + +s.slice(3);

test("v5.2: a departure time earlier than now is tomorrow's service", () => {
  const f = dayKit(0, 'Mon').planDayType, dep = m => ({ mode: 'depart', min: HM(m) });
  assert.strictEqual(f(dep('08:30'), HM('23:00'), 'Fri'), 'sat', 'Friday 23:00 planning 08:30: Saturday service');
  assert.strictEqual(f(dep('07:00'), HM('22:00'), 'Sat'), 'sun', 'Saturday 22:00 planning 07:00: Sunday service');
  assert.strictEqual(f(dep('08:30'), HM('23:00'), 'Sun'), 'wd', 'Sunday 23:00 planning 08:30: Monday, a weekday');
  assert.strictEqual(f(dep('08:30'), HM('23:00'), 'Mon'), 'wd', 'Monday night planning 08:30: Tuesday, a weekday');
  assert.strictEqual(f(dep('08:30'), HM('23:00'), 'Thu'), 'wd', 'Thursday night planning 08:30: Friday, a weekday');
  // a time still to come today is today
  assert.strictEqual(f(dep('23:30'), HM('23:00'), 'Fri'), 'wd', 'Friday 23:00 planning 23:30: still Friday');
  assert.strictEqual(f(dep('23:00'), HM('23:00'), 'Sat'), 'sat', 'the current minute is today');
  // arrive-by follows the same rule
  assert.strictEqual(f({ mode: 'arrive', min: HM('08:30') }, HM('23:00'), 'Fri'), 'sat', 'Friday 23:00 arriving by 08:30: Saturday');
  // the app's own planDay reads planWhen and the clock
  assert.strictEqual(dayKit(HM('23:00'), 'Fri', dep('08:30')).planDay(), 'sat', 'planDay: the plan, not the clock');
  assert.strictEqual(dayKit(HM('23:00'), 'Fri', dep('08:30')).searchDay(), 'sat', 'searchDay: a planned departure');
});

test('v5.2: arrive-by 09:00 set at 08:50 is today', () => {
  const f = dayKit(0, 'Mon').planDayType, arr = { mode: 'arrive', min: HM('09:00') };
  assert.strictEqual(f(arr, HM('08:50'), 'Mon'), 'wd', 'Monday 08:50 arriving by 09:00: today');
  assert.strictEqual(f(arr, HM('08:50'), 'Fri'), 'wd', 'Friday 08:50 arriving by 09:00: Friday, not Saturday');
  assert.strictEqual(f(arr, HM('08:50'), 'Sat'), 'sat', 'Saturday 08:50 arriving by 09:00: Saturday, not Sunday');
  /* The search: routeOptions probes at 09:00 and anchors one journey-length earlier (08:20, before now). Every search it runs
     gets the rider's day, which the anchor does not move. Friday, so a flip to tomorrow would read 'sat'. */
  const k = dayKit(HM('08:50'), 'Fri', arr), calls = [];
  Object.assign(k.ctx, {
    performance: { now: () => 0 }, clearWaitCache() {}, walkOption: () => null, fillSiblings() {},
    routeXY(o, d, pen, start, near, day) { calls.push({ start, day }); return calls.length === 1 ? { doorTotal: 40, total: 40 } : null; },
  });
  vm.runInContext(fnSrc('searchStartMin') + '\n' + fnSrc('routeOptions') + '\nthis.ro = routeOptions;', k.ctx);
  k.ctx.ro({ lat: 41, lng: 29 }, { lat: 41.1, lng: 29 }, 4);
  assert.ok(calls.length >= 2, 'the probe and a search ran: ' + calls.length);
  assert.strictEqual(calls[0].start, HM('09:00'), 'the probe is at the arrival time');
  assert.ok(calls[1].start < HM('08:50'), 'the anchor is earlier than now (' + calls[1].start + ')');
  assert.deepStrictEqual(calls.map(c => c.day), calls.map(() => 'wd'), 'every search runs on today\'s (Friday\'s) service');
  // and the planned day really reaches the waits: routeXY keeps the day it is given (the engine's waits read _routeDay)
  assert.strictEqual(k.useRouteDay('wd'), 'wd');
  assert.strictEqual(k.day(), 'wd', 'the search day the waits read');
});

test('v5.2: "now" is today', () => {
  const f = dayKit(0, 'Mon').planDayType;
  for (const [wd, want] of [['Fri', 'wd'], ['Sat', 'sat'], ['Sun', 'sun'], ['Mon', 'wd']]) {
    assert.strictEqual(f({ mode: 'now', min: null }, HM('23:00'), wd), want, 'now on ' + wd);
    assert.strictEqual(f({ mode: 'now', min: HM('08:00') }, HM('23:00'), wd), want, 'now ignores a stale minute (' + wd + ')');
    assert.strictEqual(f({ mode: 'depart', min: null }, HM('23:00'), wd), want, 'no time chosen is now (' + wd + ')');
    assert.strictEqual(f(null, HM('23:00'), wd), want, 'no plan at all is now (' + wd + ')');
  }
  assert.strictEqual(dayKit(HM('23:00'), 'Sat').planDay(), 'sat', 'planDay with planWhen = now');
  assert.strictEqual(dayKit(HM('23:00'), 'Sat', { mode: 'arrive', min: HM('08:00') }).searchDay(), 'sat',
    'searchDay follows searchStartMin: an arrive-by search with no start of its own starts now, today');
});

test('v5.2: the timeline reads its departures on the planned day', () => {
  /* the app's own itinPlan, timetable side stubbed: it records the day it asks departureInfo and checkTransfer for */
  const k = dayKit(HM('23:00'), 'Fri', { mode: 'depart', min: HM('08:30') }), asked = [];
  const ride = (ref, a) => ({ type: 'ride', ref, stops: 4, refId: a, bus: true, from: 'S' + a, to: 'S' + (a + 1),
    fromLat: 41 + a / 100, fromLng: 29, toLat: 41 + (a + 1) / 100, toLng: 29 });
  Object.assign(k.ctx, { lineByRef: {}, WALK: 80, metersBetween: () => 100, transferBuffer: () => 1, changeMin: () => 2,
    expectedWaitFor: h => h / 2, waitAt: () => 5, legArrival: () => null,
    journeyConfidence: () => ({ level: 'low', exactLegs: 0, legs: 0, allExact: false }),
    departureInfo: (ref, o) => { asked.push(['dep', o.day]); return { exact: false, next: null, waitMin: 5, headwayMin: 10 }; },
    checkTransfer: (arr, a, b, o) => { asked.push(['xfer', o && o.day]); return { readyMin: arr + 1, verdict: 'frequency' }; } });
  vm.runInContext(fnSrcIf('changeWalkMin') + '\n' + fnSrc('itinPlan') + '\nthis.plan = itinPlan;', k.ctx);
  k.ctx.plan({ steps: [ride('A', 1), { type: 'transfer' }, ride('B', 2)], total: 30 }, HM('08:30'));
  assert.deepStrictEqual(asked, [['dep', 'sat'], ['xfer', 'sat'], ['dep', 'sat']], 'Friday night planning 08:30: Saturday\'s departures');
  assert.strictEqual(k.day(), 'sat', 'and the engine waits the timeline reads are on that day too');

  /* the real departureInfo picks the bus column of the day it is given, and checkTransfer passes the day on */
  const c = { BUS_SCHED: { X: [{ wd: { first: '06:00', last: '23:00', hw: 10 }, sat: { first: '08:00', last: '22:00', hw: 20 } }] },
    lineClosedAt: () => null, nowIstanbulMin: () => HM('23:00'), depDayType: () => 'wd', istWeekday: () => 'Fri', Math, Object,
    metersBetween: () => 50, WALK: 80, transferBuffer: () => 2, interchangeSize: () => 1, verdictForSlack: () => 'ok' };
  vm.createContext(c);
  vm.runInContext([fnSrc('hhmmToMin'), fnSrc('departureInfo'), 'this.di = departureInfo;'].join('\n'), c);
  assert.strictEqual(c.di('X', { afterMin: HM('07:00'), bus: true, day: 'sat' }).next, HM('08:00'), 'Saturday: the first bus is 08:00');
  assert.strictEqual(c.di('X', { afterMin: HM('07:00'), bus: true, day: 'wd' }).next, HM('07:00'), 'a weekday: every 10 min from 06:00');
  assert.strictEqual(c.di('X', { afterMin: HM('07:00'), bus: true }).next, HM('07:00'), 'no day given: today (the clock)');
  const seen = [];
  c.departureInfo = (ref, o) => { seen.push(o.day); return { exact: true, next: o.afterMin + 1, waitMin: 1, headwayMin: 10 }; };
  vm.runInContext(fnSrc('checkTransfer') + '\nthis.ct = checkTransfer;', c);
  c.ct(HM('08:30'), { lat: 41, lng: 29, name: 'S1' }, { lat: 41, lng: 29.001, ref: 'X', bus: true, name: 'S2' }, { day: 'sat' });
  assert.ok(seen.length && seen.every(d => d === 'sat'), 'checkTransfer asks for the planned day: ' + seen);
});

test('v5.2: a plan keeps the day it was searched on when it is redrawn later', () => {
  /* Friday 08:25, "depart 08:30": the search runs on Friday's service. At 08:31 a redraw (the timeline, Go, a reminder, the
     assistant's what_if_later) sees 08:30 < now; it must not move the trip to Saturday's columns. */
  let now = HM('08:25');
  const k = dayKit(0, 'Fri', { mode: 'depart', min: HM('08:30') }), asked = [];
  k.ctx.nowIstanbulMin = () => now;
  let cards = null;
  Object.assign(k.ctx, {
    performance: { now: () => 0 }, clearWaitCache() {}, fillSiblings() {}, optDoor: x => x.it.doorTotal,
    routeXY(o, d, pen, start, near, day) { return cards ? null : { doorTotal: 20, total: 20, day }; },
    walkOption: (o, d, f, w, t0) => (cards = 1, { res: { walk: true }, it: { steps: [{ type: 'walk', mins: 5 }], total: 5, doorTotal: 5 } }),
    buildItinerary: () => ({ steps: [], total: 20, doorTotal: 20, walkOnly: true }), applyShortBusRule: (r, it) => it, mergeDuplicates: a => a,
    lineByRef: {}, WALK: 80, metersBetween: () => 100, transferBuffer: () => 1, changeMin: () => 2, expectedWaitFor: h => h / 2,
    waitAt: () => 5, legArrival: () => null, journeyConfidence: () => ({ level: 'low', exactLegs: 0, legs: 0, allExact: false }),
    departureInfo: (ref, o) => { asked.push(o.day); return { exact: false, next: null, waitMin: 5, headwayMin: 10 }; },
    checkTransfer: (arr, a, b, o) => { asked.push(o && o.day); return { readyMin: arr + 1, verdict: 'frequency' }; } });
  vm.runInContext([fnSrc('searchStartMin'), fnSrc('routeOptions'), fnSrc('itinPlan'), 'this.ro = routeOptions; this.plan = itinPlan;'].join('\n'), k.ctx);
  const opts = k.ctx.ro({ lat: 41, lng: 29 }, { lat: 41.1, lng: 29 }, 4);
  assert.ok(opts.length >= 1, 'a card came back');
  const ride = { type: 'ride', ref: 'X', stops: 4, refId: 1, bus: true, from: 'A', to: 'B', fromLat: 41, fromLng: 29, toLat: 41.01, toLng: 29 };
  const it = opts[0].it; it.steps = [ride]; it.total = 20;
  k.ctx.plan(it, HM('08:30'));
  assert.deepStrictEqual(asked, ['wd'], 'drawn at 08:25: Friday');
  now = HM('08:31'); asked.length = 0;
  k.ctx.plan(it, HM('08:30'));
  assert.deepStrictEqual(asked, ['wd'], 'redrawn at 08:31: still Friday, the day the card was searched on');
  assert.strictEqual(k.day(), 'wd', 'and the engine waits the timeline reads stay on Friday');
  // a trip that never came from routeOptions (an Adventure leg, a Go reroute) still asks the plan's day
  asked.length = 0; k.ctx.plan({ steps: [ride], total: 20 }, HM('08:30'));
  assert.deepStrictEqual(asked, ['sat'], 'an itinerary with no searched day of its own: planDay');
});

/* ===================== Task 5 (B7): no extra slow bus cards ===================== */

/* The app's own routeOptions, the engine stubbed: routeXY hands back the scripted door-to-door times in order (one distinct line each,
   so none is a duplicate), then nothing. Returns the refs of the cards and how many searches ran. */
function slowKit(times, maxOpts) {
  const k = dayKit(HM('12:00'), 'Mon'), script = times.slice(); let calls = 0;
  Object.assign(k.ctx, {
    performance: { now: () => 0 }, clearWaitCache() {}, walkOption: () => null, fillSiblings() {},
    routeXY() { calls++; return script.length ? { door: script.shift(), ref: 'L' + calls } : null; },
    buildItinerary: res => ({ steps: [{ type: 'ride', ref: res.ref }], total: res.door, doorTotal: res.door }),
    applyShortBusRule: (res, it) => it, mergeDuplicates: a => a,
  });
  vm.runInContext([fnSrc('optDoor'), fnSrc('searchStartMin'), fnSrc('routeOptions'), 'this.ro = routeOptions;'].join('\n'), k.ctx);
  const opts = k.ctx.ro({ lat: 41, lng: 29 }, { lat: 41.1, lng: 29 }, maxOpts);
  return { doors: [...opts.map(x => x.it.doorTotal)], calls };
}

test('v5.2: the detour filter measures from the fastest card, not card 1', () => {
  // card 1 = 50, a later card = 38, a bus card = 90: 90 > 2.2 x 38 = 83.6 (it is under 2.2 x 50 = 110, so card 1 alone keeps it)
  const r = slowKit([50, 38, 90], 4);
  assert.deepStrictEqual(r.doors, [50, 38], 'the 90-minute card is dropped: ' + JSON.stringify(r.doors));
  // a slow card kept before the fast one turned up goes when it does: 90 came second (under 2.2 x 50), 38 third
  assert.deepStrictEqual(slowKit([50, 90, 38], 4).doors, [50, 38], 'the final pass measures from the fastest too');
  // the rule is a ratio, not a cut-off: 83 stays (83 <= 83.6)
  assert.deepStrictEqual(slowKit([50, 38, 83], 4).doors, [50, 38, 83], '83 is within 2.2 x 38');
  // the first card is always kept, even when a later card is under 1/2.2 of it
  assert.deepStrictEqual(slowKit([100, 30], 4).doors, [100, 30], 'card 1 stays whatever follows');
});

test('v5.2: a dropped slow card frees its slot for another search', () => {
  /* maxOpts 2: a too-slow result (> 2.2 x 30 = 66) must not use up the slot; the acceptable 35 after it is kept. (Task 6 fix round 2:
     one drop is refilled; two in a row end the refills, next test.) */
  const r = slowKit([30, 80, 35], 2);
  assert.deepStrictEqual(r.doors, [30, 35], 'the slow card is gone and the 35 is found: ' + JSON.stringify(r.doors));
  assert.strictEqual(r.calls, 3, 'every scripted search ran');
});

test('v5.2: two slow results in a row end the refills', () => {
  /* Task 6 fix round 2 (speed, G10 08:30): after two results in a row are dropped as too slow, the search stops. The 35 after
     them is never searched. */
  const r = slowKit([30, 80, 81, 35], 4);
  assert.deepStrictEqual(r.doors, [30], 'only card 1: ' + JSON.stringify(r.doors));
  assert.strictEqual(r.calls, 3, 'card 1 and the two slow results, then the loop stops: ' + r.calls);
  // a kept result between two drops starts the count again
  const k = slowKit([30, 80, 40, 81, 45], 4);
  assert.deepStrictEqual(k.doors, [30, 40, 45], 'drop, keep, drop, keep: ' + JSON.stringify(k.doors));
});

test('v5.2: slow results still count, so the search stops at the counted bound', () => {
  /* Task 6 fix round 1: a card the 2.2x filter drops frees its slot but its search COUNTS (V5.0's maxOpts+4 bound). Card 1 = A (30),
     then street buses S (absorbed into card 1: never counted, never a card) alternate with too-slow routes T (door 100, dropped),
     so no two drops come in a row. Card 1 + 7 drops = 8 counted searches for maxOpts 4: 1 + 7 S + 7 T = 15 searches, then stop. */
  const routes = [{ lines: ['A'], door: 30 }];
  for (let i = 1; i <= 16; i++) routes.push({ lines: ['S' + i], door: 31, cost: 40 + 2 * i }, { lines: ['T' + i], door: 100, cost: 41 + 2 * i });
  const r = lineKit(routes, 4, { merge: a => a.filter((x, i) => i === 0 || !/^S/.test(x.sig)) });
  assert.deepStrictEqual(r.cards, ['A'], 'only card 1');
  assert.strictEqual(r.log.length, 15, 'card 1 + 7 S + 7 dropped T, then the counted bound: ' + r.log.length);
});

/* ===================== Task 6 (C4): the lost rail alternatives, one line at a time ===================== */

/* lineKit: the app's own routeOptions over a scripted network. `routes` are { lines: [...], door } (door-to-door minutes). The
   stubbed routeXY answers like the engine: the route with the lowest search cost, its door time (or `cost` when the search's own
   synthetic change penalties make it differ) plus 45 for each line it rides that the search penalises (the engine's +45 for a used line); a tie goes to the route listed first. Every search is logged
   with its penalty and the clock when it started; `msPerSearch` moves the clock (performance.now) on by that much per search. */
function lineKit(routes, maxOpts, o) {
  o = o || {};
  const k = dayKit(HM(o.now || '12:00'), 'Mon'), log = []; let clock = 0;
  Object.assign(k.ctx, {
    performance: { now: () => clock }, clearWaitCache() {}, walkOption: () => null, fillSiblings() {},
    routeXY(oo, d, pen) {
      log.push({ pen: pen ? [...pen].sort() : [], at: clock }); clock += o.msPerSearch || 0;
      let best = null, bc = Infinity;
      for (const r of routes) { const c = (r.cost != null ? r.cost : r.door) + 45 * r.lines.filter(l => pen && pen.has(l)).length; if (c < bc) { bc = c; best = r; } }
      return best ? { route: best, path: best.lines.slice() } : null;   // path: one node per line (nodeMeta below)
    },
    nodeMeta: new Proxy({}, { get: (t, key) => ({ ref: key }) }),
    buildItinerary: res => ({ steps: res.route.lines.map(ref => ({ type: 'ride', ref })), total: res.route.door, doorTotal: res.route.door }),
    applyShortBusRule: (res, it) => it, mergeDuplicates: o.merge || (a => a),
  });
  vm.runInContext([fnSrc('optDoor'), fnSrc('searchStartMin'), fnSrc('routeOptions'), 'this.ro = routeOptions;'].join('\n'), k.ctx);
  const opts = k.ctx.ro({ lat: 41, lng: 29 }, { lat: 41.1, lng: 29 }, maxOpts);
  return { cards: [...opts.map(x => x.it.steps.map(s => s.ref).join('>'))], log };   // copied out of the vm realm
}

test('v5.2: avoiding one line at a time finds an alternative that shares the first line', () => {
  /* Metrokent → Yenikapı (G15). Card 1 is M3 › Marmaray. M3 › M1A shares the first line. The cumulative search penalises M3 AND
     Marmaray, so M3 › M1A pays +45 and the three street buses (each within 2.2x) fill the cards first: V5.0 never offered it. */
  const routes = [{ lines: ['M3', 'Marmaray'], door: 30 }, { lines: ['B1'], door: 50 }, { lines: ['B2'], door: 52 },
    { lines: ['B3'], door: 54 }, { lines: ['M3', 'M1A'], door: 34 }];
  const r = lineKit(routes, 4);
  assert.strictEqual(r.cards[0], 'M3>Marmaray', 'card 1 is the fastest route');
  assert.ok(r.cards.includes('M3>M1A'), 'M3 › M1A is offered: ' + JSON.stringify(r.cards));
  assert.ok(r.cards.length <= 4, 'within maxOpts');
  // the searches: card 1, then one search per line of card 1 (in route order) penalising that line alone, then the cumulative ones
  assert.deepStrictEqual(r.log.slice(0, 3).map(x => x.pen), [[], ['M3'], ['Marmaray']], 'one line at a time, in route order');
  /* then the cumulative searches as before, every line of card 1 penalised. (Fix round 1: the first of them, {M3, Marmaray}, is
     answered by the {M3} search's B1, which rides neither, so the next routeXY call is {B1, M3, Marmaray}.) */
  assert.deepStrictEqual(r.log[3].pen, ['B1', 'M3', 'Marmaray'], 'then the cumulative searches: every line of card 1 and more');
  // at most three one-line searches, however many lines card 1 rides
  const long = lineKit([{ lines: ['A', 'B', 'C', 'D'], door: 30 }, { lines: ['Z'], door: 40 }], 4);
  assert.deepStrictEqual(long.log.slice(1, 4).map(x => x.pen), [['A'], ['B'], ['C']], 'the first three lines, one each');
  assert.deepStrictEqual([...long.log.filter(x => x.pen.length === 1).map(x => x.pen[0])], ['A', 'B', 'C'], 'no fourth one-line search');
});

test('v5.2: a search whose answer cannot change is not run again', () => {
  /* Fix round 1 (speed, G10): card 1 = A › B. The one-line search {A} finds X, which rides neither A nor B. The cumulative search
     {A, B} adds only B, which X does not ride: X's cost is unchanged and every other route's cost can only rise, so the answer is
     X again. It is taken from the earlier search instead of searched again; the cards are the same. */
  const routes = [{ lines: ['A', 'B'], door: 37 }, { lines: ['X'], door: 55 }, { lines: ['Y'], door: 60 }, { lines: ['Z'], door: 62 }];
  const r = lineKit(routes, 4);
  assert.deepStrictEqual(r.cards, ['A>B', 'X', 'Y', 'Z'], 'the same cards');
  assert.deepStrictEqual(r.log.map(x => x.pen), [[], ['A'], ['B'], ['A', 'B', 'X'], ['A', 'B', 'X', 'Y']],
    'no routeXY call for {A, B}: its answer is X, from the {A} search');
  // a search that adds a line the earlier answer rides IS run: {A, B, X} adds X, so X's cost changes
  assert.ok(r.log.some(x => x.pen.join() === 'A,B,X'), 'the next search runs');
});

test('v5.2: one-line searches stay inside the time budget and the ceiling', () => {
  // slow searches (1 s each): card 1 takes 1 s, the budget (1200 ms) allows one more search, the one-line ones included
  const slow = lineKit([{ lines: ['A', 'B', 'C'], door: 30 }, { lines: ['Z'], door: 40 }], 4, { msPerSearch: 1000 });
  assert.strictEqual(slow.log.length, 2, 'card 1 and one search inside the budget: ' + JSON.stringify(slow.log));
  assert.ok(slow.log.slice(1).every(x => x.at <= 1200), 'no search starts once the budget is spent');
  /* the ceiling: every later answer is a new street bus absorbed into card 1 (a same-street merge: found nothing new, never
     counted, never a card of its own). Nothing else ends the loop, so it runs into SEARCH_CEILING = 3 x (maxOpts + 4) = 24
     searches, the one-line ones among them. (Fix round 1: a 2.2x-dropped result now counts, so this uses merges, which do not.) */
  const routes = [{ lines: ['A', 'B', 'C'], door: 30 }];
  for (let i = 1; i <= 60; i++) routes.push({ lines: ['S' + i], door: 31 + i / 100 });
  const ceil = lineKit(routes, 4, { merge: a => a.filter((x, i) => i === 0 || !/^S/.test(x.sig)) });
  assert.ok(ceil.log.length <= 24, 'no more than SEARCH_CEILING searches in all: ' + ceil.log.length);
  assert.ok(ceil.log.length >= 20, 'the loop did run up to the ceiling (one answer is reused, not searched): ' + ceil.log.length);
  assert.deepStrictEqual(ceil.log.slice(1, 4).map(x => x.pen), [['A'], ['B'], ['C']], 'the one-line searches ran');
  assert.deepStrictEqual(ceil.cards, ['A>B>C'], 'only card 1 (every street bus is absorbed into it)');
});

test("v5.2: a 02:00 search keeps V5.0's first card", () => {
  /* 02:00: the first train (M2 › M1A, a long wait for the 06:00 service) is the engine's answer. A night bus the one-line search
     finds is quicker door to door (its search cost, with the change penalties, is not), but card 1 stays the first train, as V5.0
     showed it. Searches are slow at night (400 ms):
     the extras stop at the time budget. */
  const routes = [{ lines: ['M2', 'M1A'], door: 250 }, { lines: ['N1'], door: 230, cost: 262 }, { lines: ['N2'], door: 260 },
    { lines: ['M2', 'T1'], door: 255 }];
  const r = lineKit(routes, 4, { now: '02:00', msPerSearch: 400 });
  assert.strictEqual(r.cards[0], 'M2>M1A', 'card 1 is still the first train: ' + JSON.stringify(r.cards));
  assert.ok(r.log.slice(1).every(x => x.at <= 1200), 'every extra search started inside ALT_BUDGET_MS: ' + JSON.stringify(r.log));
  assert.ok(r.log.length <= 4, 'card 1 plus what 1200 ms allows at 400 ms a search: ' + r.log.length);
});

/* realKit: the REAL engine (routeXY, markBlocked, buildItinerary, the PLANOPTS rules) and the app's own routeOptions over a
   hand-built graph, as routing-b's engineKit does (positions in metres north / east of a base point). */
const BASE6 = [41.0, 29.0];
const at6 = (n, e) => ({ lat: BASE6[0] + n / 111195, lng: BASE6[1] + e / (111195 * Math.cos(BASE6[0] * Math.PI / 180)) });
function realKit(graph) {
  const R = 6371000, rad = d => d * Math.PI / 180;
  const metersBetween = (a, b) => {
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]), la1 = rad(a[0]), la2 = rad(b[0]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const GCELL = 0.0022, nodeGrid = new Map(), nodeMeta = {}, G = {};
  for (const id in graph.nodes) {
    const s = graph.nodes[id];
    nodeMeta[id] = { refId: s.ref, idx: 0, ...s, ...at6(s.n, s.e) };
    G[id] = graph.edges[id] || [];
    const m = nodeMeta[id], ck = Math.round(m.lat / GCELL) + '_' + Math.round(m.lng / GCELL);
    let a = nodeGrid.get(ck); if (!a) { a = []; nodeGrid.set(ck, a); } a.push(id);
  }
  const ctx = {
    Map, Set, Math, Infinity, Object, performance: { now: () => 0 }, nodeMeta, G, nodeGrid, GCELL, metersBetween,
    WALK: 80, FASTEST_KMH: 60, ACCESS: 1100, avoidModes: new Set(), tripAvoidLines: new Set(), ensureRefIds() {},
    stepFreePref: false, routePref: 'fast', searchStartMin: () => 600, planDay: () => 'wd', searchDay: () => 'wd', useRouteDay: d => d,
    planWhen: { mode: 'now', min: null }, clearWaitCache() {}, waitAt: () => 5,
    closed: { edges: new Set(), lines: new Set(), nodes: new Set() },
    accByStation: new Map(), fold: s => s, siblingBuses: () => [], legTerminus: () => null,
    lineByRef: graph.lines,
  };
  ctx.noticeRoutingNow = () => ctx.closed;
  ctx.BUS_SPEED = ctx.FASTEST_KMH / 1.05;
  vm.createContext(ctx);
  const a5 = APP.indexOf('/* ==PLANOPTS-START== */'), b5 = APP.indexOf('/* ==PLANOPTS-END== */');
  assert.ok(a5 >= 0 && b5 > a5, 'the PLANOPTS block is in the build');
  const heapA = APP.indexOf('function MinHeap('), heapB = APP.indexOf('function dijkstra(');
  vm.runInContext([region('ROUTERULES'), APP.slice(heapA, heapB), fnSrc('edgeMin'), fnSrc('nodeMode'), 'let _blkSig = null;',
    fnSrc('markBlocked'), fnSrc('nearbyNodes'), fnSrc('routeXY'), fnSrc('buildItinerary'), APP.slice(a5, b5), fnSrc('routeOptions'),
    'this.ro = routeOptions;'].join('\n'), ctx);
  return { ctx, cards: () => ctx.ro(at6(0, 0), at6(10000, 0), 4).map(x => x.it.steps.filter(s => s.type === 'ride').map(s => s.ref).join('>')) };
}
/* Metrokent → Yenikapı in miniature: M3 from the door to hub H (Marmaray) and on to hub K (M1A); both reach Yenikapı. A slow
   street bus runs door to door. Card 1 is M3 › Marmaray; M3 › M1A is the alternative a one-line search finds. */
function metrokentGraph() {
  const x = (to, m) => ({ to, w: 4 + m / 80, xm: m });
  return {
    lines: { M3: { kind: 'subway' }, Marmaray: { kind: 'marmaray' }, M1A: { kind: 'subway' } },
    nodes: {
      m3o: { ref: 'M3', kind: 'subway', n: 50, e: 0, idx: 0, name: 'Metrokent' }, m3h: { ref: 'M3', kind: 'subway', n: 3000, e: 0, idx: 3, name: 'Hub H' },
      m3k: { ref: 'M3', kind: 'subway', n: 5000, e: 0, idx: 5, name: 'Hub K' },
      mrh: { ref: 'Marmaray', kind: 'marmaray', n: 3000, e: 20, idx: 0, name: 'Hub H' }, mrd: { ref: 'Marmaray', kind: 'marmaray', n: 9950, e: 0, idx: 6, name: 'Yenikapı' },
      m1k: { ref: 'M1A', kind: 'subway', n: 5000, e: 20, idx: 0, name: 'Hub K' }, m1d: { ref: 'M1A', kind: 'subway', n: 9960, e: 30, idx: 7, name: 'Yenikapı M1A' },
      b1: { ref: '99', kind: 'bus', n: 30, e: 10, idx: 0, name: 'Bus A' }, b2: { ref: '99', kind: 'bus', n: 9970, e: 10, idx: 30, name: 'Bus B' },
    },
    edges: {
      m3o: [{ to: 'm3h', w: 5 }], m3h: [{ to: 'm3o', w: 5 }, { to: 'm3k', w: 4 }, x('mrh', 20)], m3k: [{ to: 'm3h', w: 4 }, x('m1k', 20)],
      mrh: [{ to: 'mrd', w: 8 }, x('m3h', 20)], mrd: [{ to: 'mrh', w: 8 }],
      m1k: [{ to: 'm1d', w: 9 }, x('m3k', 20)], m1d: [{ to: 'm1k', w: 9 }],
      b1: [{ to: 'b2', w: 40 }], b2: [{ to: 'b1', w: 40 }],
    },
  };
}

test('v5.2: a one-line search never brings back a line the rider avoided', () => {
  const plain = realKit(metrokentGraph()).cards();
  assert.strictEqual(plain[0], 'M3>Marmaray', 'card 1: ' + JSON.stringify(plain));
  assert.ok(plain.includes('M3>M1A'), 'with nothing avoided M3 › M1A is offered (so the checks below are not empty): ' + JSON.stringify(plain));
  // the rider avoids M1A for this trip
  const a = realKit(metrokentGraph()); a.ctx.tripAvoidLines.add('M1A');
  const av = a.cards();
  assert.ok(av.length >= 1 && !av.some(c => c.split('>').includes('M1A')), 'no card rides M1A: ' + JSON.stringify(av));
  // a notice closes M1A's track (V4.9): the closed stretch is never ridden either
  const c = realKit(metrokentGraph()); c.ctx.closed = { edges: new Set(['m1k>m1d']), lines: new Set(), nodes: new Set() };
  const cl = c.cards();
  assert.ok(cl.length >= 1 && !cl.some(x => x.split('>').includes('M1A')), 'no card rides the closed M1A track: ' + JSON.stringify(cl));
  // Settings → avoid buses: no card takes the bus
  const b = realKit(metrokentGraph()); b.ctx.avoidModes.add('bus');
  const bc = b.cards();
  assert.ok(bc.length >= 1 && !bc.includes('99'), 'no bus card when buses are avoided: ' + JSON.stringify(bc));
  assert.ok(plain.includes('99'), 'and with nothing avoided the bus is a card');
});

/* ===================== Task 7 (D3): street buses can walk to every Metrobüs station ===================== */

/* The app's isLive (04-preprocess.js), lifted out of the build: a planned line counts once its launch date has passed. */
const isLiveLine = (() => { const ctx = { Date }; vm.createContext(ctx); vm.runInContext(fnSrc('isLive') + '\nthis.f = isLive;', ctx); return ctx.f; })();
const mBetween = (p, q) => metres({ lat: p[0], lng: p[1] }, { lat: q[0], lng: q[1] });
/* stationKit: a city's routing graph as the app builds it once the bus data arrives. Every live, non-intercity line's stations
   are nodes first (ref#idx, as 07-routing.js keys them: rail, Metrobüs, trams, ferries, funiculars), then the app's own
   integrateBuses (the whole block from BUS_SPEED to the heap, lifted out of the build) adds the buses and the walking links.
   busGraph defaults to the city's real bus file; a city without one gets []. The rail-to-rail change edges are not built:
   nothing here reads them. */
function stationKit(city, busGraph) {
  const nodeMeta = {}, G = {};
  for (const l of H.cities()[city].lines) {
    if (!isLiveLine(l) || l.scope === 'intercity' || !l.stations) continue;
    l.stations.forEach((st, idx) => { const k = l.ref + '#' + idx; G[k] = []; nodeMeta[k] = { ref: l.ref, idx, name: st.name, lat: st.lat, lng: st.lng, kind: l.kind }; });
  }
  if (busGraph === undefined) busGraph = H.exists('transit_data/bus-data-' + city + '.json') ? H.json('bus-data-' + city + '.json').graph : [];
  const a = APP.indexOf('const BUS_SPEED'), b = APP.indexOf('// binary min-heap');
  assert.ok(a >= 0 && b > a, 'the bus-integration block was not found');
  const ctx = { Map, Set, Math, Object, metersBetween: mBetween, TRANSFER_MIN: 4, CITY_ID: city, G, nodeMeta, BUS_GRAPH: busGraph, registerBusPlaces() {} };
  vm.createContext(ctx);
  vm.runInContext(APP.slice(a, b) + '\nthis.f = { integrateBuses };', ctx);
  ctx.f.integrateBuses();
  const stations = Object.keys(nodeMeta).filter(k => nodeMeta[k].kind !== 'bus');
  return { G, nodeMeta, stations, busEdges: k => G[k].filter(e => nodeMeta[e.to].kind === 'bus') };
}
/* the station kinds that make their own list (fix round 1: surface stations only) */
const LIST_KINDS = ['metrobus', 'tram', 'ferry'];
const listsOwn = (kit, s) => LIST_KINDS.includes(kit.nodeMeta[s].kind);
let _ist = null;
const istanbulKit = () => (_ist ??= stationKit('istanbul'));
/* What a station's own list must hold (the spec, worked out here independently of the app's grid): its 5 nearest bus nodes of
   DISTINCT refs within 170 m, the nearest node of each ref. */
function ownList(kit, s) {
  const m = kit.nodeMeta[s], best = new Map();
  kit.bus ??= Object.keys(kit.nodeMeta).filter(k => kit.nodeMeta[k].kind === 'bus');
  for (const k of kit.bus) {
    const b = kit.nodeMeta[k]; if (b.ref === m.ref) continue;
    if (Math.abs(b.lat - m.lat) > 0.002 || Math.abs(b.lng - m.lng) > 0.003) continue;   // > 220 m / > 250 m apart: never inside 170 m
    const d = mBetween([m.lat, m.lng], [b.lat, b.lng]);
    if (d < 170 && (!best.has(b.ref) || d < best.get(b.ref)[0])) best.set(b.ref, [d, k]);
  }
  return [...best.values()].sort((x, y) => x[0] - y[0]).slice(0, 5);
}

test('v5.2: every Metrobüs station has a street-bus walk link', () => {
  const kit = istanbulKit();
  const mb = kit.stations.filter(s => kit.nodeMeta[s].ref === 'Metrobüs');
  assert.ok(mb.length >= 40, 'the Metrobüs stations are in the graph: ' + mb.length);
  const unlinked = mb.filter(s => !kit.busEdges(s).length).map(s => kit.nodeMeta[s].name);
  /* Before D3, 18 had none (Mecidiyeköy, Bahçelievler, Şirinevler, Söğütlüçeşme ...): a busy street pole fills its 5 slots with
     the other lines standing at it, and a station made no list of its own. A station may stay unlinked only if no routed street
     bus stops within 170 m of it (the İETT Metrobüs routes are walk-only poles, not stops). */
  const noStop = s => !ownList(kit, s).length;
  const bad = mb.filter(s => !kit.busEdges(s).length && !noStop(s)).map(s => kit.nodeMeta[s].name);
  assert.deepStrictEqual(bad, [], unlinked.length + ' of ' + mb.length + ' Metrobüs stations link to no street bus although one stops within 170 m');
  /* The exceptions, by name (bus data of 29 Nov 2026): the nearest routed street stop is 188 m off (76, "İ.Ü. CERRAHPAŞA AVC.
     KAMP.") and 205 m off (92B, "PTT AVRUPA MÜDÜRLÜĞÜ"), past the 170 m walk-link limit. */
  assert.deepStrictEqual(unlinked.filter(n => !['Avcılar Merkez-Üniversite Kampüsü', 'Topkapı - Şehit Mustafa Cambaz'].includes(n)), [],
    'only the two stations with no street stop within 170 m stay unlinked: ' + JSON.stringify(unlinked));
  // the same holds for every tram stop and ferry pier: one with a bus stop within 170 m links to one
  const any = kit.stations.filter(s => listsOwn(kit, s) && !kit.busEdges(s).length && !noStop(s)).map(s => kit.nodeMeta[s].ref + ' ' + kit.nodeMeta[s].name);
  assert.deepStrictEqual(any, [], 'tram and ferry stations too');
});

test('v5.2: station links are real metres', () => {
  const kit = istanbulKit();
  let lists = 0, pairs = 0;
  for (const s of kit.stations) {
    const m = kit.nodeMeta[s], want = listsOwn(kit, s) ? ownList(kit, s) : [];
    if (want.length) lists++;
    // its own list: each of the 5 nearest distinct refs, by the nearest stop of that ref, is one change edge both ways
    for (const [d, b] of want) {
      const e = kit.G[s].filter(x => x.to === b), r = kit.G[b].filter(x => x.to === s);
      assert.ok(e.length === 1 && r.length === 1, m.ref + ' ' + m.name + ' -> ' + kit.nodeMeta[b].ref + ': one edge each way, not ' + e.length + '/' + r.length);
      assert.ok(Math.abs(e[0].xm - d) < 1e-6 && Math.abs(r[0].xm - d) < 1e-6, 'xm is the real ' + d.toFixed(1) + ' m: ' + e[0].xm);
      assert.ok(Math.abs(e[0].w - (4 + d / 80)) < 1e-9, 'w = TRANSFER_MIN + metres/80, as every change edge');
      assert.ok(e[0].p === 0 && e[0].m === 0 && r[0].p === 0 && r[0].m === 0, 'with the per-pace cache fields (edgeMin)');
      pairs++;
    }
    // no station is joined to the same stop twice (its own list is de-duplicated against the stop's list and the poles' bridge)
    const tos = kit.busEdges(s).map(x => x.to);
    assert.strictEqual(new Set(tos).size, tos.length, m.ref + ' ' + m.name + ' has a duplicate edge');
  }
  assert.ok(lists > 120 && pairs > 400, 'a real check: ' + lists + ' stations with a list, ' + pairs + ' links');
  /* every change edge between a station and a bus is as long as its real walk: inside 170 m, or inside 2 x 170 m for a walk the
     poles' bridge (G6) made, which joins a street stop and a station that a pole linked from either side */
  const off = [];
  for (const s of kit.stations) for (const e of kit.busEdges(s)) {
    const a = kit.nodeMeta[s], b = kit.nodeMeta[e.to], d = mBetween([a.lat, a.lng], [b.lat, b.lng]);
    if (e.xm == null || Math.abs(e.xm - d) > 0.01 || !(e.xm < 340)) off.push(a.name + ' -> ' + b.ref + ' ' + e.xm);
  }
  assert.deepStrictEqual(off.slice(0, 5), [], 'station-bus edges carry their real metres');
});

test('v5.2: thin-data cities still build', () => {
  // Bursa and Antalya have no bus file (the app stays rail-only there); an empty bus graph must still build without an error
  for (const city of ['bursa', 'antalya']) {
    const kit = stationKit(city, []);
    assert.ok(kit.stations.length > 20, city + ' has its stations');
    assert.ok(kit.stations.every(s => kit.G[s].length === 0), city + ': no walking link is made out of nothing');
  }
  // Kocaeli: a thin bus file; every tram stop or pier with a bus stop within 170 m makes its own list
  const ko = stationKit('kocaeli');
  const want = ko.stations.filter(s => listsOwn(ko, s) && ownList(ko, s).length);
  assert.ok(want.length > 0, 'Kocaeli has tram stops or piers with a bus stop within 170 m');
  const miss = want.filter(s => !ownList(ko, s).every(([, b]) => ko.G[s].some(e => e.to === b))).map(s => ko.nodeMeta[s].name);
  assert.deepStrictEqual(miss, [], 'Kocaeli stations whose own list is not linked');
  const dangling = Object.keys(ko.G).filter(k => ko.G[k].some(e => !ko.nodeMeta[e.to]));
  assert.deepStrictEqual(dangling, [], 'every edge leads to a node');
});

test('v5.2: the A* lower bound still holds with the new links', () => {
  /* routing-b's 7e check ran integrateBuses on a graph WITHOUT stations. Here the stations are in it, so the new station-side
     links are checked too. The bound: FASTEST_KMH is never below BUS_SPEED x 1.05 (routing-b checks that), so no edge from or
     to a bus (ride or change) may be faster than BUS_SPEED x 1.05, less the heuristic's 2% flat-earth margin. A change is timed
     as the planner times it: changeMin from its metres (xm) at the fastest walking pace. */
  const pace = vm.runInNewContext('(' + /const WALK_PACE=(\{[^}]*\})/.exec(APP)[1] + ')'), fast = Math.max(...Object.values(pace));
  const bus = +/const BUS_SPEED = ([\d.]+);/.exec(APP)[1], lim = bus * 1.05 / 1.02;
  const bad = [];
  for (const city of ['istanbul', 'ankara', 'izmir', 'kocaeli']) {
    const kit = city === 'istanbul' ? istanbulKit() : stationKit(city), nm = kit.nodeMeta;
    let st = 0;
    for (const [u, adj] of Object.entries(kit.G)) for (const e of adj) {
      const a = nm[u], b = nm[e.to], d = mBetween([a.lat, a.lng], [b.lat, b.lng]);
      const mins = e.xm != null ? k.changeMin(a.name, a.kind, a.ref, b.name, b.kind, b.ref, e.xm, fast) : e.w;
      if (e.xm != null && (a.kind !== 'bus') !== (b.kind !== 'bus')) st++;
      if (e.xm != null && Math.abs(e.xm - d) > 0.01) bad.push(city + ' ' + a.name + ' -> ' + b.name + ': xm ' + e.xm + ' but ' + d.toFixed(1) + ' m');
      const kmh = d / 1000 / (mins / 60);
      if (kmh > lim) bad.push(city + ' ' + a.ref + ' ' + a.name + ' -> ' + b.ref + ' ' + b.name + ': ' + kmh.toFixed(1) + ' km/h');
    }
    assert.ok(st > 100, city + ' has its station-bus links in the check: ' + st);
  }
  assert.deepStrictEqual(bad.slice(0, 5), [], 'nothing is faster than the speed the A* heuristic divides by');
});

/* Task 7 fix round 1 (controller ruling): only SURFACE stations make their own list: the Metrobüs, trams and ferries. A subway
   (or Marmaray, funicular...) station keeps the pre-V5.2 links: every metro station on a long ride opened five bus lines to the
   search (G17 2.28x V5.0). One bus stop B whose own 5 slots are full (five lines 5 m away), and one station of each kind 90 m
   from it: only a station's own list can join it to B. */
function kindsKit() {
  const P = (n, e, name) => { const p = at6(n, e); return [p.lat, p.lng, name]; };
  const busGraph = [{ ref: 'B', dir: 0, head: 'B', stops: [P(0, 0, 'B stop'), P(3000, 0, 'B far')] }];
  for (const r of ['D1', 'D2', 'D3', 'D4', 'D5']) busGraph.push({ ref: r, dir: 0, head: r, stops: [P(0, 5, r + ' stop'), P(0, 3000, r + ' far')] });
  const KINDS = ['metrobus', 'tram', 'ferry', 'subway', 'marmaray', 'funicular', 'suburban', 'cable'];
  const nodeMeta = {}, G = {};
  // each 90 m from B on the west side, so B (not a D line, 5 m east of it) is the nearest bus stop to every station
  KINDS.forEach((kind, i) => { const a = -Math.PI / 2 + Math.PI * (i + 0.5) / KINDS.length, p = at6(90 * Math.sin(a), -90 * Math.cos(a));
    nodeMeta[kind] = { ref: 'S' + i, idx: 0, name: kind + ' station', lat: p.lat, lng: p.lng, kind }; G[kind] = []; });
  const a = APP.indexOf('const BUS_SPEED'), b = APP.indexOf('// binary min-heap');
  const ctx = { Map, Set, Math, Object, metersBetween: mBetween, TRANSFER_MIN: 4, CITY_ID: 'istanbul', G, nodeMeta, BUS_GRAPH: busGraph, registerBusPlaces() {} };
  vm.createContext(ctx);
  vm.runInContext(APP.slice(a, b) + '\nthis.f = { integrateBuses };', ctx);
  ctx.f.integrateBuses();
  const stop = Object.keys(nodeMeta).find(k => nodeMeta[k].ref === 'B' && nodeMeta[k].idx === 0);
  return { G, nodeMeta, stop, KINDS };
}
test('v5.2: only Metrobüs, tram and ferry stations make their own walking list', () => {
  const kit = kindsKit();
  assert.deepStrictEqual([...new Set(kit.G[kit.stop].filter(e => e.xm != null && kit.nodeMeta[e.to].kind === 'bus').map(e => kit.nodeMeta[e.to].ref))].sort(),
    ['D1', 'D2', 'D3', 'D4', 'D5'], "the stop's own list is full of the five lines beside it, so only a station's list can reach it");
  const linked = kit.KINDS.filter(kind => kit.G[kind].some(e => e.to === kit.stop));
  assert.deepStrictEqual(linked, ['metrobus', 'tram', 'ferry'], 'the surface stations link the stop 90 m off; underground and rail stations do not');
  for (const kind of linked) {
    const e = kit.G[kind].find(x => x.to === kit.stop), s = kit.nodeMeta[kind], b = kit.nodeMeta[kit.stop];
    assert.ok(Math.abs(e.xm - mBetween([s.lat, s.lng], [b.lat, b.lng])) < 1e-6 && Math.round(e.xm) === 90, kind + ': its real 90 m');
  }
});

/* A street hop that only a STATION's own list joins to the tram: bus H rides 1 stop (350 m) from the door to stop h1, 90 m from
   tram stop T1. Five other lines stand 5 m from h1, so h1's own 5 slots are full and only T1's list links it. The edges come from
   the app's integrateBuses; realKit then plans door (0, 0) -> (4050, 0) with the real engine and the PLANOPTS rules. */
function d3HopGraph() {
  const P = (n, e, name) => { const p = at6(n, e); return [p.lat, p.lng, name]; };
  const busGraph = [{ ref: 'H', dir: 0, head: 'H', stops: [P(30, 0, 'Hop start'), P(380, 0, 'Hop end')] }];
  for (const r of ['D1', 'D2', 'D3', 'D4', 'D5']) busGraph.push({ ref: r, dir: 0, head: r, stops: [P(375, 0, r + ' stop'), P(375, 3000, r + ' far')] });
  const t1 = at6(470, 0), t2 = at6(4000, 0);
  const nodeMeta = { t1: { ref: 'T', idx: 0, name: 'Tram A', lat: t1.lat, lng: t1.lng, kind: 'tram' }, t2: { ref: 'T', idx: 1, name: 'Tram B', lat: t2.lat, lng: t2.lng, kind: 'tram' } };
  const G = { t1: [{ to: 't2', w: 8 }], t2: [{ to: 't1', w: 8 }] };
  const a = APP.indexOf('const BUS_SPEED'), b = APP.indexOf('// binary min-heap');
  const ctx = { Map, Set, Math, Object, metersBetween: mBetween, TRANSFER_MIN: 4, CITY_ID: 'istanbul', G, nodeMeta, BUS_GRAPH: busGraph, registerBusPlaces() {} };
  vm.createContext(ctx);
  vm.runInContext(APP.slice(a, b) + '\nthis.f = { integrateBuses };', ctx);
  ctx.f.integrateBuses();
  // back to realKit's form: positions in metres north / east of BASE6 (the exact inverse of at6)
  const nodes = {}, kLng = 111195 * Math.cos(BASE6[0] * Math.PI / 180);
  for (const id in nodeMeta) { const m = nodeMeta[id]; nodes[id] = { ...m, n: (m.lat - BASE6[0]) * 111195, e: (m.lng - BASE6[1]) * kLng }; }
  return { nodes, edges: G, lines: { T: { kind: 'tram' } } };
}
test('v5.2: step-free keeps the short bus onto a station-side walk link', () => {
  const g = d3HopGraph(), h1 = Object.keys(g.nodes).find(id => g.nodes[id].ref === 'H' && g.nodes[id].idx === 1);
  assert.ok(g.edges.t1.some(e => e.to === h1), 'the tram stop links to the hop end (its own list)');
  const cards = sf => { const kit = realKit(g); kit.ctx.ACCESS = 200; kit.ctx.stepFreePref = sf;
    return kit.ctx.ro(at6(0, 0), at6(4050, 0), 4).map(x => x.it.steps.filter(s => s.type === 'ride').map(s => s.ref).join('>')); };
  assert.strictEqual(cards(false)[0], 'T', 'without step-free the 1-stop hop that walking beats is walked: ' + JSON.stringify(cards(false)));
  assert.strictEqual(cards(true)[0], 'H>T', 'with step-free on, the bus stays: ' + JSON.stringify(cards(true)));
});

/* ===================== Final review fix wave ===================== */

/* cardKit: the app's own buildItinerary (the card), itinPlan (its timeline) and buildGoPlan (Go) on one made-up path along a
   meridian. `nodes` maps a key to [ref, kind, name, metres north]; transferBuffer is stubbed to `buf`, the rider's pace is `pace`.
   Returns the card, the timeline's minutes for each change, and Go's steps. */
function cardKit(nodes, path, buf, pace) {
  const R = 6371000, rad = d => d * Math.PI / 180;
  const metersBetween = (a, b) => {
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]), la1 = rad(a[0]), la2 = rad(b[0]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const at = n => ({ lat: 41 + n / 111195, lng: 29 });
  const nodeMeta = {}, lineByRef = {}; let idx = 0;
  for (const key of Object.keys(nodes)) {
    const [ref, kind, name, m] = nodes[key];
    nodeMeta[key] = { ref, kind, name, idx: idx++, refId: 1, ...at(m) };
    lineByRef[ref] = { kind };
  }
  const ctx = { nodeMeta, lineByRef, metersBetween, WALK: pace || 80, t: s => s, Date, Math, transferBuffer: () => buf,
    legTerminus: () => null, siblingBuses: () => [], useRouteDay: d => d, planDay: () => 'wd', waitAt: () => 5, legArrival: () => null,
    expectedWaitFor: h => h / 2, journeyConfidence: () => ({}),
    departureInfo: () => ({ exact: false, next: null, waitMin: 5, headwayMin: 10 }),
    checkTransfer: arr => ({ readyMin: arr + 1, verdict: 'frequency' }) };
  vm.createContext(ctx);
  vm.runInContext([region('ROUTERULES'), fnSrc('itDoor'), fnSrc('buildItinerary'), fnSrcIf('changeWalkMin'), fnSrc('itinPlan'),
    fnSrc('buildGoPlan'), 'this.f = { buildItinerary, itinPlan, buildGoPlan, changeMin };'].join('\n'), ctx);
  const last = nodeMeta[path[path.length - 1]];
  const res = { path, origin: { name: 'O', ...at(0) }, dest: { name: 'D', lat: last.lat, lng: last.lng } };
  const card = ctx.f.buildItinerary(res, true); card.total = 60; card.doorTotal = 60;
  const plan = ctx.f.itinPlan(card, 600);
  const changes = plan.rows.filter(r => r.s.type === 'transfer').map(r => r.off - r.board);
  return { card, changes, go: ctx.f.buildGoPlan(res, card).steps, changeMin: ctx.f.changeMin };
}

test('v5.2: Go skips a one-stop station between two changes, as the card does', () => {
  /* ferry -> ONE tram node (the station-side link's Kabataş T1 stop) -> bus 22: the card shows one change, ferry to bus. The tram
     node is 100 m from the pier and 250 m from the bus stop; the pier is 350 m from the bus stop. */
  const x = cardKit({ f1: ['FERRY', 'ferry', 'Pier A', 0], f2: ['FERRY', 'ferry', 'Pier B', 2000], t1: ['T1', 'tram', 'Tram B', 2100],
                      b1: ['22', 'bus', 'Stop B', 2350], b2: ['22', 'bus', 'Stop C', 4000] }, ['f1', 'f2', 't1', 'b1', 'b2'], 1, 80);
  const cardRides = Array.from(x.card.steps.filter(s => s.type === 'ride'), s => s.ref);
  assert.deepStrictEqual(cardRides, ['FERRY', '22'], 'the card: ferry, then bus 22');
  assert.strictEqual(x.changes.length, 1, 'the card has one change');
  const goRides = Array.from(x.go.filter(s => s.type === 'ride'), s => s.ref);
  assert.deepStrictEqual(goRides, ['FERRY', '22'], 'Go rides what the card rides, no T1 Kabataş -> Kabataş: ' + x.go.map(s => s.type + ':' + (s.ref || s.to)));
  const fi = x.go.findIndex(s => s.type === 'ride' && s.ref === 'FERRY'), bi = x.go.findIndex(s => s.type === 'ride' && s.ref === '22');
  const mid = x.go.slice(fi + 1, bi);
  assert.strictEqual(mid.length, 1, 'one step between the ferry and the bus: ' + mid.map(s => s.type));
  const w = mid[0];
  assert.strictEqual(w.type, 'walk', 'the pier is 350 m from the bus stop: a walk');
  assert.strictEqual(w.to, 'Stop B', 'to the bus stop');
  assert.strictEqual(w.ref, '22', 'and it says take 22');
  assert.ok(Math.abs(w.metres - 350) < 2, 'measured from the pier, not the tram stop: ' + w.metres);
  assert.ok(Math.abs(w.mins - x.changes[0]) < 1e-9, 'the card timeline\'s change minutes: ' + w.mins + ' vs ' + x.changes[0]);
  // a one-stop run at the very start is still the card's 0-stop ride (unchanged): only a run between two others is skipped
});

test("v5.2: Go's change walk shows the timeline's minutes at a busy station", () => {
  /* pace 100, a 180 m change: the street walk is 180 x 1.35 / 100 = 2.43 min, but five lines meet there, so the interchange buffer
     (3.0) is what the timeline counts. Go must say the same. */
  const nodes = { a1: ['A', 'subway', 'Alpha', 0], a2: ['A', 'subway', 'Beta', 2000], b1: ['15', 'bus', 'Gamma', 2180], b2: ['15', 'bus', 'Delta', 4000] };
  const busy = cardKit(nodes, ['a1', 'a2', 'b1', 'b2'], 3.0, 100);
  const w = busy.go.find(s => s.type === 'walk');
  assert.ok(w, 'a 180 m change is a walk in Go');
  assert.ok(Math.abs(busy.changes[0] - 3.0) < 1e-9, 'the timeline counts the 3.0 buffer: ' + busy.changes[0]);
  assert.ok(Math.abs(w.mins - busy.changes[0]) < 1e-9, 'Go says the timeline\'s minutes (3.0), not ~2: ' + w.mins);
  // where the walk is longer than the buffer, both show the walk
  const quiet = cardKit(nodes, ['a1', 'a2', 'b1', 'b2'], 1, 100), w2 = quiet.go.find(s => s.type === 'walk');
  assert.ok(Math.abs(w2.mins - 180 * 1.35 / 100) < 0.01 && Math.abs(w2.mins - quiet.changes[0]) < 1e-9, 'the walk itself: ' + w2.mins);
});

/* searchedKit: dayKit plus the app's own routeOptions and itinPlan, the engine stubbed (one walk card per search). `asked` records the
   day each departure is asked for; search() runs routeOptions and returns its first card with one bus ride on it. */
function searchedKit(now, wd, when) {
  const k = dayKit(0, wd, when), asked = [];
  k.ctx.nowIstanbulMin = () => k.now;
  k.now = now;
  let cards = null;
  Object.assign(k.ctx, {
    performance: { now: () => 0 }, clearWaitCache() {}, fillSiblings() {}, optDoor: x => x.it.doorTotal,
    routeXY(o, d, pen, start, near, day) { return cards ? null : { doorTotal: 20, total: 20, day }; },
    walkOption: () => (cards = 1, { res: { walk: true }, it: { steps: [{ type: 'walk', mins: 5 }], total: 5, doorTotal: 5 } }),
    buildItinerary: () => ({ steps: [], total: 20, doorTotal: 20, walkOnly: true }), applyShortBusRule: (r, it) => it, mergeDuplicates: a => a,
    lineByRef: {}, WALK: 80, metersBetween: () => 100, transferBuffer: () => 1, changeMin: () => 2, expectedWaitFor: h => h / 2,
    waitAt: () => 5, legArrival: () => null, journeyConfidence: () => ({ level: 'low', exactLegs: 0, legs: 0, allExact: false }),
    departureInfo: (ref, o) => { asked.push(o.day); return { exact: false, next: null, waitMin: 5, headwayMin: 10 }; },
    checkTransfer: (arr, a, b, o) => { asked.push(o && o.day); return { readyMin: arr + 1, verdict: 'frequency' }; } });
  vm.runInContext([fnSrc('searchStartMin'), fnSrcIf('changeWalkMin'), fnSrc('routeOptions'), fnSrc('itinPlan'),
    'this.ro = routeOptions; this.plan = itinPlan;'].join('\n'), k.ctx);
  const ride = { type: 'ride', ref: 'X', stops: 4, refId: 1, bus: true, from: 'A', to: 'B', fromLat: 41, fromLng: 29, toLat: 41.01, toLng: 29 };
  k.search = () => { cards = null; const it = k.ctx.ro({ lat: 41, lng: 29 }, { lat: 41.1, lng: 29 }, 4)[0].it; it.steps = [ride]; it.total = 20; return it; };
  k.dayAsked = (it, start) => { asked.length = 0; k.ctx.plan(it, start); return asked.slice(); };
  k.ride = ride;
  return k;
}

test("v5.2: a Go reroute searches today's service, not the planned day", () => {
  /* Friday 09:00, "Depart 08:30" still chosen: the plan's day is Saturday (08:30 < now), but a reroute is a search from where the rider
     is NOW. */
  const k = searchedKit(HM('09:00'), 'Fri', { mode: 'depart', min: HM('08:30') }), calls = [];
  assert.strictEqual(k.planDay(), 'sat', 'the plan alone would say Saturday');
  Object.assign(k.ctx, {
    goState: { rerouting: false, reroutes: 0, dest: { name: 'D', lat: 41.1, lng: 29 } }, goCurrent: null, routeToken: 0, lineRenderer: null,
    showToast() {}, t: s => s, setTimeout: f => f(), routeLayer: { clearLayers() {} }, drawItin() {}, upgradeRoute() {}, renderGo() {},
    L: { polyline: () => ({ addTo: () => ({}) }) }, buildGoPlan: () => ({ steps: [] }), itDoor: it => it.doorTotal,
    routeXY(...a) { calls.push(a); return { path: [], total: 20, doorTotal: 20 }; },
    buildItinerary: () => ({ steps: [], total: 20, doorTotal: 20 }) });
  vm.runInContext(fnSrc('goReroute') + '\nthis.rr = goReroute;', k.ctx);
  k.ctx.rr([41, 29]);
  assert.strictEqual(calls.length, 1, 'one reroute search');
  assert.strictEqual(calls[0][5], 'wd', "routeXY is given today's day (Friday, a weekday): " + calls[0][5]);
  const it = k.ctx.goCurrent.it;
  assert.strictEqual(it.dayType, 'wd', 'the rerouted card keeps that day');
  // and its timeline asks Friday's departures too, while the choice stays as it was
  it.steps = [k.ride];
  assert.deepStrictEqual(k.dayAsked(it, HM('09:00')), ['wd'], "the rerouted card's timeline: Friday");
});

test('v5.2: a Now/Depart/Arrive switch after a search times the card on the new choice\'s day', () => {
  // Friday 23:00, searched with "Now": Friday's service
  const k = searchedKit(HM('23:00'), 'Fri', { mode: 'now', min: null }), it = k.search();
  assert.deepStrictEqual(k.dayAsked(it, HM('23:00')), ['wd'], 'searched Friday 23:00 with Now: Friday');
  // switch to "Depart 08:30" (setPlanWhen changes planWhen in place), no new search: 08:30 < 23:00 is Saturday morning
  k.ctx.planWhen.mode = 'depart'; k.ctx.planWhen.min = HM('08:30');
  assert.deepStrictEqual(k.dayAsked(it, HM('08:30')), ['sat'], 'switched to Depart 08:30: Saturday, not Friday\'s columns');
  // back to "Now": the choice the card was searched with, so its own day again
  k.ctx.planWhen.mode = 'now'; k.ctx.planWhen.min = null;
  assert.deepStrictEqual(k.dayAsked(it, HM('23:00')), ['wd'], 'back to Now: Friday');
  // a time edit in place (the time box) is a new choice too: searched "Depart 23:30" (Friday), then edited to 08:30
  k.ctx.planWhen.mode = 'depart'; k.ctx.planWhen.min = HM('23:30');
  const it2 = k.search();
  assert.deepStrictEqual(k.dayAsked(it2, HM('23:30')), ['wd'], 'Depart 23:30 on Friday night: Friday');
  k.ctx.planWhen.min = HM('08:30');
  assert.deepStrictEqual(k.dayAsked(it2, HM('08:30')), ['sat'], 'the time edited to 08:30: Saturday');
  // the same choice redrawn later keeps the searched day (Task 4): searched 08:25 "Depart 08:30", redrawn at 08:31
  const r = searchedKit(HM('08:25'), 'Fri', { mode: 'depart', min: HM('08:30') }), it3 = r.search();
  r.now = HM('08:31');
  assert.deepStrictEqual(r.dayAsked(it3, HM('08:30')), ['wd'], 'same choice, redrawn after the minute: still Friday');
});
