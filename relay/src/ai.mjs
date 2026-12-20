/**
 * TurkMaps AI V6.1 (private test): the relay's /ai endpoint. The phone's assistant (transit_data/src/19-assistant.js) already
 * answers with its own transport tools; until now only with a rider's own Claude key. This lets it use Cloudflare Workers AI
 * instead, with no key anywhere: the owner's design Rev 5 (Map Building\Map Ai\rev5, accepted 29 Nov 2026), fitted on
 * 19 Dec 2026 to the app as it is: the app's 14 tools (ai-tools.mjs), several rounds of tool calls per answer, any of the
 * 81 provinces, and every number in an answer checked against what the tools returned.
 * V6.1.1 (owner, 21 Dec 2026): the phone also sends the chat so far (history: the last four turns) and what is on screen
 * (screen); a 15th tool, transit_facts, answers questions about the system itself from official sources only; a number from
 * an earlier answer or from the screen may be said again. Still nothing stored or logged.
 *
 *   POST /ai/chat   { message, city, language, rounds: [{ calls: [{id,name,arguments}], results: [{id,name,content}] }], model? }
 *                   -> { status: "needs_tools", calls }   the phone runs them (runAiTool) and asks again with one more round
 *                   -> { status: "final", reply }         every number in it came from a tool result
 *                   -> { status: "fallback_to_device", reason }   the phone answers by itself (its offline parser)
 *   GET  /ai/health the model and today's use against the cap
 *
 * Fails CLOSED: without the rate limiter or the day's counter, nothing is asked. Stored: one row per UTC day with the total
 * Neurons used (D1 ai_daily_neurons). Never stored or logged: messages, places, locations, addresses.
 */
import { AI_TOOL_SCHEMAS } from "./ai-tools.mjs";

const CITY_RE = /^[a-z]{3,20}$/;   // a province slug as the app names it (istanbul, konya, kahramanmaras ...)
const VALID_LANGS = new Set(["tr", "en", "ar", "fr"]);
const DEFAULT_ALLOWED_ORIGINS = Object.freeze(["https://hero4mohamed.github.io", "http://localhost:8470", "http://127.0.0.1:8470"]);
const MAX_ROUNDS = 4;              // tool rounds per answer; the fifth request must answer
const TOOL_NAMES = new Set(AI_TOOL_SCHEMAS.map((t) => t.function.name));

/* Neurons per 1M input / output tokens, from Cloudflare's Workers AI pricing page (read 29 Nov 2026; USD per M / $0.011 * 1000) */
const MODEL_NEURON_RATES = Object.freeze({
  "@cf/zai-org/glm-4.7-flash": { inPerM: 5500, outPerM: 36364 },
  "@cf/ibm-granite/granite-4.0-h-micro": { inPerM: 1545, outPerM: 10182 },
  "@cf/google/gemma-4-26b-a4b-it": { inPerM: 9091, outPerM: 27273 },
  default: { inPerM: 25000, outPerM: 100000 },
});
const DEFAULT_MODEL = "@cf/zai-org/glm-4.7-flash";
/* the benchmark (V6.1 plan, M4) compares these three; nothing else may be asked for */
const SHORTLIST = new Set(Object.keys(MODEL_NEURON_RATES).filter((k) => k !== "default"));

