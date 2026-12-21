'use strict';
/* V6.1 (TurkMaps AI, private test): the relay's /ai endpoint, from Rev 5 of the owner's design (Map Building\Map Ai\rev5).
   The phone answers what it can by itself; only a rider who switched Cloud AI on reaches this, and only to ask Workers AI
   which app tools to run (phase 1) and to word an answer from what those tools returned (phase 2). Every number in an
   answer must come from a tool result, or the phone answers instead. No secret key, nothing about a rider is stored. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const H = require('../testkit/helpers.cjs');

const RELAY = path.join(H.ROOT, 'relay', 'src');
/* ai.mjs is read through H.read, so the break-check (testkit/verify-suite.cjs) can hand the tests a broken copy; the copy is
   imported from a temporary file, with its one relative import made absolute */
let _ai = null;
const loadAi = () => (_ai ??= (() => {
  const os = require('node:os');
  const src = H.read('relay/src/ai.mjs').replace('"./ai-tools.mjs"', JSON.stringify(pathToFileURL(path.join(RELAY, 'ai-tools.mjs')).href));
  const tmp = path.join(os.tmpdir(), 'turkmaps-ai-' + process.pid + '.mjs');
  fs.writeFileSync(tmp, src);
  return import(pathToFileURL(tmp).href);
})());
const loadWorker = () => import(pathToFileURL(path.join(RELAY, 'worker.mjs')).href);

/* the D1 table the cap lives in: one row per UTC day */
function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      let args = [];
      const st = {
        bind(...a) { args = a; return st; },
        async run() {
          if (/^INSERT OR IGNORE INTO ai_daily_neurons/.test(sql)) { if (!rows.has(args[0])) rows.set(args[0], { neurons_used: 0, requests_count: 0 }); return { meta: { changes: 1 } }; }
          if (/^UPDATE ai_daily_neurons SET neurons_used = neurons_used \+ \?, requests_count/.test(sql)) {
            const [est, , day, est2, cap] = args, r = rows.get(day);
            if (r && r.neurons_used + est2 <= cap) { r.neurons_used += est; r.requests_count++; return { meta: { changes: 1 } }; }
            return { meta: { changes: 0 } };
          }
          if (/^UPDATE ai_daily_neurons SET neurons_used = MAX/.test(sql)) { const r = rows.get(args[2]); if (r) r.neurons_used = Math.max(0, r.neurons_used + args[0]); return { meta: { changes: 1 } }; }
          throw new Error('unexpected SQL: ' + sql);
        },
        async first() { const r = rows.get(args[0]); return r ? { neurons_used: r.neurons_used } : null; },
      };
      return st;
    },
  };
}
const limiter = ok => ({ async limit() { return { success: ok }; } });
function fakeAi(answer) {
  const calls = [];
  return { calls, async run(model, payload) { calls.push({ model, payload }); if (answer instanceof Error) throw answer; return typeof answer === 'function' ? answer(model, payload) : answer; } };
}
const ORIGIN = 'https://hero4mohamed.github.io';
function ask(handler, body, env, o = {}) {
  return handler(new Request('https://relay.example' + (o.path || '/ai/chat'), {
    method: o.method || 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json', Origin: o.origin || ORIGIN, 'CF-Connecting-IP': '203.0.113.7' }, o.headers || {}),
    body: o.method === 'GET' || o.method === 'OPTIONS' ? undefined : JSON.stringify(body),
  }), env);
}
const Q = { message: 'Kadıköy\'den Taksim\'e nasıl giderim?', city: 'istanbul', language: 'tr' };

const ROUND = (content, name = 'plan_route') => [{ calls: [{ id: 'c1', name, arguments: { from: 'Kadıköy', to: 'Taksim' } }], results: [{ id: 'c1', name, content: JSON.stringify(content) }] }];
const PLAN = { travel_minutes: 34, transfers: 1, depart: '19:58', legs: [{ line: 'M4', wait_minutes: 3, walk_metres: 240 }] };
test('ai relay: a number in the answer must come from a tool result, as digits (Arabic-Indic too); line names are not numbers', async () => {
  const A = await loadAi();
  const R = [{ id: 'a', content: JSON.stringify(PLAN) }, { id: 'b', content: JSON.stringify({ base: 27 }) }];
  const ok = x => A.verifyReplyNumbers(x, R).ok;
  assert.strictEqual(ok('M4 ile 34 dakika, bir aktarma; 19:58 kalkışı. Ücret 27 TL.'), true);
  assert.strictEqual(ok('Take the M4 on platform 1 at 19:58, 34 minutes.'), true, '"on" and "bir" are ordinary words');
  assert.strictEqual(ok('Bus 500T, 240 m walk.'), true);
  assert.strictEqual(ok('٣٤ دقيقة'), true, 'Arabic-Indic digits are the same numbers');
  assert.strictEqual(ok('About 35 minutes.'), false, 'an invented time passed');
  assert.strictEqual(ok('It costs 30TL.'), false, 'an invented fare hidden in a line-name shape passed');
  assert.strictEqual(ok('İki aktarma.'), false, 'a number in words (Turkish capital İ) passed');
  assert.strictEqual(ok('The 20:15 leaves.'), false, 'an invented clock time passed');
  assert.strictEqual(A.verifyReplyNumbers('It takes 12 minutes.', []).ok, false, 'no tool called: no numbers at all');
});

