'use strict';
/* Live buses (V4.5): the real positions İzmir's open-data service publishes for a bus line, drawn while the line is open.
 * The answers used here are the shape of real ones, recorded from openapi.izmir.bel.tr on 11 Nov 2026 (line 302): a bus listed four
 * times with three frozen positions, a bus that moves between answers, a "0","0" record, and the service's "rate limit" refusal.
 * Each test runs the REAL built code. */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');

const APP = H.appScript().replace(/\r\n/g, '\n');
function fnSource(src, name) {
  const m = new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\(').exec(src);
  assert.ok(m, 'function ' + name + ' is not in the built page');
  let i = src.indexOf('{', m.index + m[0].length), depth = 0;
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) return src.slice(m.index, i + 1); }
  throw new Error('unbalanced braces in ' + name);
}
const PURE = APP.slice(APP.indexOf('/* ==LIVEBUS-PURE-START== */'), APP.indexOf('/* ==LIVEBUS-PURE-END== */'));
assert.ok(PURE.length > 500, 'the live-bus rules are not in the built page');
const P = (() => { const m = { exports: {} }; new Function('module', PURE + '\nmodule.exports = { LIVE_RELAY, LIVE_BUS_SOURCES, LIVE_BUS_EVERY, LIVE_BUS_SLOWEST, LIVE_BUS_STILL, LIVE_BUS_WARM, LIVE_BUS_WARM_MAX, liveBusURL, liveBusParse, liveBusStep, liveBusFromRelay, liveBusTake, liveBusStanding, liveBusWait };')(m); return m.exports; })();
const BOX = P.LIVE_BUS_SOURCES.izmir.box;
const rec = (id, lat, lng) => ({ OtobusId: id, Yon: 1, KoorX: String(lat).replace('.', ','), KoorY: String(lng).replace('.', ',') });
const answer = list => ({ HataMesaj: '', HatOtobusKonumlari: list, HataVarMi: false });
// the four records the service really sent for bus 1746 (three of them never changed in a minute and a half), and two other buses
const GHOSTS = [rec(1746, 38.43809, 27.168275), rec(1746, 38.43801333, 27.1674), rec(1746, 38.438025, 27.16734)];

test('live buses: only real positions inside the city are kept, and the latitude is the one the service calls KoorX', () => {
  const out = P.liveBusParse(answer([rec(1701, 38.42465667, 27.13232833), { OtobusId: 11288, Yon: 0, KoorY: '0', KoorX: '0' }, rec(7, 41.0, 29.0), { Yon: 1, KoorX: '38,4', KoorY: '27,1' }]), BOX);
  assert.deepStrictEqual(out, [{ id: '1701', lat: 38.42465667, lng: 27.13232833 }], 'a lost bus (0,0), a position outside İzmir or a record with no bus number got through, or the decimal commas were misread');
  assert.strictEqual(P.liveBusParse({ message: 'API rate limit exceeded' }, BOX), null, 'a refusal was read as "no buses"');
  assert.strictEqual(P.liveBusParse({ HataMesaj: 'x', HatOtobusKonumlari: [], HataVarMi: true }, BOX), null, 'an error was read as "no buses"');
  assert.deepStrictEqual(P.liveBusParse(answer([]), BOX), [], 'an empty line is an answer: no buses');
});