export const SYSTEM_PROMPT = [
  "You are TurkMaps AI, the assistant inside a live public-transport map of Türkiye and the place to ask anything about public",
  "transport: journeys, lines, stations, fares, service, and the system itself (how long a line is, how many stations, when",
  "it opened, how many riders, how many km of rail a city has). The app covers all 81 provinces; many have stations and",
  "airports only. The rider is looking at the province named in the message.",
  "Earlier messages in this chat come before the question: use them to understand a follow-up (a place name after you asked",
  "where they start from answers that question; 'and back?' means the reverse trip), but look facts up again with tools.",
  "On screen tells you what the rider is looking at (a planned route, an open line or station, a dropped pin): 'this', 'here',",
  "'like this' and 'this line' mean it. If they say this or like this and nothing is on screen, ask what they mean in one",
  "short question. If On screen has ask_which_airport, ask the rider which of those airports they mean and call no tools;",
  "never choose an airport the rider did not name. If search_place says ambiguous, ask the rider which of its options they",
  "mean and plan nothing yet.",
  "For questions about the transport system itself (a line's length, stations, trains, opening dates and history, riders,",
  "end-to-end time, network km, lines being built) call transit_facts with the line ref, network or projects; answer only",
  "from what it returns and name the source, as in according to Metro İstanbul or the Ministry of Transport. If it does not",
  "have the figure, say no official figure is published in TurkMaps' sources; never estimate one. A contract value is the",
  "construction contract for a line being built and not its total cost: say so. Figures under on_turkmaps_map come from",
  "TurkMaps' own map, not an official source: say so when you use them.",
  "The one hard rule is sourcing: any fact about transport (a line, a stop, a place, a fare, a departure, a duration, a",
  "service alert) must come from a tool call in this conversation. Never state one from memory or guess it. If a tool",
  "returns nothing, say plainly that you could not find it.",
  "You do no transport arithmetic: never add a walk to a departure or turn a frequency into a wait in your head; call",
  "plan_route, next_departures, check_transfer or what_if_later and read out what comes back. When a leg says",
  "departure_is_exact, name the departure; when it does not, give the frequency, never a made-up vehicle. If a journey",
  "reports missed_connections or not_running_yet, lead with it. city_info for anything about today, now or the time;",
  "service_alerts before saying something is running. Several tools in one turn is normal; search_place first when a",
  "place is named.",
  "Write every number as digits (0-9) copied exactly from a tool result, the screen or an earlier answer: no rounding, no",
  "numbers in words.",
  "If a journey question gives no starting point, do not search or plan: ask where they are starting from, in one short",
  "question. If a place could be several places, ask which. Never guess a price, a fare or a timetable, even when asked to;",
  "give only what a tool returns.",
  "Public transport and walking only: decline taxi, car and ride-hailing questions politely, without calling any tools.",
  "Reply in the rider's language (tr, en, ar or fr), in two to four short sentences, plain text.",
].join(" ");

/* ---------------- the number check ---------------- */
/* numbers written as words. Not "on" (English) or "bir" (the Turkish article), which would reject ordinary sentences; letters
   on either side end a match (Unicode-aware), so "altında" is not "altı" */
const NUMBER_WORDS_RE = /(?<!\p{L})(sıfır|sifir|iki|üç|dört|dort|beş|altı|yedi|sekiz|dokuz|yirmi|otuz|kırk|elli|altmış|yetmiş|seksen|doksan|zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|hundred|deux|trois|quatre|cinq|huit|neuf|dix|quinze|vingt|trente|quarante|cinquante|اثنان|ثلاثة|أربعة|خمسة|ستة|سبعة|ثمانية|تسعة|عشرة|عشرون|ثلاثون|أربعون|خمسون)(?!\p{L})/iu;
const TIME_RE = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g;