test('ai relay: with no rate limiter or no daily counter it refuses (fails closed) and the phone answers', async () => {
  const A = await loadAi();
  const ai = fakeAi({ response: 'x' });
  let r = await ask(A.handleAiRequest, Q, { AI: ai, turkmaps_relay: fakeDb() });
  assert.strictEqual((await r.json()).reason, 'limiter_unavailable');
  r = await ask(A.handleAiRequest, Q, { AI: ai, AI_RATE_LIMITER: limiter(true) });
  assert.strictEqual((await r.json()).reason, 'cap_unavailable');
  assert.strictEqual(ai.calls.length, 0, 'Workers AI was asked anyway');
});

test('ai relay: the per-address burst limit and the daily cap send the rider back to the phone\'s own answers', async () => {
  const A = await loadAi();
  const ai = fakeAi({ response: 'x' });
  let r = await ask(A.handleAiRequest, Q, { AI: ai, AI_RATE_LIMITER: limiter(false), turkmaps_relay: fakeDb() });
  assert.strictEqual(r.status, 429);
  assert.strictEqual((await r.json()).status, 'fallback_to_device');
  r = await ask(A.handleAiRequest, Q, { AI: ai, AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb(), AI_DAILY_NEURON_CAP: '0.5' });
  assert.strictEqual((await r.json()).reason, 'daily_neuron_cap_reached');
  assert.strictEqual(ai.calls.length, 0);
});

test('ai relay: the model\'s tool calls go back to the phone, only for the app\'s own tools, and the day\'s use is counted', async () => {
  const A = await loadAi();
  const ai = fakeAi({ tool_calls: [
    { name: 'search_place', arguments: JSON.stringify({ query: 'Kadıköy' }) },
    { name: 'delete_everything', arguments: {} },
    { name: 'plan_route', arguments: { from: 'a', to: 'b', depart_at: '08:00', arrive_by: '09:00' } },
  ], usage: { prompt_tokens: 2400, completion_tokens: 40 } });
  const db = fakeDb();
  const b = await (await ask(A.handleAiRequest, Q, { AI: ai, AI_RATE_LIMITER: limiter(true), turkmaps_relay: db })).json();
  assert.strictEqual(b.status, 'needs_tools');
  assert.deepStrictEqual(b.calls.map(c => c.name), ['search_place']);
  assert.deepStrictEqual(b.calls[0].arguments, { query: 'Kadıköy' });
  assert.strictEqual(ai.calls[0].payload.tools.length, 15, 'the app\'s 15 tools are offered (V6.1.1: transit_facts)');
  const day = [...db.rows.values()][0];
  assert.ok(day.neurons_used > 0 && day.requests_count === 1);
});

test('ai relay: a round of results goes back to the model as its own conversation; the answer is checked against them', async () => {
  const A = await loadAi();
  const env = reply => ({ AI: fakeAi({ response: reply }), AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() });
  const e1 = env('M4 ile 34 dakika, 1 aktarma.');
  let b = await (await ask(A.handleAiRequest, Object.assign({ rounds: ROUND(PLAN) }, Q), e1)).json();
  assert.strictEqual(b.status, 'final');
  assert.strictEqual(b.reply, 'M4 ile 34 dakika, 1 aktarma.');
  const m = e1.AI.calls[0].payload.messages;
  assert.strictEqual(m[2].role, 'assistant'); assert.strictEqual(m[2].tool_calls[0].function.name, 'plan_route');
  assert.strictEqual(m[3].role, 'tool'); assert.strictEqual(m[3].tool_call_id, 'c1');
  b = await (await ask(A.handleAiRequest, Object.assign({ rounds: ROUND(PLAN) }, Q), env('M4 ile 25 dakika.'))).json();
  assert.strictEqual(b.status, 'fallback_to_device');
  assert.match(b.reason, /^numeric_guard:/);
});

