'use strict';
/* Route planner B, task 7 prep: robustness of the benchmark runner (no browser, no phone is ever touched here). */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { spawnSync, spawn } = require('child_process');
const { adbMissingMessage, openNewTab, closeDeviceTab, edgeReady, closeEdge } = require('../testkit/route-bench.cjs');

const RUNNER = path.resolve(__dirname, '..', 'testkit', 'route-bench.cjs');

test('runner: adbMissingMessage is null when adb exists and names the path and ADB when it does not', () => {
  assert.strictEqual(adbMissingMessage('C:\\x\\adb.exe', () => true), null);
  const m = adbMissingMessage('C:\\nowhere\\adb.exe', () => false);
  assert.ok(m.includes('C:\\nowhere\\adb.exe'), 'names the path it tried');
  assert.ok(m.includes('ADB'), 'names the environment variable');
});

test('runner: --device a02 with a missing adb refuses cleanly (non-zero exit, message, no stack, no phone)', () => {
  const bogus = path.join(__dirname, 'definitely-not-here', 'adb.exe');
  const r = spawnSync(process.execPath, [RUNNER, '--device', 'a02'], { encoding: 'utf8', env: { ...process.env, ADB: bogus }, timeout: 20000 });
  assert.notStrictEqual(r.status, 0);
  assert.ok(r.stderr.includes(bogus), 'message names the path tried');
  assert.ok(/ADB/.test(r.stderr), 'message names the ADB variable');
  assert.ok(!/route-bench failed|ENOENT|\n\s+at /.test(r.stderr), 'a refusal, not a stack dump');
  assert.ok(!/browser:/.test(r.stdout), 'nothing was launched');
});

/* Task 7e: --page benchmarks an older build saved next to index.html (index-<sha>.html), on the same server and data. Only a bare
   file name of that shape that exists in the repo root is accepted: never a path, a URL or any other page. */
test('runner: --page takes index.html or an index-<sha>.html that exists next to it, and nothing else', () => {
  const { parseArgs, pageUrl } = require('../testkit/route-bench.cjs');
  const there = () => true, gone = () => false;
  assert.strictEqual(parseArgs([]).page, 'index.html', 'the default is the current build');
  assert.strictEqual(parseArgs(['--page', 'index-2522967.html'], there).page, 'index-2522967.html');
  assert.strictEqual(pageUrl('index.html'), 'http://localhost:8470/', 'the default page keeps the old address');
  assert.strictEqual(pageUrl('index-2522967.html'), 'http://localhost:8470/index-2522967.html');
  for (const bad of ['../index.html', 'sub/index-2522967.html', 'C:\\x\\index-2522967.html', 'http://evil.example/index.html',
                     'index-ZZZZZZZ.html', 'index-25229.html', 'status.html', 'index-2522967.htm', 'index-2522967.html?x=1'])
    assert.throws(() => parseArgs(['--page', bad], there), /--page/, 'refused: ' + bad);
  assert.throws(() => parseArgs(['--page', 'index-2522967.html'], gone), /not found/, 'a missing side file is refused before any browser');
});

function fakeFetch(statuses, calls) {
  return async (url, init) => {
    calls.push({ url, method: (init && init.method) || 'GET' });
    const status = statuses.shift();
    return { status, ok: status >= 200 && status < 300, json: async () => ({ id: 'tab1', webSocketDebuggerUrl: 'ws://x' }) };
  };
}

test('runner: openNewTab uses PUT first and does not fall back when PUT works', async () => {
  const calls = [];
  const tab = await openNewTab('http://127.0.0.1:9223', 'http://localhost:8470/?city=istanbul', fakeFetch([200], calls));
  assert.strictEqual(tab.id, 'tab1');
  assert.deepStrictEqual(calls.map(c => c.method), ['PUT']);
});

test('runner: openNewTab falls back to GET with the same URL on HTTP 405', async () => {
  const calls = [];
  const tab = await openNewTab('http://127.0.0.1:9223', 'http://localhost:8470/?city=istanbul', fakeFetch([405, 200], calls));
  assert.strictEqual(tab.id, 'tab1');
  assert.deepStrictEqual(calls.map(c => c.method), ['PUT', 'GET']);
  assert.strictEqual(calls[0].url, calls[1].url);
});