test('live buses: a bus listed at several places is drawn only where it is seen to move', () => {
  const t0 = 1000000;
  let r = P.liveBusStep(new Map(), P.liveBusParse(answer([...GHOSTS, rec(1746, 38.429055, 27.21262667), rec(1701, 38.42465667, 27.13232833)]), BOX), t0);
  assert.deepStrictEqual(r.buses.map(b => b.id), ['1701'], 'a bus listed at four places was drawn before anything showed which place is real');
  assert.strictEqual(r.unplaced, 1, 'the bus that cannot be placed yet is not counted');
  assert.strictEqual(r.buses[0].moved, null, 'a bus seen once cannot be known to have moved');
  // 20 s later: 1701 has driven on, and one of 1746's four records has changed by a metre (a standing bus still jitters)
  r = P.liveBusStep(r.state, P.liveBusParse(answer([...GHOSTS, rec(1746, 38.429055, 27.212625), rec(1701, 38.42309167, 27.13135333)]), BOX), t0 + 20000);
  const b46 = r.buses.find(b => b.id === '1746'), b01 = r.buses.find(b => b.id === '1701');
  assert.ok(b46 && b46.lat === 38.429055 && b46.lng === 27.212625, 'the bus was not drawn at the one record that changed');
  assert.strictEqual(b46.moved, t0 + 20000);
  assert.ok(b01.lat === 38.42309167 && b01.moved === t0 + 20000, 'a bus listed once did not follow its new position');
  assert.strictEqual(r.unplaced, 0);
  // nothing changes: both stay where they were, with the time of their last move kept
  r = P.liveBusStep(r.state, P.liveBusParse(answer([...GHOSTS, rec(1746, 38.429055, 27.212625), rec(1701, 38.42309167, 27.13135333)]), BOX), t0 + 40000);
  assert.deepStrictEqual(r.buses.map(b => [b.id, b.lat, b.moved]).sort(), [['1701', 38.42309167, t0 + 20000], ['1746', 38.429055, t0 + 20000]]);
  // the frozen records alone, with the real one gone: nothing to draw for that bus, never a ghost
  r = P.liveBusStep(r.state, P.liveBusParse(answer(GHOSTS), BOX), t0 + 60000);
  assert.deepStrictEqual(r.buses, [], 'a frozen record was drawn as the bus');
  // a bus that leaves the answer leaves the map
  r = P.liveBusStep(r.state, [], t0 + 80000);
  assert.strictEqual(r.state.size, 0);
});

test('live buses: a bus that has not changed place for two minutes is marked as standing', () => {
  const t0 = 5000000, one = () => P.liveBusParse(answer([rec(1615, 38.422285, 27.14557167)]), BOX);
  let r = P.liveBusStep(new Map(), one(), t0);
  assert.strictEqual(P.liveBusStanding(r.buses[0], t0), false, 'a bus just seen is not known to be standing');
  for (let k = 1; k <= 6; k++) r = P.liveBusStep(r.state, one(), t0 + k * 20000);
  assert.strictEqual(r.buses[0].moved, null, 'an unchanged position was counted as a move');
  assert.strictEqual(P.liveBusStanding(r.buses[0], t0 + 120000), true, 'two minutes at one place and still drawn as moving: a frozen record would look live');
  r = P.liveBusStep(r.state, P.liveBusParse(answer([rec(1615, 38.42236667, 27.14597667)]), BOX), t0 + 140000);
  assert.strictEqual(P.liveBusStanding(r.buses[0], t0 + 140000), false, 'a bus that moved is still marked as standing');
  assert.strictEqual(P.liveBusStanding(r.buses[0], t0 + 140000 + P.LIVE_BUS_STILL), true);
});

test('live buses: only a city that publishes positions is asked, and only for a line number', () => {
  assert.strictEqual(P.liveBusURL('izmir', '302'), 'https://openapi.izmir.bel.tr/api/iztek/hatotobuskonumlari/302');
  for (const city of ['ankara', 'bursa', 'antalya', 'kocaeli']) assert.strictEqual(P.liveBusURL(city, '302'), null, city + ' has no live source; nothing may be asked (or drawn) there');
  for (const ref of ['', '34AS', '../x', '5?x=1', '123456']) assert.strictEqual(P.liveBusURL('izmir', ref), null, 'something that is not a line number was put in the address: ' + ref);
  // İstanbul goes through the app's own relay, and its line codes have letters, Turkish letters and a dash
  assert.strictEqual(P.liveBusURL('istanbul', '34G'), P.LIVE_RELAY + '/iett/buses?line=34G');
  assert.strictEqual(P.liveBusURL('istanbul', 'E-10'), P.LIVE_RELAY + '/iett/buses?line=E-10');
  assert.strictEqual(P.liveBusURL('istanbul', '15ÇK'), P.LIVE_RELAY + '/iett/buses?line=15%C3%87K', 'a Turkish letter was put into the address raw');
  for (const ref of ['', '34 G', '../x', '34G&x=1', '34g', '123456789']) assert.strictEqual(P.liveBusURL('istanbul', ref), null, 'something that is not an İstanbul line code was put in the address: ' + ref);
  assert.ok(/^https:\/\/[a-z0-9.-]+$/.test(P.LIVE_RELAY), 'the relay address is not a plain https origin');
  assert.deepStrictEqual(Object.keys(P.LIVE_BUS_SOURCES), ['izmir', 'istanbul']);
});