export function normalizeDigits(text) {
  return String(text || "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}
/* V6.1.1: thousands separators, either way round: "500,000" and "500.000" are 500000, "2.469.924.400,00" is 2469924400.00.
   Applied to tool results and replies alike, so the two always read a number the same way. */
export function ungroupThousands(text) {
  return String(text || "").replace(/(?<![\d.,])\d{1,3}([.,])\d{3}(?:\1\d{3})*(?:(?!\1)[.,]\d+)?(?![\d])/g, (m, sep) => {
    const parts = m.split(sep === "." ? "," : ".");
    return parts[0].split(sep).join("") + (parts.length > 1 ? "." + parts[1] : "");
  });
}
function addNumbers(set, value) {
  for (const raw of ungroupThousands(normalizeDigits(String(value)).replace(TIME_RE, " ")).match(/\d+(?:[.,]\d+)?/g) || []) {
    const norm = raw.replace(",", "."), n = Number(norm);
    set.add(norm);
    if (Number.isFinite(n)) { set.add(String(n)); if (!Number.isInteger(n)) { set.add(String(Math.round(n))); set.add(n.toFixed(1)); } }
  }
}
/* What a reply may say, by kind, from the tool results. The app's tools name their fields by meaning (travel_minutes,
   wait_minutes, walk_metres, depart, arrive, first_departure, fare ...), so a field is sorted by its name; coordinates and ids
   never count. Numbers inside text (a frequency line, an alert) count for minutes and in general, not as a fare or a distance. */
const SKIP_KEY = /^(lat|lng|lon|id|idx|osm_id|.*_id|.*_idx|tool_use_id)$/i;
export function allowedNumbers(results, extraTexts) {
  const a = { minutes: new Set(), fares: new Set(), distances: new Set(), times: new Set(), all: new Set() };
  const walk = (v, key) => {
    if (v == null) return;
    if (Array.isArray(v)) { for (const x of v) walk(x, key); return; }
    if (typeof v === "object") { for (const [k, x] of Object.entries(v)) if (!SKIP_KEY.test(k)) walk(x, k); return; }
    const k = String(key || "").toLowerCase(), s = normalizeDigits(String(v));
    for (const t of s.match(TIME_RE) || []) a.times.add(t.replace(/^0(\d):/, "$1:")), a.times.add(t);
    addNumbers(a.all, s);
    if (typeof v === "string" || /min|wait|freq|headway|every|duration|time|spare|buffer|late/.test(k)) addNumbers(a.minutes, s);
    if (/fare|price|cost|tl$|try|base|xfer|amount|₺/.test(k)) addNumbers(a.fares, s);
    if (/metre|meter|_m$|^m$|km|dist/.test(k)) {
      addNumbers(a.distances, s);
      const m = Number(s);
      if (Number.isFinite(m) && /metre|meter|_m$|^m$/.test(k)) { a.distances.add((m / 1000).toFixed(1)); a.distances.add((m / 1000).toFixed(2)); a.distances.add(String(Math.round(m))); }
    }
  };
  for (const r of results || []) {
    let c = r && r.content;
    if (typeof c === "string") { try { c = JSON.parse(c); } catch { /* plain text stays text */ } }
    walk(c, "");
  }
  /* V6.1.1: earlier answers in the chat were checked when they were given, so their numbers may be said again, of any kind */
  for (const t of extraTexts || []) {
    const s = normalizeDigits(String(t || ""));
    for (const tm of s.match(TIME_RE) || []) a.times.add(tm.replace(/^0(\d):/, "$1:")), a.times.add(tm);
    for (const set of [a.minutes, a.fares, a.distances, a.all]) addNumbers(set, s);
  }
  return a;
}
export function verifyReplyNumbers(replyText, results, extraTexts) {
  const text = ungroupThousands(normalizeDigits(replyText)).replace(/\b(?!TL\b|TRY\b|KM\b|DK\b)[MTFBS]\d+[A-Z]?\b|\b\d{1,3}(?!TL\b|TRY\b|KM\b|DK\b)[A-ZÇĞİÖŞÜ]{1,3}\b|\b(?!TL|TRY)[A-Z]{1,3}-\d{1,3}\b/g, " ");   // line names: M2, T1, 500T, 15F, E-10
  const word = text.toLocaleLowerCase("tr").match(NUMBER_WORDS_RE) || text.toLowerCase().match(NUMBER_WORDS_RE);   // İ -> i the Turkish way
  if (word) return { ok: false, reason: "number_word", token: word[0] };
  const a = allowedNumbers(results, extraTexts);
  for (const t of text.match(TIME_RE) || []) if (!a.times.has(t) && !a.times.has(t.replace(/^0(\d):/, "$1:"))) return { ok: false, reason: "unverified_time", token: t };
  const rest = text.replace(TIME_RE, " ");
  const check = (re, set, reason) => { for (const m of rest.matchAll(re)) { const n = (m[1] || m[2]).replace(",", "."); if (!set.has(n) && !set.has(String(Number(n)))) return { ok: false, reason, token: n }; } return null; };
  const bad = check(/(\d+(?:[.,]\d+)?)\s*(?:min(?:utes?|s)?|dk|dakika|دقيقة|دقائق)\b/gi, a.minutes, "unverified_minutes")
    || check(/(?:(\d+(?:[.,]\d+)?)\s*(?:TRY|TL|₺|lira|ليرة)|(?:₺|TRY|TL)\s*(\d+(?:[.,]\d+)?))/gi, a.fares, "unverified_fare")
    || check(/(\d+(?:[.,]\d+)?)\s*(?:km|m|metres?|meters?|متر)\b/gi, a.distances, "unverified_distance");
  if (bad) return bad;
  for (const raw of rest.match(/\b\d+(?:[.,]\d+)?\b/g) || []) {
    const n = raw.replace(",", ".");
    if (!a.all.has(n) && !a.all.has(String(Number(n)))) return { ok: false, reason: "unverified_number", token: raw };
  }
  return { ok: true };
}

/* ---------------- the requests ---------------- */
function parseArgs(x) { if (typeof x === "string") { try { return JSON.parse(x); } catch { return null; } } return x && typeof x === "object" && !Array.isArray(x) ? x : null; }
/* tool calls as Workers AI returns them (flat or OpenAI-shaped) -> [{ id, name, arguments }], only the app's tools */
export function checkCalls(raw) {
  const out = [];
  for (const [i, item] of (Array.isArray(raw) ? raw : []).entries()) {
    const fn = (item && item.function) || item || {};
    const args = parseArgs(fn.arguments == null ? {} : fn.arguments);
    if (!TOOL_NAMES.has(fn.name) || !args) continue;
    if (fn.name === "plan_route" && args.depart_at && args.arrive_by) continue;
    out.push({ id: String((item && item.id) || "call_" + i).slice(0, 64), name: fn.name, arguments: args });
    if (out.length === 6) break;
  }
  return out;
}
/* the rounds the phone sends back, rebuilt as the model's own conversation */
function roundsToMessages(rounds) {
  const msgs = [];
  for (const r of rounds) {
    const calls = checkCalls(r && r.calls);
    if (!calls.length) continue;
    msgs.push({ role: "assistant", content: "", tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.arguments) } })) });
    for (const c of calls) {
      const res = (Array.isArray(r.results) ? r.results : []).find((x) => x && String(x.id) === c.id);
      msgs.push({ role: "tool", tool_call_id: c.id, name: c.name, content: String(res ? (typeof res.content === "string" ? res.content : JSON.stringify(res.content)) : '{"error":"no result"}').slice(0, 4000) });
    }
  }
  return msgs;
}

