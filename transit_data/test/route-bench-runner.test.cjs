'use strict';
/* Route planner B, task 7 prep: robustness of the benchmark runner (no browser, no phone is ever touched here). */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawnSync } = require('child_process');
const { adbMissingMessage, openNewTab } = require('../testkit/route-bench.cjs');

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
  await assert.rejects(openNewTab('http://b', 'u', fakeFetch([500], [])), /HTTP 500/);
  await assert.rejects(openNewTab('http://b', 'u', fakeFetch([405, 405], [])), /HTTP 405/);
});