/* ---- the asking itself, with the page, the clock and the service played by the test ---- */
function world(over) {
  const timers = [], asked = [], drawn = [];
  const strip = { className: '', title: '', text: { textContent: '' }, querySelector() { return this.text; } };
  const group = { clearLayers() { drawn.length = 0; }, addTo() { return this; } };
  const marker = o => ({ o, bindTooltip() { return this; }, addTo() { if (o.interactive !== false) drawn.push(o); return this; } });
  const ctx = Object.assign({
    currentTab: 'bus', CITY_ID: 'izmir', lang: 'en', Date, Math, Map, Set, String, parseFloat, isFinite, Array, Promise, AbortController,
    document: { hidden: false, getElementById: id => id === 'liveBusStrip' ? strip : null, addEventListener() {} },
    window: { addEventListener() {} }, navigator: { onLine: true },
    setTimeout: (fn, ms) => { if (ms === 12000) return 0; timers.push({ fn, ms }); return timers.length; }, clearTimeout() {},
    L: { layerGroup: () => group, circleMarker: (ll, o) => marker(Object.assign({ ll }, o)) },
    map: { getPane: () => true, createPane: () => ({ style: {} }), removeLayer() {} },
    MAP_T: () => ({ hole: '#FFFFFF' }), t: k => k, svgEsc: s => s,
    // the real tn picks a CLDR category and looks up key_<category>; the stub names the key it would read
    tn: (k, n) => k + '_' + new Intl.PluralRules('en').select(n),
    fetch: url => { let done; const p = new Promise(r => { done = r; }); asked.push({ url, answer: (json, status) => done({ ok: (status || 200) === 200, status: status || 200, json: async () => json }) }); return p; },
  }, over || {});
  vm.createContext(ctx);
  vm.runInContext(PURE + '\nvar liveBus = null, liveBusGroup = null;\n' + ['liveBusStop', 'liveBusStart', 'liveBusAgain', 'liveBusPoll', 'liveBusShow', 'liveBusAgeText', 'ageWords'].map(n => fnSource(APP, n)).join('\n'), ctx);
  const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); };
  return { ctx, timers, asked, drawn, strip, settle, live: () => vm.runInContext('liveBus', ctx) };
}

test('live buses: nothing is asked while the page is hidden or offline, or once the bus view has been left', async () => {
  let w = world(); w.ctx.document.hidden = true;
  w.ctx.liveBusStart('302'); await w.settle();
  assert.strictEqual(w.asked.length, 0, 'the service was asked while nobody could see the map');
  assert.strictEqual(w.timers[w.timers.length - 1].ms, P.LIVE_BUS_EVERY, 'the next look is not booked');
  w = world(); w.ctx.navigator.onLine = false;
  w.ctx.liveBusStart('302'); await w.settle();
  assert.strictEqual(w.asked.length, 0, 'a request was made with no connection');
  assert.strictEqual(w.strip.text.textContent, 'liveBusOffline', 'the strip does not say why there are no buses');
  w = world(); w.ctx.liveBusStart('302'); await w.settle();
  assert.strictEqual(w.asked.length, 1);
  w.asked[0].answer(answer([rec(1701, 38.42465667, 27.13232833)])); await w.settle();
  assert.strictEqual(w.drawn.length, 1, 'the bus the service sent is not on the map');
  assert.deepStrictEqual(Array.from(w.drawn[0].ll), [38.42465667, 27.13232833]);
  assert.strictEqual(w.strip.text.textContent, 'liveBus_one · liveBusSeen', 'İzmir (no times in its feed): seen moving, never an age');
  w.ctx.currentTab = 'active';                        // the view was left without the tab code stopping it
  w.timers[w.timers.length - 1].fn(); await w.settle();
  assert.strictEqual(w.asked.length, 1, 'the service is still asked after the bus view was left');
  assert.strictEqual(w.live(), null);
  assert.strictEqual(w.drawn.length, 0, 'buses were left on a map that is no longer the bus view');
});

test('live buses: the answer for a line that is no longer open is thrown away', async () => {
  const w = world();
  w.ctx.liveBusStart('302'); await w.settle();
  w.ctx.liveBusStart('5'); await w.settle();          // another line is opened before the first answer arrives
  assert.strictEqual(w.asked.length, 2);
  assert.ok(/\/5$/.test(w.asked[1].url));
  w.asked[0].answer(answer([rec(1701, 38.42465667, 27.13232833)])); await w.settle();
  assert.strictEqual(w.drawn.length, 0, 'the buses of the line that was closed were drawn on the line now open');
  assert.strictEqual(w.live().ref, '5');
  w.asked[1].answer(answer([rec(3118, 38.39530833, 27.057345)])); await w.settle();
  assert.deepStrictEqual(w.drawn.map(d => Array.from(d.ll)), [[38.39530833, 27.057345]]);
});

