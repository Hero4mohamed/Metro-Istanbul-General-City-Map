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