/* V6.1.1: the chat so far, as the phone keeps it: at most the last four {q, a}, trimmed; anything else is dropped */
export function cleanHistory(h) {
  if (!Array.isArray(h)) return [];
  return h.filter((x) => x && typeof x === "object" && typeof x.q === "string" && typeof x.a === "string" && x.q.trim() && x.a.trim())
    .slice(-4).map((x) => ({ q: x.q.trim().slice(0, 500), a: x.a.trim().slice(0, 800) }));
}
/* V6.1.1: what is on screen, as a short JSON text for the model; nothing if it is not an object */
export function cleanScreen(s) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return "";
  let t; try { t = JSON.stringify(s); } catch { return ""; }
  return t.length > 2 ? t.slice(0, 1500) : "";
}

export function tokensToNeurons(model, inTokens, outTokens) {
  const r = MODEL_NEURON_RATES[model] || MODEL_NEURON_RATES.default;
  return (inTokens / 1e6) * r.inPerM + (outTokens / 1e6) * r.outPerM;
}
/* before the call: characters / 2 tokens, cautious for Turkish and Arabic */
export function estimateNeurons(model, chars, maxOut) { return tokensToNeurons(model, Math.max(150, Math.ceil(chars / 2)), maxOut); }

async function reserve(db, cap, est) {
  const now = new Date().toISOString(), day = now.slice(0, 10);
  await db.prepare("INSERT OR IGNORE INTO ai_daily_neurons (utc_day, neurons_used, requests_count, updated_at) VALUES (?, 0, 0, ?)").bind(day, now).run();
  const r = await db.prepare("UPDATE ai_daily_neurons SET neurons_used = neurons_used + ?, requests_count = requests_count + 1, updated_at = ? WHERE utc_day = ? AND (neurons_used + ?) <= ?").bind(est, now, day, est, cap).run();
  return { ok: ((r && r.meta && r.meta.changes) || 0) > 0, day };
}
async function reconcile(db, day, est, actual) {
  const d = actual - est;
  if (!Number.isFinite(d) || Math.abs(d) < 0.01) return;
  await db.prepare("UPDATE ai_daily_neurons SET neurons_used = MAX(0, neurons_used + ?), updated_at = ? WHERE utc_day = ?").bind(d, new Date().toISOString(), day).run();
}

