'use strict';
/* V6.1.1 (TurkMaps AI, still the private test; the owner's request of 21 Dec 2026): "add the airport rule now and let it
   remember previous messages ... understand the 'like this' kind of questions ... I want the Ai to be the ultimate Q&A area
   for anyone having any and all questions relating to all transportations" (how many km of railway, what the M2 cost, how
   long Marmaray is). Owner's rulings: call it V6.1.1; facts from OFFICIAL sources only, otherwise "no official figure".
   The phone keeps the conversation (never stored, never sent anywhere but the relay), tells the relay what is on screen,
   asks "which airport?" itself, and answers fact questions from transit-facts.json (fetch-transit-facts.cjs). */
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
function load(...names) {
  const ctx = { JSON, Promise, String, Array, Object, Number, Math, Set, isFinite };
  vm.createContext(ctx);
  for (const n of names) vm.runInContext(fnOf('19-assistant.js', n), ctx);
  return ctx;
}
const FACTS = JSON.parse(H.read('transit_data/transit-facts.json'));
const J = x => JSON.parse(JSON.stringify(x));   // objects made in the sandbox have its own prototypes

test('v611: the phone sends the conversation so far and what is on screen with every question', async () => {
  const ctx = load('aiRelayAsk');
  const posted = [];
  const post = async b => { posted.push(JSON.parse(JSON.stringify(b))); return { status: 'final', reply: 'ok' }; };
  const history = [{ q: 'how can I go to taksim', a: 'Where are you starting from?' }];
  const screen = { route: { from: 'Kadıköy', to: 'Taksim', lines: ['M4', 'M2'] } };
  await ctx.aiRelayAsk('Kadıköy', { city: 'istanbul', language: 'en', history, screen }, async () => ({}), post);
  assert.deepStrictEqual(posted[0].history, history);
  assert.deepStrictEqual(posted[0].screen, screen);
  await ctx.aiRelayAsk('hi', { city: 'istanbul', language: 'en' }, async () => ({}), post);
  assert.deepStrictEqual(posted[1].history, [], 'no history is an empty list');
  assert.strictEqual(posted[1].screen, null);
});

test('v611: the phone remembers the last four exchanges, trimmed, and nothing older', () => {
  const ctx = load('aiHistPush');
  let h = [];
  for (let i = 1; i <= 6; i++) h = ctx.aiHistPush(h, 'q' + i, 'a' + i);
  assert.deepStrictEqual(J(h.map(x => x.q)), ['q3', 'q4', 'q5', 'q6']);
  h = ctx.aiHistPush([], 'x'.repeat(900), 'y'.repeat(2000));
  assert.strictEqual(h[0].q.length, 500); assert.strictEqual(h[0].a.length, 800);
  assert.strictEqual(ctx.aiHistPush(h, '', 'a').length, 1, 'an empty question is not remembered');
});