test('ai relay: the day is charged what Workers AI says it cost (usage.neurons), not the estimate', async () => {
  const A = await loadAi();
  const db = fakeDb();
  await ask(A.handleAiRequest, Q, { AI: fakeAi({ choices: [{ message: { content: 'Hangi durak?' } }], usage: { prompt_tokens: 1601, completion_tokens: 98, neurons: 20 } }), AI_RATE_LIMITER: limiter(true), turkmaps_relay: db });
  assert.ok(Math.abs([...db.rows.values()][0].neurons_used - 20) < 0.01, 'charged ' + [...db.rows.values()][0].neurons_used);
});

test('ai relay: an answer cut off by the length limit is not shown (half a route misleads); the limit leaves room for GLM\'s reasoning', async () => {
  const A = await loadAi();
  const ai = fakeAi({ choices: [{ message: { content: 'M4 ile 34 dakika, sonra' }, finish_reason: 'length' }] });
  const b = await (await ask(A.handleAiRequest, Object.assign({ rounds: ROUND(PLAN) }, Q), { AI: ai, AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() })).json();
  assert.strictEqual(b.status, 'fallback_to_device');
  assert.strictEqual(b.reason, 'cut_off');
  assert.ok(ai.calls[0].payload.max_tokens >= 800, 'max_tokens ' + ai.calls[0].payload.max_tokens);
});

test('ai relay: the model is told to ask for a missing start, never to guess a price or timetable, and to decline taxis without tools', async () => {
  const A = await loadAi();
  /* benchmark part 1 (19 Dec 2026): GLM searched instead of asking in 19 of 19 "where from?" cases, and looked things up for taxi questions */
  assert.match(A.SYSTEM_PROMPT, /no starting point[^.]*ask/i);
  assert.match(A.SYSTEM_PROMPT, /never guess a (price|fare)/i);
  assert.match(A.SYSTEM_PROMPT, /taxi[^.]*without (calling )?(any )?tools/i);
});

test('ai relay: after four rounds of tools the model must answer (no tools offered)', async () => {
  const A = await loadAi();
  const ai = fakeAi({ response: 'Bulamadım.' });
  const rounds = [1, 2, 3, 4].map(() => ROUND(PLAN)[0]);
  await ask(A.handleAiRequest, Object.assign({ rounds }, Q), { AI: ai, AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() });
  assert.strictEqual(ai.calls[0].payload.tools, undefined);
});

test('ai relay: the relay offers exactly the app\'s tools (19-assistant.js AI_TOOLS), with the same required inputs', async () => {
  const T = await import(pathToFileURL(path.join(RELAY, 'ai-tools.mjs')).href);
  const src = H.read('transit_data/src/19-assistant.js');
  const i = src.indexOf('const AI_TOOLS = [') + 'const AI_TOOLS = '.length;
  let j = i, d = 0; for (; j < src.length; j++) { if (src[j] === '[') d++; else if (src[j] === ']' && --d === 0) break; }
  const app = new Function('return ' + src.slice(i, j + 1))();
  assert.deepStrictEqual(T.AI_TOOL_SCHEMAS.map(t => t.function.name), app.map(t => t.name));
  for (const t of app) assert.deepStrictEqual(T.AI_TOOL_SCHEMAS.find(x => x.function.name === t.name).function.parameters, t.input_schema, t.name);
});

test('ai relay: an error from Workers AI is not passed on; the phone answers', async () => {
  const A = await loadAi();
  const b = await (await ask(A.handleAiRequest, Q, { AI: fakeAi(new Error('3040: capacity')), AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() })).json();
  assert.strictEqual(b.status, 'fallback_to_device');
  assert.strictEqual(b.reason, 'ai_error');
});

test('ai relay: any province the app names is accepted; anything else is refused', async () => {
  const A = await loadAi();
  const env = () => ({ AI: fakeAi({ response: 'Hangi durak?' }), AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() });
  assert.strictEqual((await ask(A.handleAiRequest, Object.assign({}, Q, { city: 'konya' }), env())).status, 200);
  assert.strictEqual((await ask(A.handleAiRequest, Object.assign({}, Q, { city: 'Konya; DROP' }), env())).status, 400);
  assert.strictEqual((await ask(A.handleAiRequest, Object.assign({}, Q, { language: 'de' }), env())).status, 400);
  assert.strictEqual((await ask(A.handleAiRequest, Object.assign({}, Q, { message: 'x'.repeat(501) }), env())).status, 400);
});

