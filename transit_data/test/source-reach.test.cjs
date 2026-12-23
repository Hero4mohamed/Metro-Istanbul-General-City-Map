/* The scheduled data refreshes (Vision, search places, bus GTFS) and "the outside source did not answer".
 *
 * Between 3 Nov and 7 Dec 2026 these jobs emailed the owner nine times, and not one of those emails was about a bug:
 *  - Vision, 7 Dec: "ankara FAILED — Unexpected token '<', "<?xml vers"... is not valid JSON". Overpass sent its XML
 *    error document (a busy or rate-limited server) with HTTP 200, and the script tried to read it as data.
 *  - places, 4 Dec: "kocaeli 15 sub-boxes o.......x FAILED — overpass.kumi.systems answered HTTP 200". The same thing,
 *    and the script treated a 200 that was not JSON like a 4xx — "our query's fault, do not retry" — so it gave up at once.
 *  - bus GTFS, 3 Nov and 4 Dec: "ConnectTimeoutError (attempted address: data.ibb.gov.tr:443)". The net-probe of
 *    24 Oct 2026 showed GitHub's runners cannot connect to data.ibb.gov.tr at all.
 * The owner's rule since PR #49 (the disruptions job): "the source could not be read, nothing was overwritten" is exit 2,
 * which the job turns into a warning; anything else — a bug, a broken query, data that looks wrong — still fails and
 * still emails. These checks hold the scripts and the workflows to that rule.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..');
const H = require('../testkit/helpers.cjs');
const { createRequire } = require('node:module');
/* through H.read(), so the break-check can hand these tests a broken copy of the client */
const { classifyReply, askOverpass, MIRRORS, MAX_COPY_AGE_DAYS } = (() => {
  const m = { exports: {} };
  new Function('module', 'exports', 'require', H.read('transit_data/overpass.cjs'))(m, m.exports, createRequire(path.join(DIR, 'overpass.cjs')));
  return m.exports;
})();
const { exitCodeFor, outOfReach, isOutOfReach, withRetry, netReason } = require('../source-reach.cjs');
const gtfs = require('../fetch-bus-gtfs.cjs');

const XML_ERROR = `<?xml version="1.0" encoding="UTF-8"?>
<osm version="0.6" generator="Overpass API 0.7.62">
<meta osm_base=""/>
<remark> runtime error: open64: 0 Success /osm3s_osm_base Dispatcher_Client::request_read_and_idx::timeout. The server is probably too busy to handle your request. </remark>
</osm>`;
const copyAsOf = iso => JSON.stringify({ version: 0.6, osm3s: { timestamp_osm_base: iso }, elements: [{ type: 'way', id: 1 }] });
const OK_JSON = copyAsOf(new Date(Date.now() - 60000).toISOString());   // a mirror a minute behind OpenStreetMap
const noSleep = async () => {};

/* ---- what an Overpass reply is ---------------------------------------------------------------------------------- */

test('overpass: a JSON answer with an elements array is data', () => {
  const r = classifyReply(200, OK_JSON);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.json.elements.length, 1);
});

test('overpass: the XML error document sent with HTTP 200 is a busy server, not data and not our bug', () => {
  const r = classifyReply(200, XML_ERROR);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.transient, true, 'a busy-server answer must be retried and, at worst, end as "out of reach"');
  assert.ok(/too busy/.test(r.reason), 'the server\'s own words should reach the log: ' + r.reason);
});

test('overpass: an HTML page with 200 (a proxy or maintenance page) is transient too', () => {
  const r = classifyReply(200, '<!DOCTYPE html><html><body><p><strong style="color:#FF0000">Error</strong>: rate_limited</p></body></html>');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.transient, true);
  assert.ok(/rate_limited/.test(r.reason), r.reason);
});

test('overpass: a JSON answer whose remark is a runtime error (timeout, out of memory) is not data', () => {
  const body = JSON.stringify({ elements: [], remark: 'runtime error: Query timed out in "query" at line 3 after 241 seconds.' });
  const r = classifyReply(200, body);
  assert.strictEqual(r.ok, false, 'an empty answer cut short by a timeout would be written as "no lines"');
  assert.strictEqual(r.transient, true);
});

test('overpass: a cut-off JSON answer, or one with no elements array, is not data', () => {
  assert.strictEqual(classifyReply(200, OK_JSON.slice(0, 40)).ok, false);
  assert.strictEqual(classifyReply(200, '{"version":0.6}').ok, false);
});