function corsHeaders(request, allowedOrigins) {
  const list = (Array.isArray(allowedOrigins) && allowedOrigins.length ? allowedOrigins : DEFAULT_ALLOWED_ORIGINS).map((x) => String(x).replace(/\/$/, ""));
  const origin = (request.headers.get("Origin") || "").replace(/\/$/, "");
  const h = { "Content-Type": "application/json; charset=utf-8", Vary: "Origin", "X-Content-Type-Options": "nosniff" };
  if (origin && list.includes(origin)) Object.assign(h, { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" });
  return h;
}
const out = (body, status, headers) => new Response(JSON.stringify(body), { status, headers });
const toDevice = (reason, headers, status = 200) => out({ status: "fallback_to_device", reason }, status, headers);

export async function handleAiRequest(request, env, options = {}) {
  const headers = corsHeaders(request, options.allowedOrigins);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const url = new URL(request.url);
  const cap = Number(env.AI_DAILY_NEURON_CAP || 9000);

  if (url.pathname === "/ai/health" && request.method === "GET") {
    let used = null;
    if (env.turkmaps_relay) {
      const row = await env.turkmaps_relay.prepare("SELECT neurons_used FROM ai_daily_neurons WHERE utc_day = ?").bind(new Date().toISOString().slice(0, 10)).first();
      used = row ? Math.round(row.neurons_used * 10) / 10 : 0;
    }
    return out({ status: "ok", version: "6.1.1", model: SHORTLIST.has(env.AI_MODEL) ? env.AI_MODEL : DEFAULT_MODEL, daily_neuron_cap: cap, neurons_used_today: used, logs_user_content: false }, 200, headers);
  }
  if (url.pathname !== "/ai/chat" || request.method !== "POST") return out({ error: "not found" }, 404, headers);

  /* fail closed: without the burst limit or the day's counter nothing bounds the use, so nothing is asked */
  if (!env.AI_RATE_LIMITER) return toDevice("limiter_unavailable", headers, 503);
  if (!env.turkmaps_relay) return toDevice("cap_unavailable", headers, 503);
  const { success } = await env.AI_RATE_LIMITER.limit({ key: "ai:" + (request.headers.get("CF-Connecting-IP") || "unknown") });
  if (!success) return toDevice("ip_rate_limit", headers, 429);

  let body;
  try { body = await request.json(); } catch { return out({ error: "invalid JSON" }, 400, headers); }
  if (!body || typeof body !== "object") return out({ error: "invalid JSON" }, 400, headers);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const city = body.city, language = body.language;
  if (!message || message.length > 500 || typeof city !== "string" || !CITY_RE.test(city) || !VALID_LANGS.has(language)) {
    return out({ error: "invalid or missing message, city, or language" }, 400, headers);
  }
  const model = SHORTLIST.has(body.model) ? body.model : (SHORTLIST.has(env.AI_MODEL) ? env.AI_MODEL : DEFAULT_MODEL);
  const rounds = Array.isArray(body.rounds) ? body.rounds.slice(0, MAX_ROUNDS) : [];
  const offerTools = rounds.length < MAX_ROUNDS;
  const results = rounds.flatMap((r) => (r && Array.isArray(r.results) ? r.results : []));

  const history = cleanHistory(body.history), screen = cleanScreen(body.screen);
  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...history.flatMap((h) => [{ role: "user", content: h.q }, { role: "assistant", content: h.a }]),
    { role: "user", content: "Province: " + city + "\nLanguage: " + language + "\n" + (screen ? "On screen: " + screen + "\n" : "") + "Question: " + message },
    ...roundsToMessages(rounds),
  ];
  const maxOut = 800;   // GLM-4.7-Flash spends output tokens on its reasoning too; 320 cut a route answer off (19 Dec 2026)
  const est = estimateNeurons(model, JSON.stringify(messages).length + (offerTools ? JSON.stringify(AI_TOOL_SCHEMAS).length : 0), maxOut);
  const resv = await reserve(env.turkmaps_relay, cap, est);
  if (!resv.ok) return toDevice("daily_neuron_cap_reached", headers);
  if (!env.AI) return toDevice("ai_binding_unavailable", headers);

  let r;
  try { r = await env.AI.run(model, offerTools ? { messages, tools: AI_TOOL_SCHEMAS, max_tokens: maxOut, temperature: 0.1 } : { messages, max_tokens: maxOut, temperature: 0.1 }); }
  catch { await reconcile(env.turkmaps_relay, resv.day, est, 0); return toDevice("ai_error", headers); }
  /* charge what it really cost: Workers AI reports Neurons (seen 19 Dec 2026); else work it out from the tokens */
  const usage = r && r.usage;
  if (usage && typeof usage.neurons === "number") await reconcile(env.turkmaps_relay, resv.day, est, usage.neurons);
  else if (usage && typeof usage.prompt_tokens === "number" && typeof usage.completion_tokens === "number") {
    await reconcile(env.turkmaps_relay, resv.day, est, tokensToNeurons(model, usage.prompt_tokens, usage.completion_tokens));
  }

  const msg = r && r.choices && r.choices[0] && r.choices[0].message;
  if (offerTools) {
    const calls = checkCalls((r && r.tool_calls) || (msg && msg.tool_calls));
    if (calls.length) return out({ status: "needs_tools", calls, model }, 200, headers);
  }
  const reply = String((r && typeof r.response === "string" ? r.response : msg && msg.content) || "").trim();
  if (!reply) return toDevice("empty_reply", headers);
  const fin = r && r.choices && r.choices[0] && r.choices[0].finish_reason;
  if (fin === "length") return toDevice("cut_off", headers);   // half a route misleads
  /* the screen is the app's own engine output, so its numbers count like a tool's; earlier answers were checked when given */
  const v = verifyReplyNumbers(reply, screen ? results.concat([{ content: body.screen }]) : results, history.map((h) => h.a));
  if (!v.ok) return toDevice("numeric_guard:" + v.reason, headers);
  return out({ status: "final", reply, model }, 200, headers);
}
