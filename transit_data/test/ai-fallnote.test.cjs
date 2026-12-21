'use strict';
/* The AI's fall-back note (owner, 21 Dec 2026, private test): the owner asked "How many km of railway does İstanbul have?"
   and got the map's own parser ("I couldn't match that to a place...") with no sign that the AI had not answered (the AI was
   off on that device). Owner: "yes add that note". So, for the owner only (developer switch on), the chat now says when the
   map answers instead of the AI, and why, in plain words. Riders (developer switch off) see nothing new. */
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

test('fallnote: the phone learns why the AI did not answer (the relay\'s reason, or no connection)', async () => {
  const ctx = load('aiRelayAsk');
  let why = null;
  const r1 = await ctx.aiRelayAsk('q', { city: 'istanbul', language: 'en' }, async () => ({}),
    async () => ({ status: 'fallback_to_device', reason: 'numeric_guard:unverified_fare' }), w => { why = w; });
  assert.strictEqual(r1, null);
  assert.strictEqual(why, 'numeric_guard:unverified_fare');
  why = null;
  const r2 = await ctx.aiRelayAsk('q', { city: 'istanbul', language: 'en' }, async () => ({}),
    async () => { throw new Error('offline'); }, w => { why = w; });
  assert.strictEqual(r2, null);
  assert.strictEqual(why, 'network');
  why = 'untouched';
  const r3 = await ctx.aiRelayAsk('q', { city: 'istanbul', language: 'en' }, async () => ({}),
    async () => ({ status: 'final', reply: 'ok' }), w => { why = w; });
  assert.strictEqual(r3, 'ok');
  assert.strictEqual(why, 'untouched', 'an answer is no failure');
  await ctx.aiRelayAsk('q', { city: 'istanbul', language: 'en' }, async () => ({}),
    async () => ({ status: 'fallback_to_device', reason: 'ai_error' }));   // no callback given: still fine
});

test('fallnote: the reason is said in plain words (limit, fact check, connection, other)', () => {
  const ctx = load('aiFallWhy');
  assert.strictEqual(ctx.aiFallWhy('daily_neuron_cap_reached'), 'aiWhyLimit');
  assert.strictEqual(ctx.aiFallWhy('ip_rate_limit'), 'aiWhyLimit');
  assert.strictEqual(ctx.aiFallWhy('numeric_guard:number_word'), 'aiWhyCheck');
  assert.strictEqual(ctx.aiFallWhy('cut_off'), 'aiWhyCheck');
  assert.strictEqual(ctx.aiFallWhy('empty_reply'), 'aiWhyCheck');
  assert.strictEqual(ctx.aiFallWhy('network'), 'aiWhyNet');
  assert.strictEqual(ctx.aiFallWhy('ai_error'), 'aiWhyOther');
  assert.strictEqual(ctx.aiFallWhy(null), 'aiWhyOther');
});

test('fallnote: the chat says so before the map answers: AI gave up, or AI off on this device (owner only)', () => {
  const a = fnOf('19-assistant.js', 'answer');
  assert.match(a, /aiRelayAsk\(q, \{[^}]*\}, runAiTool,[\s\S]*?, w => \{ why = w; \}\)/, 'the reason is collected');
  assert.match(a, /note = t\(["']aiFellBack["']\)\.replace\(["']\{why\}["'], t\(aiFallWhy\(why\)\)\)/);
  assert.match(a, /else if\(!PLAY_APP && devOn\(\)\) note = t\(["']aiCloudOffNote["']\)/, 'off: only with the developer switch');
  const say = a.indexOf('if(note) aiSay('), key = a.indexOf('if(aiKey())'), local = a.indexOf('const f = foldQ(q);');
  assert.ok(say > key && say < local, 'said after a Claude key had its turn, before the map answers');
});

test('fallnote: the words exist in all four languages', () => {
  const words = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) {
    assert.match(words[l].aiFellBack || '', /\{why\}/, l);
    for (const k of ['aiCloudOffNote', 'aiWhyLimit', 'aiWhyCheck', 'aiWhyNet', 'aiWhyOther']) assert.ok(words[l][k], l + ' ' + k);
  }
});