test('overpass: 429 and 5xx are transient; 400 (a broken query) is a genuine failure', () => {
  for (const s of [429, 500, 502, 503, 504]) assert.strictEqual(classifyReply(s, '').transient, true, 'HTTP ' + s);
  const bad = classifyReply(400, '<html><body><p><strong>Error</strong>: line 2: parse error: Unknown type "wya"</p></body></html>');
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.transient, false, 'a query Overpass cannot parse is our bug and must still fail the job');
  assert.ok(/parse error/.test(bad.reason), bad.reason);
});

test('overpass: the mirror list is the one the other fetchers use (three mirrors, no mail.ru)', () => {
  assert.deepStrictEqual(MIRRORS.map(m => m.host), ['overpass-api.de', 'overpass.kumi.systems', 'overpass.private.coffee']);
});

/* ---- how old the mirror's copy is -------------------------------------------------------------------------------
 * V6.1.1.2. On 21 Dec 2026 the main server was at capacity and the Vision job took İstanbul from a mirror whose copy was
 * of 24 July and Kocaeli from one of 1 June: valid JSON, months out of date, and it went live over the data of 19 Dec
 * (Gebze-Darıca lost its 11 stations). Every Overpass answer says how old it is; now that is read. */
const AT = Date.parse('2026-12-21T13:30:00Z');

test('v6112: an answer from a months-old copy is not data, and the log says how old it was', () => {
  for (const iso of ['2026-07-24T11:04:51Z', '2026-06-01T08:52:28Z']) {
    const r = classifyReply(200, copyAsOf(iso), AT);
    assert.strictEqual(r.ok, false, iso + ' would put old lines on the map');
    assert.strictEqual(r.transient, true, 'another mirror may be up to date, so it is tried next');
    assert.ok(r.reason.includes(iso.slice(0, 10)), r.reason);
  }
});

test('v6112: a copy minutes or a day behind is fine; the limit is shorter than the weekly jobs, so a refresh cannot go backwards', () => {
  assert.strictEqual(classifyReply(200, copyAsOf('2026-12-21T13:19:29Z'), AT).ok, true);
  assert.strictEqual(classifyReply(200, copyAsOf('2026-12-20T13:30:00Z'), AT).ok, true);
  assert.ok(MAX_COPY_AGE_DAYS >= 1 && MAX_COPY_AGE_DAYS < 7, 'limit: ' + MAX_COPY_AGE_DAYS);
  const edge = d => new Date(AT - d * 864e5).toISOString();
  assert.strictEqual(classifyReply(200, copyAsOf(edge(MAX_COPY_AGE_DAYS - 0.01)), AT).ok, true);
  assert.strictEqual(classifyReply(200, copyAsOf(edge(MAX_COPY_AGE_DAYS + 0.01)), AT).ok, false);
});

test('v6112: an answer that does not say how old it is cannot be trusted either', () => {
  for (const body of ['{"elements":[]}', copyAsOf(''), copyAsOf('soon')]) {
    const r = classifyReply(200, body, AT);
    assert.strictEqual(r.ok, false, body); assert.strictEqual(r.transient, true); assert.ok(/how old/.test(r.reason), r.reason);
  }
});

test('v6112: askOverpass passes over an old copy and takes the up-to-date one', async () => {
  const seen = [], log = [], now = () => AT;
  const j = await askOverpass('q', { now, sleep: noSleep, log: m => log.push(m),
    post: async m => { seen.push(m.host); return { status: 200, body: copyAsOf(seen.length < 3 ? '2026-07-24T11:04:51Z' : '2026-12-21T13:29:00Z') }; } });
  assert.strictEqual(j.osm3s.timestamp_osm_base, '2026-12-21T13:29:00Z');
  assert.strictEqual(seen.length, 3);
  assert.ok(/2026-07-24/.test(log[0]), log[0]);
});

test('v6112: when only old copies answer, the run ends as "out of reach": nothing is written, nothing emails', async () => {
  await assert.rejects(askOverpass('q', { now: () => AT, rounds: 2, sleep: noSleep, post: async () => ({ status: 200, body: copyAsOf('2026-07-24T11:04:51Z') }) }),
    e => isOutOfReach(e) && /2026-07-24/.test(e.message));
});