test('live buses: refusals slow the asking down, and a minute of silence clears the map', async () => {
  assert.deepStrictEqual([0, 1, 2, 3, 9].map(P.liveBusWait), [20000, 40000, 80000, 120000, 120000]);
  const w = world();
  w.ctx.liveBusStart('302'); await w.settle();
  w.asked[0].answer(answer([rec(1701, 38.42465667, 27.13232833)])); await w.settle();
  assert.strictEqual(w.timers[w.timers.length - 1].ms, 20000);
  w.timers[w.timers.length - 1].fn(); await w.settle();
  w.asked[1].answer({ message: 'API rate limit exceeded' }); await w.settle();
  assert.strictEqual(w.timers[w.timers.length - 1].ms, 40000, 'a refusal did not lengthen the wait');
  assert.strictEqual(w.drawn.length, 1, 'one missed answer wiped the map');
  assert.ok(/^liveBusBusy/.test(w.strip.text.textContent), 'the strip does not say the service refused');
  w.timers[w.timers.length - 1].fn(); await w.settle(); w.asked[2].answer({}, 500); await w.settle();
  w.timers[w.timers.length - 1].fn(); await w.settle(); w.asked[3].answer({ message: 'API rate limit exceeded' }); await w.settle();
  assert.strictEqual(w.drawn.length, 0, 'buses from an answer more than a minute old are still drawn as "now"');
  assert.strictEqual(w.timers[w.timers.length - 1].ms, 120000);
  w.timers[w.timers.length - 1].fn(); await w.settle();
  w.asked[4].answer(answer([rec(1701, 38.42001, 27.128)])); await w.settle();
  assert.strictEqual(w.timers[w.timers.length - 1].ms, 20000, 'the wait did not go back to normal after an answer');
  assert.deepStrictEqual(w.drawn.map(d => Array.from(d.ll)), [[38.42001, 27.128]]);
});