test('ai relay: the benchmark may choose one of the three shortlisted models, nothing else', async () => {
  const A = await loadAi();
  const run = async model => { const ai = fakeAi({ response: 'Hangi durak?' }); await ask(A.handleAiRequest, Object.assign({ model }, Q), { AI: ai, AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() }); return ai.calls[0].model; };
  assert.strictEqual(await run('@cf/google/gemma-4-26b-a4b-it'), '@cf/google/gemma-4-26b-a4b-it');
  assert.strictEqual(await run('@cf/ibm-granite/granite-4.0-h-micro'), '@cf/ibm-granite/granite-4.0-h-micro');
  assert.strictEqual(await run('@cf/qwen/qwen3.8-27b'), '@cf/zai-org/glm-4.7-flash', 'an expensive model was let through');
  assert.strictEqual(await run(undefined), '@cf/zai-org/glm-4.7-flash');
});

test('ai relay: the app\'s pages may call it from a browser; other sites get no permission', async () => {
  const A = await loadAi();
  const env = { AI: fakeAi({ response: 'ok' }), AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() };
  let r = await ask(A.handleAiRequest, null, env, { method: 'OPTIONS' });
  assert.strictEqual(r.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.match(r.headers.get('Access-Control-Allow-Methods'), /POST/);
  r = await ask(A.handleAiRequest, null, env, { method: 'OPTIONS', origin: 'https://evil.example' });
  assert.strictEqual(r.headers.get('Access-Control-Allow-Origin'), null);
});

test('ai relay: the Worker sends /ai/ to it and still serves the buses; nothing a rider says is logged', async () => {
  const W = await loadWorker();
  const env = { AI: fakeAi({ response: 'Hangi durak?' }), AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() };
  const r = await W.default.fetch(new Request('https://relay.example/ai/chat', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify(Q) }), env, { waitUntil() {} });
  assert.strictEqual((await r.json()).status, 'final');
  const pre = await W.default.fetch(new Request('https://relay.example/ai/chat', { method: 'OPTIONS', headers: { Origin: ORIGIN } }), env, { waitUntil() {} });
  assert.match(pre.headers.get('Access-Control-Allow-Methods'), /POST/, 'the browser\'s pre-flight for /ai must allow POST');
  const h = await W.default.fetch(new Request('https://relay.example/health'), { turkmaps_relay: fakeDb() }, { waitUntil() {} });
  assert.notStrictEqual(h.status, 404);
  assert.ok(!/console\./.test(fs.readFileSync(path.join(RELAY, 'ai.mjs'), 'utf8')), 'ai.mjs logs');
});

test('ai relay: wrangler.toml binds Workers AI and the rate limiter, and logging stays off', () => {
  const w = fs.readFileSync(path.join(H.ROOT, 'relay', 'wrangler.toml'), 'utf8');
  assert.match(w, /\[ai\]\s*\nbinding = "AI"/);
  assert.match(w, /\[\[ratelimits\]\]\s*\nname = "AI_RATE_LIMITER"/);
  assert.match(w, /\[observability\]\s*\nenabled = false/);
  assert.match(fs.readFileSync(path.join(H.ROOT, 'relay', 'schema.sql'), 'utf8'), /CREATE TABLE IF NOT EXISTS ai_daily_neurons/);
});