test('runner: openNewTab does not mask other failures, and a failing GET fallback still throws', async () => {
  const noCdp = async () => { throw new Error('cdp refused'); };
  await assert.rejects(openNewTab('http://b', 'u', fakeFetch([500], []), noCdp), /HTTP 500.*cdp refused/);
  await assert.rejects(openNewTab('http://b', 'u', fakeFetch([405, 405], []), noCdp), /HTTP 405/);
});

/* routes-by-URL fetch stub for the Target.createTarget fallback */
function routedFetch(newStatus, calls, listBodies) {
  return async (url, init) => {
    const method = (init && init.method) || 'GET';
    calls.push({ url, method });
    if (url.includes('/json/new')) return { status: newStatus, ok: newStatus < 300, json: async () => ({ id: 'tabPut', webSocketDebuggerUrl: 'ws://put' }) };
    if (url.endsWith('/json/version')) return { status: 200, ok: true, json: async () => ({ webSocketDebuggerUrl: 'ws://127.0.0.1:9223/devtools/browser' }) };
    if (url.endsWith('/json/list')) return { status: 200, ok: true, json: async () => (listBodies.length > 1 ? listBodies.shift() : listBodies[0]) };
    return { status: 404, ok: false, json: async () => ({}) };
  };
}

test('runner: a 500 from /json/new falls back to Target.createTarget and takes the page socket from /json/list by id', async () => {
  const calls = [], cdpCalls = [];
  const cdp = async (ws, method, params) => { cdpCalls.push({ ws, method, params }); return { targetId: 'T42' }; };
  const list = [[{ id: 'other', webSocketDebuggerUrl: 'ws://other' }], [{ id: 'other', webSocketDebuggerUrl: 'ws://other' }, { id: 'T42', webSocketDebuggerUrl: 'ws://127.0.0.1:9223/devtools/page/T42' }]];
  const tab = await openNewTab('http://127.0.0.1:9223', 'http://localhost:8470/?city=istanbul', routedFetch(500, calls, list), cdp, 1);
  assert.strictEqual(tab.id, 'T42');
  assert.strictEqual(tab.webSocketDebuggerUrl, 'ws://127.0.0.1:9223/devtools/page/T42');
  assert.strictEqual(tab.viaCdp, true);
  assert.strictEqual(tab.browserWs, 'ws://127.0.0.1:9223/devtools/browser');
  assert.deepStrictEqual(cdpCalls, [{ ws: 'ws://127.0.0.1:9223/devtools/browser', method: 'Target.createTarget', params: { url: 'http://localhost:8470/?city=istanbul' } }]);
});

test('runner: a created tab that never appears in /json/list is closed with Target.closeTarget, and the original error text is kept', async () => {
  const calls = [], cdpCalls = [];
  const cdp = async (ws, method, params) => { cdpCalls.push({ method, params }); return method === 'Target.createTarget' ? { targetId: 'T9' } : {}; };
  await assert.rejects(openNewTab('http://127.0.0.1:9223', 'u', routedFetch(500, calls, [[]]), cdp, 0), /HTTP 500.*never appeared/);
  assert.deepStrictEqual(cdpCalls.map(c => c.method), ['Target.createTarget', 'Target.closeTarget']);
  assert.deepStrictEqual(cdpCalls[1].params, { targetId: 'T9' });
});

test('runner: if /json/list throws after the tab was created, it is closed and the error is kept; a failed close is swallowed', async () => {
  const cdpCalls = [];
  const cdp = async (ws, method, params) => { cdpCalls.push({ method, params }); if (method === 'Target.closeTarget') throw new Error('close refused'); return { targetId: 'T7' }; };
  const f = async (url, init) => {
    if (url.includes('/json/new')) return { status: 500, ok: false, json: async () => ({}) };
    if (url.endsWith('/json/version')) return { status: 200, ok: true, json: async () => ({ webSocketDebuggerUrl: 'ws://b' }) };
    throw new Error('list exploded');
  };
  await assert.rejects(openNewTab('http://d', 'u', f, cdp, 0), /HTTP 500.*list exploded/);
  assert.deepStrictEqual(cdpCalls.map(c => c.method), ['Target.createTarget', 'Target.closeTarget']);
});