test('v6112: the Vision, places and all-provinces jobs read Overpass through the client that checks the age of the copy, and the two weekly warnings say so', () => {
  const read = f => fs.readFileSync(path.join(DIR, f), 'utf8');
  for (const f of ['fetch-planned.cjs', 'fetch-places.cjs']) assert.match(read(f), /askOverpass\(/, f);
  assert.match(read('fetch-osm-transit.cjs'), /classifyReply\(status, body\)/);
  for (const y of ['planned.yml', 'osm-transit.yml']) assert.match(read('../.github/workflows/' + y), /::warning[^\n]*old cop/, y);
});

test('v6112: the planned lines on the map are not from an old copy (each city within 60 days of the newest)', () => {
  const P = JSON.parse(H.read('transit_data/planned-lines.json')), newest = Date.parse(P.osmBase), old = [];
  for (const c in P.cities) for (const l of P.cities[c]) if (l.geometry && l.geometry.osmBase && !l.geometry.kept && newest - Date.parse(l.geometry.osmBase) > 60 * 864e5) old.push(c + ' ' + l.id + ' ' + l.geometry.osmBase.slice(0, 10));
  assert.deepStrictEqual(old, []);
});

/* ---- asking, with retries across mirrors ------------------------------------------------------------------------ */

test('overpass: a busy first mirror is followed by the next one, and the answer is returned', async () => {
  const seen = [], log = [];
  const j = await askOverpass('q', { post: async m => { seen.push(m.host); return seen.length === 1 ? { status: 200, body: XML_ERROR } : { status: 200, body: OK_JSON }; },
                                     sleep: noSleep, log: m => log.push(m) });
  assert.strictEqual(j.elements.length, 1);
  assert.deepStrictEqual(seen, ['overpass-api.de', 'overpass.kumi.systems']);
  assert.ok(/overpass-api\.de/.test(log[0]) && /too busy/.test(log[0]), 'each failed try should be logged with its mirror and cause: ' + log[0]);
});

test('overpass: when every mirror stays busy through every round, the error is "out of reach", after rounds x mirrors tries with waits between rounds', async () => {
  let calls = 0; const waits = [];
  await assert.rejects(
    askOverpass('q', { rounds: 3, waits: [0, 30000, 90000], post: async () => { calls++; return { status: 200, body: XML_ERROR }; },
                       sleep: async ms => { waits.push(ms); } }),
    e => isOutOfReach(e) && /too busy/.test(e.message));
  assert.strictEqual(calls, 9, 'three rounds over three mirrors');
  assert.ok(waits.includes(30000) && waits.includes(90000), 'the rounds should back off: ' + waits);
});

test('overpass: a network error or a stalled connection counts as out of reach too', async () => {
  const e = new Error('connect ETIMEDOUT'); e.code = 'ETIMEDOUT';
  await assert.rejects(askOverpass('q', { rounds: 1, post: async () => { throw e; }, sleep: noSleep }), isOutOfReach);
});

test('overpass: a broken query fails at once and is NOT out of reach', async () => {
  let calls = 0;
  await assert.rejects(
    askOverpass('q', { post: async () => { calls++; return { status: 400, body: '<p><strong>Error</strong>: parse error</p>' }; }, sleep: noSleep }),
    e => !isOutOfReach(e) && /HTTP 400/.test(e.message));
  assert.strictEqual(calls, 1, 'a query the server cannot parse should not be sent to every mirror nine times');
});

test('overpass: past the time budget nothing more is asked, and the run ends as out of reach', async () => {
  let calls = 0;
  await assert.rejects(askOverpass('q', { deadline: 1000, now: () => 2000, post: async () => { calls++; return { status: 200, body: OK_JSON }; }, sleep: noSleep }),
    e => isOutOfReach(e) && /time budget/.test(e.message));
  assert.strictEqual(calls, 0);
});

/* ---- the exit code ---------------------------------------------------------------------------------------------- */

test('exit code: 0 when nothing failed, 2 when every failure is "out of reach", 1 when any failure is genuine', () => {
  assert.strictEqual(exitCodeFor([]), 0);
  assert.strictEqual(exitCodeFor([outOfReach('ankara: busy'), outOfReach('antalya: busy')]), 2);
  assert.strictEqual(exitCodeFor([outOfReach('ankara: busy'), new Error('unknown city: x')]), 1,
    'a genuine failure next to a busy server must still fail the job');
  assert.strictEqual(exitCodeFor([new TypeError('x is not a function')]), 1);
});

test('netReason names the cause hidden inside "fetch failed"', () => {
  const e = new TypeError('fetch failed'); e.cause = { code: 'UND_ERR_CONNECT_TIMEOUT', message: 'Connect Timeout Error' };
  assert.ok(/UND_ERR_CONNECT_TIMEOUT/.test(netReason(e)), netReason(e));
});

test('withRetry: retries a transient failure with its waits, stops on a genuine one', async () => {
  let n = 0; const waits = [];
  const v = await withRetry(async () => { if (++n < 3) throw outOfReach('busy'); return 'ok'; }, { attempts: 3, waits: [0, 5, 7], sleep: async ms => waits.push(ms) });
  assert.strictEqual(v, 'ok');
  assert.deepStrictEqual(waits, [5, 7]);
  n = 0;
  await assert.rejects(withRetry(async () => { n++; throw new Error('bug'); }, { attempts: 3, sleep: noSleep }), /bug/);
  assert.strictEqual(n, 1, 'a genuine failure is not retried');
  n = 0;
  await assert.rejects(withRetry(async () => { n++; throw outOfReach('down'); }, { attempts: 3, sleep: noSleep }), isOutOfReach);
  assert.strictEqual(n, 3);
});

/* ---- bus GTFS ---------------------------------------------------------------------------------------------------- */

test('gtfs: a connect timeout, a reset or a 5xx is the source out of reach', () => {
  const t = new TypeError('fetch failed'); t.cause = { code: 'UND_ERR_CONNECT_TIMEOUT' };
  assert.strictEqual(gtfs.classifyDownload({ error: t }).transient, true);
  const r = new Error('socket hang up'); r.code = 'ECONNRESET';
  assert.strictEqual(gtfs.classifyDownload({ error: r }).transient, true);
  assert.strictEqual(gtfs.classifyDownload({ status: 503, body: Buffer.from('') }).transient, true);
  assert.strictEqual(gtfs.classifyDownload({ status: 429, body: Buffer.from('') }).transient, true);
});

test('gtfs: an HTML page where a CSV or a zip should be (a block or maintenance page) is out of reach, never parsed as data', () => {
  const html = Buffer.from('<html><head><title>Request Rejected</title></head><body>The requested URL was rejected.</body></html>');
  const c = gtfs.classifyDownload({ status: 200, body: html, kind: 'csv' });
  assert.strictEqual(c.ok, false); assert.strictEqual(c.transient, true);
  const z = gtfs.classifyDownload({ status: 200, body: html, kind: 'zip' });
  assert.strictEqual(z.ok, false); assert.strictEqual(z.transient, true);
});

test('gtfs: a 404 (the dataset moved) or a 200 zip that is not a zip is a genuine failure', () => {
  const nf = gtfs.classifyDownload({ status: 404, body: Buffer.from('not found') });
  assert.strictEqual(nf.ok, false); assert.strictEqual(nf.transient, false);
  const junk = gtfs.classifyDownload({ status: 200, body: Buffer.from('garbage bytes'), kind: 'zip' });
  assert.strictEqual(junk.ok, false); assert.strictEqual(junk.transient, false);
  assert.strictEqual(gtfs.classifyDownload({ status: 200, body: Buffer.from('PK\x03\x04rest'), kind: 'zip' }).ok, true);
  assert.strictEqual(gtfs.classifyDownload({ status: 200, body: Buffer.from('route_id;route_short_name\n1;500T\n'), kind: 'csv' }).ok, true);
});

test('gtfs: a feed that suddenly has far fewer routes is refused, so good files are never overwritten with partial ones', () => {
  assert.strictEqual(gtfs.shrinkRefusal(0, 10), null, 'no file yet: anything is an improvement');
  assert.strictEqual(gtfs.shrinkRefusal(1000, 950), null);
  assert.ok(/1000/.test(gtfs.shrinkRefusal(1000, 400)), 'losing more than half the routes must be refused');
  assert.ok(gtfs.shrinkRefusal(1000, 0));
});

test('gtfs: a CSV missing the columns the build reads is a genuine failure (the format changed)', () => {
  assert.throws(() => gtfs.requireColumns({ idx: { foo: 0 } }, ['route_id'], 'routes.csv'), e => !isOutOfReach(e) && /routes\.csv.*route_id/.test(e.message));
  assert.doesNotThrow(() => gtfs.requireColumns({ idx: { route_id: 0 } }, ['route_id'], 'routes.csv'));
});

/* ---- the scripts use all this ---------------------------------------------------------------------------------- */

test('the Overpass fetchers ask through the shared client and exit with exitCodeFor', () => {
  for (const f of ['fetch-planned.cjs', 'fetch-places.cjs']) {
    const src = fs.readFileSync(path.join(DIR, f), 'utf8');
    assert.ok(/require\('\.\/overpass\.cjs'\)/.test(src), f + ' does not use the shared Overpass client');
    assert.ok(/exitCodeFor\(/.test(src), f + ' does not decide its exit code with exitCodeFor');
    assert.ok(!/process\.exit\(1\)/.test(src), f + ' still exits 1 for every failure, busy server or not');
  }
});

/* ---- the workflows: exit 2 is a warning and a quiet stop; any other code still fails -------------------------- */

const WF = name => fs.readFileSync(path.join(DIR, '..', '.github', 'workflows', name), 'utf8');
function stepText(wf, name) {
  const a = wf.indexOf('- name: ' + name);
  assert.ok(a > 0, 'no step named ' + name);
  const b = wf.indexOf('\n      - ', a + 1);
  return wf.slice(a, b < 0 ? undefined : b).split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
}

for (const [file, fetchStep, script, later] of [
  ['planned.yml', 'Fetch planned and under-construction lines from OpenStreetMap', 'fetch-planned.cjs',
   ['Fetch Metro İstanbul project facts', 'Merge registry + facts + OpenStreetMap', 'Report what needs a human', 'Rebuild the site', 'Verify the rebuilt artifact', 'Commit if changed', 'Publish to Pages']],
  ['places.yml', 'Fetch places from OpenStreetMap', 'fetch-places.cjs',
   ['Process', 'Rebuild the site', 'Verify the rebuilt artifact', 'Commit if changed', 'Publish to Pages']],
  ['bus-gtfs.yml', 'Build routes + schedules from İETT GTFS', 'fetch-bus-gtfs.cjs',
   ['Rebuild site', 'Verify the rebuilt artifact', 'Commit if changed', 'Publish to Pages']],
]) {
  test(file + ': the source out of reach (exit 2) is a warning and a quiet stop, any other failure still fails', () => {
    const wf = WF(file);
    const step = stepText(wf, fetchStep);
    assert.ok(/id: fetch/.test(step), 'the fetch step needs an id the later steps can read');
    assert.ok(/set \+e/.test(step) && new RegExp('node [^\\n]*transit_data/' + script.replace('.', '\\.')).test(step), 'the step must catch the script\'s exit code');
    assert.ok(/if \[ "\$code" -eq 2 \][\s\S]*::warning[\s\S]*reached=false[\s\S]*exit 0/.test(step), 'exit 2 must become a warning and a quiet stop');
    assert.ok(/exit "\$code"\s*$/.test(step.trim()), 'any other exit code must still fail the job');
    for (const name of later) {
      const s = stepText(wf, name);
      assert.ok(/steps\.fetch\.outputs\.reached != 'false'/.test(s.split('\n').slice(0, 4).join('\n')), file + ': "' + name + '" must be skipped when nothing was fetched');
    }
  });
}

/* ---- Pages: one transient "no artifacts named github-pages" must not fail the deploy --------------------------- */

test('pages.yml: a failed deploy is tried once more after a pause, and a second failure still fails the job', () => {
  const wf = WF('pages.yml');
  const first = stepText(wf, 'Deploy to GitHub Pages');
  assert.ok(/id: deployment\b/.test(first) && /continue-on-error: true/.test(first) && /actions\/deploy-pages@[0-9a-f]{40}/.test(first),
    'the first deploy must be allowed to fail (and stay SHA-pinned)');
  const wait = stepText(wf, 'Wait before retrying the deploy');
  assert.ok(/if: steps\.deployment\.outcome == 'failure'/.test(wait) && /sleep \d+/.test(wait));
  const second = stepText(wf, 'Deploy to GitHub Pages (retry)');
  assert.ok(/id: deployment_retry/.test(second) && /if: steps\.deployment\.outcome == 'failure'/.test(second), 'the retry must run only when the first try failed');
  assert.ok(!/continue-on-error/.test(second), 'the retry must NOT be allowed to fail quietly: two failures in a row are worth an email');
  assert.strictEqual(first.match(/deploy-pages@([0-9a-f]{40})/)[1], second.match(/deploy-pages@([0-9a-f]{40})/)[1], 'both tries must use the same pinned action');
  assert.ok(/url: \$\{\{ steps\.deployment\.outputs\.page_url \|\| steps\.deployment_retry\.outputs\.page_url \}\}/.test(wf), 'the environment URL should come from whichever try succeeded');
});