test('v611: the answer loop sends the history and the screen, remembers each answer, and forgets on a new province', () => {
  const a = fnOf('19-assistant.js', 'answer');
  assert.match(a, /aiRelayAsk\(q, \{ city: CITY_ID, language: lang, history: aiHist, screen: aiScreenNow\(\) \}, runAiTool,/);
  assert.match(a, /aiHist = aiHistPush\(aiHist, q, said\)/);
  assert.match(SRC('19-assistant.js'), /let aiHist = \[\]/, 'kept in memory only: never written to storage');
  assert.doesNotMatch(SRC('19-assistant.js'), /localStorage\.setItem\([^)]*aiHist/);
});

test('v611: "like this": what is on screen is summarised (a planned route, an open line or station, a dropped pin), or nothing', () => {
  const ctx = load('aiScreenSummary');
  assert.strictEqual(ctx.aiScreenSummary({}), null);
  const s = J(ctx.aiScreenSummary({
    route: { from: 'Kadıköy', to: 'Taksim', depart: '19:58', arrive: '20:32', travel_minutes: 34, transfers: 1, lines: ['M4', 'M2'], legs: [{ line: 'M4' }] },
    line: { ref: 'M2', name: 'Yenikapı – Hacıosman' }, station: { name: 'Taksim', lines: ['M2', 'F1'] }, pin: { name: 'Galata Kulesi' },
  }));
  assert.deepStrictEqual(s.route, { from: 'Kadıköy', to: 'Taksim', depart: '19:58', arrive: '20:32', travel_minutes: 34, transfers: 1, lines: ['M4', 'M2'] });
  assert.deepStrictEqual(s.open_line, { ref: 'M2', name: 'Yenikapı – Hacıosman' });
  assert.deepStrictEqual(s.open_station, { name: 'Taksim', lines: ['M2', 'F1'] });
  assert.deepStrictEqual(s.pin, 'Galata Kulesi');
  assert.ok(JSON.stringify(s).length < 1500);
});

test('v611: "the airport" in a province with two asks which one; a named airport or a one-airport province does not', () => {
  const ctx = load('aiAirportAmbiguity');
  const two = [{ code: 'IST', name: 'İstanbul Havalimanı' }, { code: 'SAW', name: 'Sabiha Gökçen Havalimanı' }];
  for (const q of ['airport', 'the airport', 'Havalimanı', 'havalimani', "l'aéroport", 'المطار', 'airport please'])
    assert.deepStrictEqual(J(ctx.aiAirportAmbiguity(q, two) && ctx.aiAirportAmbiguity(q, two).options), ['İstanbul Havalimanı (IST)', 'Sabiha Gökçen Havalimanı (SAW)'], q);
  assert.strictEqual(ctx.aiAirportAmbiguity('Sabiha Gökçen airport', two), null);
  assert.strictEqual(ctx.aiAirportAmbiguity('IST airport', two), null);
  assert.strictEqual(ctx.aiAirportAmbiguity('airport', [two[0]]), null, 'one airport: nothing to ask');
  assert.strictEqual(ctx.aiAirportAmbiguity('Taksim', two), null);
  assert.strictEqual(ctx.aiAirportAmbiguity('airport', [two[0], Object.assign({ nearest: true }, two[1])]), null, 'airports in other provinces do not count');
  const run = SRC('19-assistant.js');
  assert.match(run, /if\(name === "search_place"\)\{\s*const amb = aiAirportAmbiguity\(a\.query, airportsList\(/);
});

test('v611: a line\'s facts come from the official fact sheet with their source, plus what the map itself shows, labelled', () => {
  const ctx = load('aiFactsFor');
  const map = { lines: [{ ref: 'M2', stations: 16, from: 'Yenikapı', to: 'Hacıosman' }, { ref: 'Marmaray', stations: 43, from: 'Halkalı', to: 'Gebze' }] };
  const m2 = J(ctx.aiFactsFor(FACTS, 'istanbul', 'm2', map));
  assert.strictEqual(m2.found, true);
  assert.strictEqual(m2.official.length_km, 23.49);
  assert.strictEqual(m2.official.stations, 16);
  assert.match(m2.official.source, /^https:\/\/www\.metro\.istanbul\//);
  assert.ok(m2.official.milestones.length > 5);
  assert.deepStrictEqual(m2.on_turkmaps_map, { ref: 'M2', stations: 16, from: 'Yenikapı', to: 'Hacıosman', note: m2.on_turkmaps_map.note });
  assert.match(m2.on_turkmaps_map.note, /TurkMaps' own map, not an official figure/);

  const mar = ctx.aiFactsFor(FACTS, 'istanbul', 'Marmaray', map);
  assert.strictEqual(mar.found, true);
  assert.ok(mar.ministry.some(x => /aygm\.uab\.gov\.tr/.test(x.source)), 'the ministry\'s pages');
  assert.strictEqual(mar.on_turkmaps_map.stations, 43);
  assert.match(mar.note, /length of the whole line/i, 'says what the official pages do not give');
});

test('v611: city totals, projects with contract values, and an honest "not published" for anything else', () => {
  const ctx = load('aiFactsFor');
  const net = ctx.aiFactsFor(FACTS, 'istanbul', 'network', { rail_lines: 40 });
  assert.strictEqual(net.official.istanbul_urban_rail_km, 415.6);
  assert.strictEqual(net.official.metro_istanbul_km, 258.75);
  assert.ok(net.lines.length >= 19 && net.lines.every(l => l.ref && l.length_km != null));
  const pr = ctx.aiFactsFor(FACTS, 'istanbul', 'projects', {});
  assert.ok(pr.projects.some(p => p.contract_value_try > 1e9));
  assert.match(pr.note, /contract value[^.]*not[^.]*total cost/i);
  const none = ctx.aiFactsFor(FACTS, 'istanbul', 'M99', {});
  assert.strictEqual(none.found, false);
  assert.ok(none.subjects.includes('M2') && none.subjects.includes('network'));
  assert.match(none.note, /no official/i);
  const other = ctx.aiFactsFor(FACTS, 'konya', 'T1', { lines: [{ ref: 'T1', stations: 30 }] });
  assert.strictEqual(other.official, null);
  assert.strictEqual(other.on_turkmaps_map.stations, 30);
  assert.match(other.note, /no official facts .*collected/i);
});

test('v611: the fact sheet is official sources only, each line with its source and the day it was read', () => {
  assert.ok(FACTS.fetched && /official sources only/i.test(FACTS.rule));
  const ist = FACTS.cities.istanbul;
  const urls = [ist.network.source, ...ist.lines.map(l => l.source), ...ist.ministry.map(m => m.source), ...ist.projects.map(p => p.source)];
  for (const u of urls) assert.match(u, /^https:\/\/(www\.metro\.istanbul|aygm\.uab\.gov\.tr)\//, u);
  assert.ok(ist.lines.length >= 19);
  assert.strictEqual(ist.lines.find(l => l.ref === 'M12').stations, 11);
  assert.doesNotMatch(JSON.stringify(FACTS), /https?:\/\/[^"]*(wikipedia|ntv\.com|hurriyet|milliyet|haber7|sozcu|cnnturk)/i, 'no news or Wikipedia pages');
});

test('v611: the facts tool is offered to the model, and the app loads the fact sheet only when it is asked', () => {
  const s = SRC('19-assistant.js');
  assert.match(s, /\{ name:"transit_facts"/);
  assert.match(s, /fetch\('transit_data\/transit-facts\.json\?v=' \+ BUILD\)/);
  assert.match(s, /if\(name === "transit_facts"\)/);
});