test('runner: if createTarget itself fails, there is nothing to close', async () => {
  const cdpCalls = [];
  const cdp = async (ws, method) => { cdpCalls.push(method); throw new Error('nope'); };
  await assert.rejects(openNewTab('http://127.0.0.1:9223', 'u', routedFetch(500, [], [[]]), cdp, 0), /HTTP 500.*nope/);
  assert.deepStrictEqual(cdpCalls, ['Target.createTarget']);
});

test('runner: a 200 from /json/new makes no CDP call at all', async () => {
  const calls = []; let cdpUsed = false;
  const tab = await openNewTab('http://127.0.0.1:9223', 'u', routedFetch(200, calls, [[]]), async () => { cdpUsed = true; return {}; });
  assert.strictEqual(tab.id, 'tabPut');
  assert.strictEqual(cdpUsed, false);
  assert.deepStrictEqual(calls.map(c => c.method + ' ' + c.url.replace('http://127.0.0.1:9223', '').split('?')[0]), ['PUT /json/new']);
});

test('runner: closeDeviceTab uses Target.closeTarget for a CDP-made tab and /json/close/<id> otherwise, never Browser.close', async () => {
  const cdpCalls = [], urls = [];
  const cdp = async (ws, method, params) => { cdpCalls.push({ ws, method, params }); return {}; };
  const f = async u => { urls.push(u); return { ok: true }; };
  await closeDeviceTab({ viaCdp: true, browserWs: 'ws://b', tabId: 'T42', base: 'http://d' }, f, cdp);
  assert.deepStrictEqual(cdpCalls, [{ ws: 'ws://b', method: 'Target.closeTarget', params: { targetId: 'T42' } }]);
  assert.deepStrictEqual(urls, []);
  await closeDeviceTab({ viaCdp: false, tabId: 'tabPut', base: 'http://d' }, f, cdp);
  assert.deepStrictEqual(urls, ['http://d/json/close/tabPut']);
  assert.strictEqual(cdpCalls.length, 1);
});

test('runner: a failed start (nothing on the port) skips Browser.close, and the PID report finds the process by its edgecdp- folder', { skip: process.platform !== 'win32' && 'needs Windows PowerShell' }, async () => {
  const name = 'edgecdp-test' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
  const profile = path.join(os.tmpdir(), name);
  fs.mkdirSync(profile);
  /* our own stand-in for a stray Edge: a long-lived node whose command line carries the unique folder name */
  const stub = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)', '--', '--user-data-dir=' + profile], { stdio: 'ignore', windowsHide: true });
  try {
    /* a port nothing listens on */
    const srv = require('net').createServer();
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    await new Promise(r => srv.close(r));
    const h = { kind: 'edge', profile, port, browserWs: null, pageWs: null, pid: stub.pid, version: '' };
    await assert.rejects(edgeReady(h, { portMs: 600 }), /timed out waiting for Edge to open its debugging port/);
    assert.strictEqual(h.browserWs, null, 'never got a socket, so Browser.close cannot be sent');
    const left = await closeEdge(h, { polls: 2, pollMs: 100 });
    assert.deepStrictEqual(left, [stub.pid], 'reports exactly the stub, by PID');
    assert.ok(fs.existsSync(profile), 'the profile is kept while a process still holds it');
    assert.ok(process.kill(stub.pid, 0), 'and nothing was killed');
  } finally {
    try { process.kill(stub.pid); } catch (e) { /* already gone */ }   // exact PID, our own child
    if (stub.exitCode === null && stub.signalCode === null) await new Promise(r => stub.once('exit', r));
    fs.rmSync(profile, { recursive: true, force: true });
  }
});

/* ---- final review #2: the benchmark pins the page's day (spec: "at Monday 08:30 and 14:00"). Without it the app takes the day
   type from today's date, and a Saturday or Sunday run measures weekend service (no rail peak) while calling it the benchmark. */