test('live buses: the page is allowed to reach the service, and the bus view starts and stops it', () => {
  assert.ok(/connect-src[^";]*https:\/\/openapi\.izmir\.bel\.tr/.test(H.html()), 'the security policy does not let the page talk to openapi.izmir.bel.tr: every request would be blocked silently');
  assert.ok(H.html().split('connect-src')[1].split(';')[0].includes(P.LIVE_RELAY), 'the security policy does not let the page talk to its own relay: live buses in İstanbul would be blocked silently');
  const sel = fnSource(APP, 'selectBus'), tab = fnSource(APP, 'setTab');
  assert.ok(sel.indexOf('liveBusStop()') > 0 && sel.indexOf('liveBusStop()') < sel.indexOf('liveBusStart(ref)'), 'opening a line does not stop the line before it and start this one');
  assert.ok(/detail\.innerHTML = busMainHTML\(ref, dirs\)/.test(sel) && /'<div class="bd-main">' \+ liveBusHTML\(ref\)/.test(APP), 'the line panel has no live strip');
  assert.ok(tab.includes('liveBusStop()'), 'leaving the bus view does not stop the asking');
  assert.ok(/cache:'no-store'/.test(fnSource(APP, 'liveBusPoll')), 'an old answer could be served from a cache as "now"');
});

/* ---- İstanbul, through the relay (V4.5.1): every position carries the time İETT heard from the bus ---- */
const IST = P.LIVE_BUS_SOURCES.istanbul;
const relayAnswer = (now, list, extra) => Object.assign({ line: '34G', at: now - 4000, now, buses: list }, extra || {});

test('live buses (İstanbul): a bus is drawn where İETT last heard from it, aged by the clock of the relay and not of the phone', () => {
  const relayNow = 1794442635000, phoneNow = relayNow + 3 * 3600000 + 1234;            // this phone's clock is three hours fast
  const r = P.liveBusTake(IST, new Map(), relayAnswer(relayNow, [
    { id: 'M4882', lat: 41.009539, lng: 28.65715, t: relayNow - 20000, to: 'SÖĞÜTLÜÇEŞME', stop: '900402' },
    { id: 'M4893', lat: 41.013472, lng: 29.058778, t: relayNow - 200000, to: 'B.SONDURAK', stop: '900041' },      // not heard from for over three minutes
    { id: 'FAR', lat: 38.4, lng: 27.1, t: relayNow - 1000, to: '' }, { lat: 41, lng: 29, t: relayNow }, null]), phoneNow);
  assert.deepStrictEqual(r.buses.map(b => b.id), ['M4882', 'M4893'], 'a position outside İstanbul, or a record with no vehicle number, was drawn');
  assert.strictEqual(r.buses[0].to, 'SÖĞÜTLÜÇEŞME', 'where the bus is heading was dropped');
  assert.strictEqual(P.liveBusStanding(r.buses[0], phoneNow), false, 'a bus heard from 20 seconds ago is drawn as stale: the clock of the phone was used instead of the relay');
  assert.strictEqual(P.liveBusStanding(r.buses[1], phoneNow), true, 'a bus not heard from for three minutes is drawn as live as the rest');
  assert.strictEqual(r.unplaced, 0); assert.strictEqual(r.warming, false);
  assert.strictEqual(P.liveBusTake(IST, new Map(), { error: 'no-feed' }, phoneNow), null, 'a refusal was read as "no buses on the line"');
  assert.strictEqual(P.liveBusTake(IST, new Map(), relayAnswer(relayNow, [], { warming: true }), phoneNow).warming, true);
  // İzmir still goes the other way: worked out from movement
  assert.deepStrictEqual(P.liveBusTake(P.LIVE_BUS_SOURCES.izmir, new Map(), answer([rec(1701, 38.42465667, 27.13232833)]), 5).buses.map(b => b.id), ['1701']);
});

test('live buses (İstanbul): "no feed" is said plainly and clears the map; "warming" looks again in seconds, but not for ever', async () => {
  const w = world({ CITY_ID: 'istanbul' });
  w.ctx.liveBusStart('34G'); await w.settle();
  assert.strictEqual(w.asked.length, 1); assert.strictEqual(w.asked[0].url, P.LIVE_RELAY + '/iett/buses?line=34G');
  w.asked[0].answer(relayAnswer(Date.now(), [], { warming: true })); await w.settle();
  assert.strictEqual(w.timers[w.timers.length - 1].ms, P.LIVE_BUS_WARM, 'the relay said the answer is seconds away and the app waits the full 20 seconds');
  assert.strictEqual(w.strip.text.textContent, 'liveBusLoading', 'while the first answer is on its way the strip should still say it is asking');
  w.timers[w.timers.length - 1].fn(); await w.settle();
  w.asked[1].answer(relayAnswer(Date.now(), [{ id: 'M4882', lat: 41.009539, lng: 28.65715, t: Date.now() - 9000, to: 'SÖĞÜTLÜÇEŞME' }])); await w.settle();
  assert.deepStrictEqual(w.drawn.map(d => Array.from(d.ll)), [[41.009539, 28.65715]]);
  assert.strictEqual(w.strip.text.textContent, 'liveBus_one · liveBusAgo', 'İstanbul (relay): how fresh, on screen'); assert.strictEqual(w.timers[w.timers.length - 1].ms, P.LIVE_BUS_EVERY);
  w.timers[w.timers.length - 1].fn(); await w.settle();
  w.asked[2].answer({ error: 'no-feed' }, 503); await w.settle();
  assert.strictEqual(w.strip.text.textContent, 'liveBusOff', 'with nobody feeding the relay the strip does not say that live buses are not running');
  assert.strictEqual(w.drawn.length, 0, 'the feed stopped and the last buses are still drawn as "now"');
  // a relay that keeps saying "warming" is not asked every 6 seconds for ever
  const v = world({ CITY_ID: 'istanbul' });
  v.ctx.liveBusStart('40'); await v.settle();
  for (let i = 0; i < P.LIVE_BUS_WARM_MAX + 2; i++) { v.asked[i].answer(relayAnswer(Date.now(), [], { warming: true })); await v.settle(); v.timers[v.timers.length - 1].fn(); await v.settle(); }
  assert.ok(v.timers.slice(-2).every(t => t.ms >= P.LIVE_BUS_EVERY), 'after ' + P.LIVE_BUS_WARM_MAX + ' "warming" answers the app is still asking every few seconds');
});
