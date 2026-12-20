'use strict';
/* V6.1 (TurkMaps AI, private test; the owner's decisions of 19 Dec 2026). The assistant ("Ask the map") already answers with
   the app's own transport tools, until now only through a rider's own Claude key. A switch in the developer options lets it use
   the relay's keyless Workers AI instead (relay/src/ai.mjs): the model picks tools, the PHONE runs them, the model words the
   answer, the relay checks every number. Off by default, owner-only (developer switch), never in the Play build; anything that
   goes wrong falls back to the phone's own answers. */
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
const words = H.i18nValues();

test('v61: the switch sits in Settings beside the key box, shown only with the developer switch on and never in the Play build', () => {
  const tpl = H.read('transit_data/app.template.html');
  assert.match(tpl, /id="aiCloudRow"/);
  assert.match(tpl, /id="aiCloudBtn"/);
  assert.match(tpl, /html:not\(\.dev-on\) #aiCloudRow/);
  assert.match(tpl, /\.play-app #aiCloudRow\{display:none !important;\}|\.play-app #aiKeyRow, \.play-app #aiCloudRow\{display:none !important;\}/);
});

test('v61: Cloud AI is on only when the owner switched it on, with the developer switch on, outside the Play build', () => {
  const mk = (dev, cloud, play) => {
    const ctx = { PLAY_APP: play, devOn: () => dev, lsStr: k => (k === 'irn_ai_cloud' ? cloud : null) };
    vm.createContext(ctx); vm.runInContext(fnOf('19-assistant.js', 'aiCloudOn'), ctx);
    return ctx.aiCloudOn();
  };
  assert.strictEqual(mk(true, '1', false), true);
  assert.strictEqual(mk(true, null, false), false, 'off by default');
  assert.strictEqual(mk(false, '1', false), false, 'the developer switch off turns it off');
  assert.strictEqual(mk(true, '1', true), false, 'never in the Play build');
});

/* the loop, with a fake relay and fake tools */
async function loop(answers, opts = {}) {
  const ctx = { JSON, Promise, String, Array, Object };
  vm.createContext(ctx); vm.runInContext(fnOf('19-assistant.js', 'aiRelayAsk'), ctx);
  const posted = [], ran = [];
  const post = async body => { posted.push(JSON.parse(JSON.stringify(body))); const a = answers.shift(); if (a instanceof Error) throw a; return a; };
  const run = async (name, args) => { ran.push([name, args]); if (opts.toolThrows) throw new Error('boom'); return { name, ok: true, travel_minutes: 34 }; };
  const said = await ctx.aiRelayAsk('Kadıköy Taksim', { city: 'istanbul', language: 'tr' }, run, post);
  return { said, posted, ran };
}
test('v61: the phone runs the tools the relay asks for and sends their results back, round after round, until an answer', async () => {
  const r = await loop([
    { status: 'needs_tools', calls: [{ id: 'a', name: 'search_place', arguments: { query: 'Kadıköy' } }, { id: 'b', name: 'search_place', arguments: { query: 'Taksim' } }] },
    { status: 'needs_tools', calls: [{ id: 'c', name: 'plan_route', arguments: { from: 'Kadıköy', to: 'Taksim' } }] },
    { status: 'final', reply: 'Vapur ve F2 ile 34 dakika.' },
  ]);
  assert.strictEqual(r.said, 'Vapur ve F2 ile 34 dakika.');
  assert.deepStrictEqual(r.ran.map(x => x[0]), ['search_place', 'search_place', 'plan_route']);
  assert.deepStrictEqual(r.ran[0][1], { query: 'Kadıköy' });
  assert.strictEqual(r.posted.length, 3);
  assert.strictEqual(r.posted[0].message, 'Kadıköy Taksim');
  assert.strictEqual(r.posted[0].city, 'istanbul'); assert.strictEqual(r.posted[0].language, 'tr');
  assert.deepStrictEqual(r.posted[0].rounds, []);
  assert.strictEqual(r.posted[2].rounds.length, 2);
  assert.deepStrictEqual(r.posted[1].rounds[0].results.map(x => x.id), ['a', 'b']);
  assert.match(r.posted[1].rounds[0].results[0].content, /travel_minutes/);
});
test('v61: anything other than an answer (the relay\'s own fallback, an error, too many rounds) leaves it to the phone', async () => {
  assert.strictEqual((await loop([{ status: 'fallback_to_device', reason: 'numeric_guard:unverified_minutes' }])).said, null);
  assert.strictEqual((await loop([new Error('offline')])).said, null);
  assert.strictEqual((await loop([{ status: 'final', reply: '' }])).said, null);
  const many = Array.from({ length: 9 }, (_, i) => ({ status: 'needs_tools', calls: [{ id: 'x' + i, name: 'city_info', arguments: {} }] }));
  const r = await loop(many);
  assert.strictEqual(r.said, null);
  assert.ok(r.posted.length <= 5, 'asked ' + r.posted.length + ' times');
});
test('v61: a tool that fails is reported to the model as an error, not a crash', async () => {
  const r = await loop([
    { status: 'needs_tools', calls: [{ id: 'a', name: 'plan_route', arguments: {} }] },
    { status: 'final', reply: 'Bulamadım.' },
  ], { toolThrows: true });
  assert.strictEqual(r.said, 'Bulamadım.');
  assert.match(r.posted[1].rounds[0].results[0].content, /"error"/);
});

test('v61: the assistant asks the relay first when Cloud AI is on, then a Claude key, then answers by itself', () => {
  const a = fnOf('19-assistant.js', 'answer');
  const cloud = a.indexOf('aiCloudOn()'), key = a.indexOf('aiKey()'), local = a.indexOf('const f = foldQ(q);');
  assert.ok(cloud > 0 && cloud < key && key < local, 'order: Cloud AI, then the key, then the local parser');
  assert.match(a, /aiRelayAsk\(q, \{ city: CITY_ID, language: lang[,}]/);   // V6.1.1 adds history and screen
  assert.match(SRC('19-assistant.js'), /LIVE_RELAY \+ ["']\/ai\/chat["']/);
  assert.match(a, /t\(["']aiTestTag["']\)/, 'a cloud answer is labelled as the test');
});

test('v61: the model\'s **bold** shows as bold, and nothing else it writes becomes markup', () => {
  const ctx = { svgEsc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') };
  vm.createContext(ctx); vm.runInContext(fnOf('19-assistant.js', 'aiReplyHTML'), ctx);
  assert.strictEqual(ctx.aiReplyHTML('**Toplam:** 29 dakika\nKalkış'), '<b>Toplam:</b> 29 dakika<br>Kalkış');
  assert.strictEqual(ctx.aiReplyHTML('<img src=x onerror=1> **a**'), '&lt;img src=x onerror=1&gt; <b>a</b>');
  assert.match(fnOf('19-assistant.js', 'answer'), /aiReplyHTML\(said\)/);
});

test('v61: its words exist in all four languages, and the storage page lists the setting', () => {
  for (const lang of ['en', 'tr', 'ar', 'fr'])
    for (const k of ['aiCloudLabel', 'aiCloudNoteOn', 'aiCloudNoteOff', 'aiCloudTurnOn', 'aiCloudTurnOff', 'aiTestTag']) assert.ok(words[lang][k], lang + ': ' + k);
  assert.match(H.read('transit_data/legal-content.cjs'), /key: 'irn_ai_cloud'/);
});