test('runner: --day defaults to a fixed weekday and takes weekday / sat / sun / a real YYYY-MM-DD date', () => {
  const { parseArgs } = require('../testkit/route-bench.cjs');
  assert.deepStrictEqual(parseArgs([]).day, { asked: 'weekday', date: '2026-11-23', type: 'wd' }, 'the default: Monday 23 Nov 2026, the baseline\'s day');
  assert.deepStrictEqual(parseArgs(['--day', 'weekday']).day, { asked: 'weekday', date: '2026-11-23', type: 'wd' });
  assert.deepStrictEqual(parseArgs(['--day', 'sat']).day, { asked: 'sat', date: '2026-11-28', type: 'sat' });
  assert.deepStrictEqual(parseArgs(['--day', 'sun']).day, { asked: 'sun', date: '2026-11-29', type: 'sun' });
  assert.deepStrictEqual(parseArgs(['--day', '2026-12-04']).day, { asked: '2026-12-04', date: '2026-12-04', type: 'wd' }, 'a Friday');
  assert.deepStrictEqual(parseArgs(['--day', '2026-12-05']).day, { asked: '2026-12-05', date: '2026-12-05', type: 'sat' });
  assert.deepStrictEqual(parseArgs(['--day', '2026-12-06']).day, { asked: '2026-12-06', date: '2026-12-06', type: 'sun' });
  for (const bad of ['monday', '2026-02-30', '2026-13-01', '26-11-23', '2026-11-23T08:30', '', 'today'])
    assert.throws(() => parseArgs(['--day', bad]), /--day/, 'refused: "' + bad + '"');
  assert.throws(() => parseArgs(['--day']), /missing value/);
});

test('runner: the injected clock shows the chosen date at the real time of day, keeps ticking, and leaves other dates alone', () => {
  const vm = require('node:vm');
  const { clockShiftScript } = require('../testkit/route-bench.cjs');
  const src = clockShiftScript('2026-11-23');
  assert.ok(!/performance/.test(src), 'performance.now (the timings) is never touched');
  const ctx = {}; vm.createContext(ctx);
  const real0 = Date.now();
  vm.runInContext(src, ctx);
  const D = ctx.Date, IST = 3 * 3600e3, DAY = 864e5;
  const shifted = new D(), now = D.now(), real1 = Date.now();
  const istDate = x => new Date(x + IST).toISOString().slice(0, 10), tod = x => (x + IST) % DAY;
  assert.strictEqual(istDate(shifted.getTime()), '2026-11-23', 'new Date() is on Monday 23 Nov 2026 in İstanbul: ' + shifted.toISOString());
  assert.strictEqual(istDate(now), '2026-11-23', 'and so is Date.now()');
  assert.ok(Math.abs(tod(now) - tod(real1)) < 5000, 'at the real time of day');
  assert.ok(now >= shifted.getTime() && now - shifted.getTime() < 5000, 'Date.now() and new Date() agree');
  const r = (((now - real1) % DAY) + DAY) % DAY;
  assert.ok(r < 5000 || DAY - r < 5000, 'the shift is whole days');
  const t0 = D.now(); const until = Date.now() + 15; while (Date.now() < until) { /* spin */ }
  assert.ok(D.now() - t0 >= 10, 'the clock keeps ticking');
  assert.strictEqual(new D(0).getTime(), 0, 'an explicit time is not shifted');
  assert.strictEqual(new D(2020, 0, 1, 8, 30).getHours(), 8, 'nor are explicit parts');
  assert.strictEqual(new D('2026-11-29T05:30:00Z').toISOString(), '2026-11-29T05:30:00.000Z', 'nor a parsed string');
  assert.strictEqual(D.UTC(2020, 0, 1), Date.UTC(2020, 0, 1)); assert.strictEqual(D.parse('2020-01-01T00:00:00Z'), Date.UTC(2020, 0, 1));
  assert.ok(new D() instanceof D, 'instanceof still works');
  assert.strictEqual(typeof D(), 'string', 'Date() called plainly still returns a string');
  assert.ok(real0 <= real1);
  assert.throws(() => clockShiftScript('2026-11-31'), /date/, 'only a real date');
});

/* ---- final review #3: the phone's DevTools forward (tcp:9223 -> Chrome) and our reverse (tcp:8470) are removed after every phone
   run, success or failure, so no local process can drive the owner's phone Chrome through 127.0.0.1:9223 afterwards. Only our own
   two are removed: never --remove-all, never a shell/input/am command, never Browser.close. */
