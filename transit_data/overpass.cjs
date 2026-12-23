/* The one Overpass client for the scheduled OpenStreetMap refreshes (fetch-planned.cjs, fetch-places.cjs).
 *
 * WHY
 * Overpass is a free public service and is often busy. When it is, it does not always say so with a 429 or a 5xx: it
 * can answer HTTP 200 with its XML error document ("<?xml ... <remark> runtime error: ... The server is probably too
 * busy ...") even for an [out:json] query, or a JSON answer whose remark says the query timed out. The old per-script
 * clients read the first as a JSON parse error and, in fetch-places, treated "200 but not JSON" like a 4xx — our query's
 * fault, do not retry — and gave up at once. Between 3 Nov and 7 Dec 2026 that failed the Vision job five weeks running
 * and the places job twice, each time for a different city, each time emailing the owner about nothing he could fix.
 *
 * WHAT IT DOES
 *  - classifyReply() decides what an answer is: data, a transient server failure, or a genuine one (HTTP 400: Overpass
 *    could not parse our query — that is our bug and must still fail the job).
 *    V6.1.1.2: an answer from an OLD COPY of the map is a transient failure too. On 21 Dec 2026 the main server was at
 *    capacity and a mirror answered İstanbul with its data of 24 July and Kocaeli with 1 June: good JSON, five months out
 *    of date, and the Vision job put it live over the data of 19 Dec. Every answer carries its date; it is now read.
 *  - askOverpass() tries each mirror in turn, in up to `rounds` rounds, backing off between rounds so a busy server gets
 *    a breather. When every try was transient it throws an "out of reach" error (exit 2 in the scripts: a warning, the
 *    existing files left untouched); a genuine failure is thrown at once.
 * The mirrors are the three the other fetchers already use (fetch-bus-geom.cjs, fetch-accessibility.cjs).
 */
const https = require('https');
const { outOfReach, netReason } = require('./source-reach.cjs');

const MIRRORS = [
  { host: 'overpass-api.de', path: '/api/interpreter' },
  { host: 'overpass.kumi.systems', path: '/api/interpreter' },
  { host: 'overpass.private.coffee', path: '/api/interpreter' },
];

/* the human-readable part of an Overpass error page: its <remark>, or the "Error: ..." line of the HTML page */
function errorNote(text) {
  const remark = /<remark>([\s\S]*?)<\/remark>/i.exec(text);
  if (remark) return remark[1].replace(/\s+/g, ' ').trim().slice(0, 240);
  const err = /Error<\/strong>\s*:?\s*([\s\S]*?)<\/p>/i.exec(text);
  if (err) return err[1].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 240);
  return text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

const SERVER_TROUBLE = /runtime error|out of memory|timed out|timeout|rate_limited|too busy/i;

/* A healthy mirror is minutes behind OpenStreetMap. Three days leaves room for one catching up, and is shorter than the
   weekly jobs' own rhythm, so a refresh can never put back data older than what the last one wrote. */
const MAX_COPY_AGE_DAYS = 3;

/* why this answer's copy of the map cannot be used, or null when it is recent enough */
function oldCopy(j, now) {
  const base = j.osm3s && j.osm3s.timestamp_osm_base, t = Date.parse(base || '');
  if (!Number.isFinite(t)) return 'an answer that does not say how old its copy of the map is';
  return now - t > MAX_COPY_AGE_DAYS * 864e5 ? 'an old copy of the map (as of ' + base + ')' : null;
}

/* -> { ok: true, json } | { ok: false, transient: boolean, reason } */
function classifyReply(status, body, now = Date.now()) {
  const text = String(body == null ? '' : body);
  const head = text.trimStart();
  if (status === 200 && head[0] === '{') {
    let j;
    try { j = JSON.parse(head); }
    catch (e) { return { ok: false, transient: true, reason: 'a cut-off JSON answer (' + e.message + ')' }; }
    if (!j || !Array.isArray(j.elements)) return { ok: false, transient: true, reason: 'a JSON answer with no elements array' };
    if (j.remark && SERVER_TROUBLE.test(j.remark)) return { ok: false, transient: true, reason: 'server: ' + String(j.remark).trim().slice(0, 240) };
    const old = oldCopy(j, now);
    if (old) return { ok: false, transient: true, reason: old };
    return { ok: true, json: j };
  }
  const note = errorNote(text);
  if (status === 200) return { ok: false, transient: true, reason: 'HTTP 200 but not JSON' + (note ? ': ' + note : '') };
  if (!status || status === 429 || status >= 500) return { ok: false, transient: true, reason: 'HTTP ' + status + (note ? ': ' + note : '') };
  return { ok: false, transient: false, reason: 'HTTP ' + status + (note ? ': ' + note : '') };
}

function httpsPost(mirror, q, timeoutMs, ua) {
  return new Promise((resolve, reject) => {
    const body = 'data=' + encodeURIComponent(q);
    const req = https.request({
      host: mirror.host, path: mirror.path, method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body),
                 'User-Agent': ua, 'Accept': 'application/json' },
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => { req.destroy(new Error('no answer within ' + Math.round(timeoutMs / 1000) + ' s')); });
    req.write(body);
    req.end();
  });
}

const sleepMs = ms => new Promise(res => setTimeout(res, ms));

async function askOverpass(q, {
  ua = 'istanbul-rail-network/1.0',
  mirrors = MIRRORS,
  /* Five rounds, about twelve minutes of waiting in all. On 7 Dec 2026 kumi.systems and private.coffee both answered
     every query with "runtime error: open64: 2 No such file or directory /opt/osm/db//osm3s_osm_base" (their database
     was gone) and overpass-api.de with "502 ... at capacity" most of the time, so in practice one mirror had to be
     caught between bursts: three rounds over two and a half minutes caught it for five cities of six. */
  rounds = 5,
  waits = [0, 60000, 120000, 240000, 300000],   // before round 1..5
  pauseBetweenMirrors = 5000,
  timeoutMs = 280000,
  deadline = Infinity,                // ms since epoch; past it nothing more is asked
  now = Date.now,
  post = httpsPost,
  sleep = sleepMs,
  log = () => {},
} = {}) {
  const tries = [];
  for (let round = 0; round < rounds; round++) {
    if (round > 0) await sleep(waits[Math.min(round, waits.length - 1)]);
    for (let i = 0; i < mirrors.length; i++) {
      const m = mirrors[i];
      if (now() > deadline) {
        throw outOfReach('time budget used up after ' + tries.length + ' tr' + (tries.length === 1 ? 'y' : 'ies') +
                         (tries.length ? ' (last: ' + tries[tries.length - 1] + ')' : ''));
      }
      let r;
      try { const res = await post(m, q, timeoutMs, process.env.FETCH_USER_AGENT || ua); r = classifyReply(res.status, res.body, now()); }
      catch (e) { r = { ok: false, transient: true, reason: netReason(e) }; }
      if (r.ok) return r.json;
      const line = m.host + ': ' + r.reason;
      tries.push(line);
      log('  try ' + tries.length + ' (round ' + (round + 1) + '/' + rounds + ') failed — ' + line);
      if (!r.transient) { const e = new Error(line); e.outOfReach = false; throw e; }
      if (i < mirrors.length - 1) await sleep(pauseBetweenMirrors);
    }
  }
  const e = outOfReach('no Overpass mirror answered with data after ' + tries.length + ' tries (last: ' + tries[tries.length - 1] + ')');
  e.tries = tries;
  throw e;
}

module.exports = { MIRRORS, MAX_COPY_AGE_DAYS, classifyReply, askOverpass, errorNote };