/* ---------------- V6.1.1 (owner, 21 Dec 2026): memory, "like this", the airport rule, the facts Q&A ---------------- */
test('ai relay v6.1.1: the conversation so far goes to the model as earlier turns, and what is on screen with the question', async () => {
  const A = await loadAi();
  const ai = fakeAi({ response: 'Hangi durak?' });
  const history = [{ q: 'how can I go to taksim', a: 'Where are you starting from?' }];
  const screen = { open_line: { ref: 'M2', name: 'Yenikapı – Hacıosman' } };
  await ask(A.handleAiRequest, Object.assign({}, Q, { message: 'Kadıköy', history, screen }), { AI: ai, AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() });
  const m = ai.calls[0].payload.messages;
  assert.strictEqual(m[1].role, 'user'); assert.strictEqual(m[1].content, 'how can I go to taksim');
  assert.strictEqual(m[2].role, 'assistant'); assert.strictEqual(m[2].content, 'Where are you starting from?');
  assert.strictEqual(m[3].role, 'user');
  assert.match(m[3].content, /On screen: \{"open_line":\{"ref":"M2"/);
  assert.match(m[3].content, /Question: Kadıköy$/);
});

test('ai relay v6.1.1: history is cut to four turns and screen to 1500 characters; junk in either is ignored', async () => {
  const A = await loadAi();
  const ai = fakeAi({ response: 'ok' });
  const history = Array.from({ length: 9 }, (_, i) => ({ q: 'q' + i + 'x'.repeat(900), a: 'a' + i }));
  history.push({ q: 5 }, null, 'text');
  const screen = { pin: 'p'.repeat(5000) };
  const r = await ask(A.handleAiRequest, Object.assign({}, Q, { history, screen }), { AI: ai, AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() });
  assert.strictEqual(r.status, 200);
  const m = ai.calls[0].payload.messages;
  const turns = m.filter(x => x.role === 'assistant');
  assert.deepStrictEqual(turns.map(x => x.content), ['a5', 'a6', 'a7', 'a8']);
  assert.ok(m[1].content.length <= 500);
  assert.ok(m[m.length - 1].content.length < 1500 + 300, 'the screen was not cut');
  const bad = await ask(A.handleAiRequest, Object.assign({}, Q, { history: 'nope', screen: 'nope' }), { AI: fakeAi({ response: 'ok' }), AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() });
  assert.strictEqual(bad.status, 200, 'a history that is not a list is ignored, not an error');
});

test('ai relay v6.1.1: a number from an earlier answer or from the screen may be repeated; one from the rider\'s own question may not', async () => {
  const A = await loadAi();
  const env = reply => ({ AI: fakeAi({ response: reply }), AI_RATE_LIMITER: limiter(true), turkmaps_relay: fakeDb() });
  const history = [{ q: 'does M2 cost 99 TL?', a: 'The M4 then the M2 takes 34 minutes; the fare is 27 TL.' }];
  let b = await (await ask(A.handleAiRequest, Object.assign({}, Q, { history }), env('Yes, 34 minutes and 27 TL.'))).json();
  assert.strictEqual(b.status, 'final', JSON.stringify(b));
  b = await (await ask(A.handleAiRequest, Object.assign({}, Q, { history }), env('It is 99 TL.'))).json();
  assert.strictEqual(b.status, 'fallback_to_device', 'a number the rider typed was let through');
  const screen = { route: { from: 'Kadıköy', to: 'Taksim', depart: '19:58', arrive: '20:32', travel_minutes: 34, transfers: 1, lines: ['M4', 'M2'] } };
  b = await (await ask(A.handleAiRequest, Object.assign({}, Q, { screen }), env('Like this you arrive at 20:32 after 34 minutes.'))).json();
  assert.strictEqual(b.status, 'final', JSON.stringify(b));
});

test('ai relay v6.1.1: big official numbers written with thousands separators are the same numbers', async () => {
  const A = await loadAi();
  const R = [{ id: 'f', content: JSON.stringify({ official: { daily_passengers: 500000, length_km: 23.49, istanbul_urban_rail_km: 415.6 }, projects: [{ contract_value_try: 2469924400 }] }) }];
  const ok = x => A.verifyReplyNumbers(x, R).ok;
  assert.strictEqual(ok('About 500,000 riders a day.'), true);
  assert.strictEqual(ok('Günde 500.000 yolcu.'), true);
  assert.strictEqual(ok('The contract was 2,469,924,400 TL.'), true);
  assert.strictEqual(ok('Sözleşme bedeli 2.469.924.400 TL.'), true);
  assert.strictEqual(ok('The M2 is 23.49 km long; İstanbul has 415.6 km of urban rail.'), true);
  assert.strictEqual(ok('Hat 23,49 km.'), true);
  assert.strictEqual(ok('About 600,000 riders a day.'), false);
  assert.strictEqual(ok('The contract was 2,500,000,000 TL.'), false);
});

test('ai relay v6.1.1: the model is told to use the history, the screen, the airport choice and the official facts', async () => {
  const A = await loadAi();
  const p = A.SYSTEM_PROMPT;
  assert.match(p, /earlier messages/i);
  assert.match(p, /On screen[^.]*this/i);
  assert.match(p, /nothing is on screen[^.]*ask/i);
  assert.match(p, /ambiguous[^.]*ask[^.]*which/i);
  assert.match(p, /transit_facts/);
  assert.match(p, /according to/i);
  assert.match(p, /no official figure/i);
  assert.match(p, /contract value[^.]*not[^.]*total cost/i);
  const h = await (await ask(A.handleAiRequest, null, { turkmaps_relay: fakeDb() }, { method: 'GET', path: '/ai/health' })).json();
  assert.strictEqual(h.version, '6.1.1');
});

test('ai relay v6.1.1: the model is told never to choose an airport the rider did not name', async () => {
  const A = await loadAi();
  assert.match(A.SYSTEM_PROMPT, /never choose an airport the rider did not name/i);
});