function fakeAdb(log, failOn) {
  return (...args) => { log.push('adb ' + args.join(' ')); if (failOn && failOn(args)) throw new Error('adb said no'); return ''; };
}
const SETUP = ['adb reverse tcp:8470 tcp:8470', 'adb forward tcp:9223 localabstract:chrome_devtools_remote'];
const TEARDOWN = ['adb forward --remove tcp:9223', 'adb reverse --remove tcp:8470'];
test('runner: a phone run removes exactly its own adb forward and reverse after it succeeds, after the tab is closed', async () => {
  const { deviceSession } = require('../testkit/route-bench.cjs');
  const log = [], reports = [];
  const out = await deviceSession(fakeAdb(log), async h => { log.push('run ' + h.tabId); return 'done'; },
    { open: async () => { log.push('open'); return { tabId: 'T1' }; }, closeTab: async h => { log.push('close ' + h.tabId); }, report: m => reports.push(m) });
  assert.strictEqual(out, 'done');
  assert.deepStrictEqual(log, [...SETUP, 'open', 'run T1', 'close T1', ...TEARDOWN]);
  assert.deepStrictEqual(reports, []);
  assert.ok(!log.some(l => /remove-all|shell|input|\bam\b/.test(l)), 'nothing else is sent to the phone');
});
test('runner: a phone run that fails still closes its tab and removes its forward and reverse, and the failure is kept', async () => {
  const { deviceSession } = require('../testkit/route-bench.cjs');
  const log = [];
  await assert.rejects(deviceSession(fakeAdb(log), async () => { throw new Error('trip G6 timed out'); },
    { open: async () => ({ tabId: 'T2' }), closeTab: async h => { log.push('close ' + h.tabId); }, report: () => {} }), /trip G6 timed out/);
  assert.deepStrictEqual(log, [...SETUP, 'close T2', ...TEARDOWN]);
  // Chrome not open on the phone: no tab, the forwards still go
  const log2 = [];
  await assert.rejects(deviceSession(fakeAdb(log2), async () => 'never', { open: async () => { throw new Error('no devtools socket'); },
    closeTab: async () => { log2.push('close'); }, report: () => {} }), /no devtools socket/);
  assert.deepStrictEqual(log2, [...SETUP, ...TEARDOWN], 'no tab to close, both removals sent');
  // the forward itself fails: what was tried is still removed
  const log3 = [];
  await assert.rejects(deviceSession(fakeAdb(log3, a => a[0] === 'forward' && a[1] !== '--remove'), async () => 'never',
    { open: async () => ({ tabId: 'x' }), closeTab: async () => {}, report: () => {} }), /adb said no/);
  assert.deepStrictEqual(log3, [...SETUP, ...TEARDOWN]);
});
test('runner: a removal adb refuses is reported with the command to run by hand, never thrown over the run\'s own result', async () => {
  const { deviceSession } = require('../testkit/route-bench.cjs');
  const log = [], reports = [];
  const out = await deviceSession(fakeAdb(log, a => a[1] === '--remove'), async () => 'ok',
    { open: async () => ({ tabId: 'T3' }), closeTab: async () => {}, report: m => reports.push(m) });
  assert.strictEqual(out, 'ok', 'the run still succeeds');
  assert.deepStrictEqual(log.slice(-2), TEARDOWN, 'the second removal is tried after the first fails');
  assert.strictEqual(reports.length, 2);
  assert.ok(/adb forward --remove tcp:9223/.test(reports[0]) && /adb reverse --remove tcp:8470/.test(reports[1]), reports.join(' | '));
  // a failing tab close is reported too, and the removals still follow
  const log2 = [], rep2 = [];
  await deviceSession(fakeAdb(log2), async () => 'ok', { open: async () => ({ tabId: 'T4' }), closeTab: async () => { throw new Error('gone'); }, report: m => rep2.push(m) });
  assert.deepStrictEqual(log2.slice(-2), TEARDOWN);
  assert.ok(rep2.some(m => /close it by hand/i.test(m)), rep2.join(' | '));
});
