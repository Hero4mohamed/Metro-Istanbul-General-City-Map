'use strict';
/* The 20-trip route benchmark runner (route planner B). Run BY HAND, never in CI:
 *   npm run bench:routes -- [--out file] [--times 0830,1400,0200] [--device a02] [--runs 3] [--stage 1|2] [--page index-<sha>.html]
 *                           [--day weekday|sat|sun|YYYY-MM-DD]
 *
 * --day (default weekday = Monday 23 Nov 2026, the baseline's day) pins the page's calendar date: the app takes the day type
 * (weekday rail peak, Saturday / Sunday bus columns) from today's date, so without the pin a weekend run measured weekend service.
 * See clockShiftScript for what else in the page sees the shifted date.
 *
 * --page benchmarks an older build saved next to index.html (git show <sha>:index.html > index-<sha>.html), on the same server
 * and data files, back to back with the current one. Only such a bare file name in the repo root is accepted. Delete it after.
 *
 * It drives the REAL app over the Chrome DevTools Protocol: headless Edge on this laptop (a temp profile whose folder name
 * contains "edgecdp-"), or, with --device a02, the Chrome tab on the phone through adb. No npm dependencies (Node's built-in
 * WebSocket and fetch). Per trip and time it sets "depart at", times routeOptions() (median of --runs), sorts the way the
 * app does, and maps each option to the benchmark shape (see bench-verdict.cjs).
 *
 * Process hygiene (learnt the hard way on this machine): the browser is closed with the CDP Browser.close command, never by
 * killing it; afterwards any process whose command line still contains OUR profile folder name is REPORTED by PID and left alone.
 * On a phone only our own tab is closed (Browser.close would close the owner's Chrome).
 */
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { benchVerdict } = require('./bench-verdict.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const EDGE = process.env.EDGE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ADB = process.env.ADB || 'C:\\Program Files\\Unity\\Hub\\Editor\\6000.6.3f1\\Editor\\Data\\PlaybackEngines\\AndroidPlayer\\SDK\\platform-tools\\adb.exe';
const ORIGIN = 'http://localhost:8470/';
let SITE = ORIGIN;   // the page under test: index.html unless --page names an older build (main() sets it)
const TRIPS = require('../test/fixtures/route-bench-trips.json');

/* ------------------------------------------------------------------ arguments */
const PAGE_RE = /^index(-[0-9a-f]{7,40})?\.html$/;
/* The address of a --page value; index.html keeps the plain origin, as before. */
function pageUrl(page) { return page === 'index.html' ? ORIGIN : ORIGIN + page; }
/* --day: the named days are fixed dates, so two runs of the same name measure the same timetable day. 23 Nov 2026 is the Monday
   the baseline (route-bench-baseline.json) was run on; no Turkish public holiday falls on any of the three (the app has no holiday
   calendar anyway: a holiday would be timed as its weekday). */
const DAY_PRESETS = { weekday: '2026-11-23', sat: '2026-11-28', sun: '2026-11-29' };
/* 'YYYY-MM-DD' -> its day type as the app names them (depDayType: 'wd' | 'sat' | 'sun'), or null for a date that does not exist */
function dateDayType(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  const wd = d.getUTCDay();
  return wd === 6 ? 'sat' : wd === 0 ? 'sun' : 'wd';
}
function parseDay(v) {
  const date = DAY_PRESETS[v] || v, type = dateDayType(date);
  if (!type) throw new Error('--day takes weekday, sat, sun or a real date as YYYY-MM-DD, not "' + v + '"');
  return { asked: v, date, type };
}
/* The script the page runs before its own (Page.addScriptToEvaluateOnNewDocument, on every navigation): `new Date()` and
   `Date.now()` report `date` (İstanbul calendar) at the real time of day, and keep ticking. It is a whole-day offset on the real
   clock, worked out in the page from the browser's own clock (the phone's on --device). İstanbul is UTC+3 all year (no DST since
   2016). Dates built from explicit values are not touched, nor is performance.now, which the timings use.
   What else sees the shifted date during a run: everything in the page that reads the clock. The day type (depDayType) is the
   point. Live notices keep their real fetch time, so with a date in the past (the default, when run after 23 Nov 2026) the
   notices' age (noticeAge) comes out as 0 min = fresh, and the V4.9 closed sections (noticeRoutingNow) route as live; a pinned
   date in the FUTURE can make the notices read stale (noticesStale) and switch that routing off. Which notices are on at all
   (disruptionActive: their `until`) is judged against the shifted date, so with a past date a notice fetched today that ended
   between that date and today still counts as on (a future date drops one that ends before it). A run that crosses İstanbul midnight moves to the next day with the real clock. */
function clockShiftScript(date) {
  if (!dateDayType(date)) throw new Error('clockShiftScript: not a real date "' + date + '"');
  const [y, m, d] = date.split('-').map(Number);
  return '(function(){ var R = Date, IST = 3 * 3600e3, DAY = 864e5, T = ' + Date.UTC(y, m - 1, d) + ';\n'
    + '  var off = T - Math.floor((R.now() + IST) / DAY) * DAY;\n'
    + '  function D(a, b, c, d, e, f, g){\n'
    + '    if (!new.target) return new D().toString();\n'
    + '    var n = arguments.length;\n'
    + '    if (n === 0) return new R(R.now() + off);\n'
    + '    return n === 1 ? new R(a) : new R(a, b, n > 2 ? c : 1, n > 3 ? d : 0, n > 4 ? e : 0, n > 5 ? f : 0, n > 6 ? g : 0);\n'
    + '  }\n'
    + '  D.prototype = R.prototype; D.now = function(){ return R.now() + off; }; D.UTC = R.UTC; D.parse = R.parse;\n'
    + "  try { Object.defineProperty(D, 'name', { value: 'Date' }); } catch (e) {}\n"
    + '  globalThis.Date = D;\n'
    + '})();';
}
function parseArgs(argv, exists = p => fs.existsSync(p)) {
  const a = { out: null, times: ['0830'], device: null, runs: 3, stage: 1, page: 'index.html', day: parseDay('weekday') };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => { if (i + 1 >= argv.length) throw new Error('missing value for ' + k); return argv[++i]; };
    if (k === '--out') a.out = v();
    else if (k === '--times') a.times = v().split(',').map(s => s.trim()).filter(Boolean);
    else if (k === '--device') a.device = v();
    else if (k === '--runs') a.runs = Math.max(1, parseInt(v(), 10) || 1);
    else if (k === '--stage') a.stage = parseInt(v(), 10) === 2 ? 2 : 1;
    else if (k === '--page') a.page = v();
    else if (k === '--day') a.day = parseDay(v());
    else throw new Error('unknown argument ' + k);
  }
  for (const t of a.times) if (!/^\d{4}$/.test(t) || +t.slice(0, 2) > 23 || +t.slice(2) > 59) throw new Error('bad time "' + t + '" (use HHMM, e.g. 0830)');
  if (a.device && a.device !== 'a02') throw new Error('--device only knows "a02"');
  if (!PAGE_RE.test(a.page)) throw new Error('--page takes index.html or index-<sha>.html (a bare file name next to index.html), not "' + a.page + '"');
  if (!exists(path.join(ROOT, a.page))) throw new Error('--page ' + a.page + ' not found next to index.html (git show <sha>:index.html > ' + a.page + ')');
  return a;
}
const minOfDay = t => +t.slice(0, 2) * 60 + +t.slice(2);

/* ------------------------------------------------------------------ minimal CDP client */
class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.listeners = []; }
  open(timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const ws = this.ws = new WebSocket(this.url);
      const timer = setTimeout(() => { try { ws.close(); } catch (e) { /* never opened */ } reject(new Error('websocket connect timeout: ' + this.url)); }, timeoutMs);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(this); });
      ws.addEventListener('error', e => { clearTimeout(timer); reject(new Error('websocket error ' + (e.message || ''))); });
      ws.addEventListener('message', ev => {
        const m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
        if (m.id && this.pending.has(m.id)) {
          const p = this.pending.get(m.id); this.pending.delete(m.id);
          m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
        } else if (m.method) this.listeners.forEach(l => l(m));
      });
      ws.addEventListener('close', () => { for (const p of this.pending.values()) p.reject(new Error('socket closed')); this.pending.clear(); });
    });
  }
  send(method, params = {}, timeoutMs = 180000) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, timeoutMs);
      this.pending.set(id, { resolve: r => { clearTimeout(timer); resolve(r); }, reject: e => { clearTimeout(timer); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  once(method, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.listeners = this.listeners.filter(l => l !== h); reject(new Error('timeout waiting for ' + method)); }, timeoutMs);
      const h = m => { if (m.method === method) { clearTimeout(timer); this.listeners = this.listeners.filter(l => l !== h); resolve(m.params); } };
      this.listeners.push(h);
    });
  }
  async eval(expr, timeoutMs) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, timeoutMs);
    if (r.exceptionDetails) throw new Error('page error: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch (e) { /* already closed */ } }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
async function getJson(url, init) { const r = await fetch(url, init); if (!r.ok) throw new Error(url + ' -> HTTP ' + r.status); return r.json(); }

/* ------------------------------------------------------------------ the part that runs INSIDE the page */
/* Serialised with Function.toString and evaluated in the app's own global scope, so routeOptions, setPlanWhen, currentOpts,
   sortOptsByPref, nodeMeta, G, waitAt, lineByRef and metersBetween are the app's real ones. It reproduces the way the
   baseline document was produced; nothing here changes the engine. */
async function pageMeasure(arg) {
  await Promise.race([busDataPromise, new Promise(r => setTimeout(r, 30000))]);
  setPlanWhen('depart', arg.min);
  const o = { lat: arg.from[0], lng: arg.from[1], name: 'A' }, d = { lat: arg.to[0], lng: arg.to[1], name: 'B' };
  const ms = []; let first = null;
  for (let r = 0; r < arg.runs; r++) {
    const t = performance.now();
    const opts = routeOptions(o, d, 4);
    ms.push(performance.now() - t);
    if (r === 0) first = opts;       // later runs only time; the first run's options are the ones reported
  }
  currentOpts = first; sortOptsByPref();
  const round1 = x => Math.round(x * 10) / 10;
  const warnings = [];
  const options = currentOpts.map((x, oi) => {
    const it = x.it, res = x.res;
    const walkMin = it.steps.filter(s => s.type === 'walk').reduce((a, s) => a + (s.mins || 0), 0);
    const rides = it.steps.filter(s => s.type === 'ride');
    /* the walk card (route planner B task 5): no station, no ride legs */
    if (!res.path || !res.path.length)
      return { door: round1(it.doorTotal != null ? it.doorTotal : it.total), changes: 0, walkMin: round1(walkMin), walkOnly: true, legs: [], card: null, also: [], or: [] };
    /* per-leg wait and ride minutes: the same re-sum routeXY does, on the engine's REAL clock (route planner B task 4): the
       clock starts with the walk to the first stop and its station access minutes (res.accessMin[0]), a change edge is timed
       by edgeMin (changeMin at the rider's pace), and every wait is read when you reach that boarding stop. The access walk
       and access minutes at the far end come last. An older build (no edgeMin, no accessMin) is re-summed the old way. */
    const p = res.path.map(k => nodeMeta[k]);
    const acc = res.accessMin || [0, 0];
    const timed = typeof edgeMin === 'function';
    let real = res.oWalk + acc[0] + (timed ? 0 : res.dWalk), wait = 0;
    const segs = [];
    let cur = { i: 0, wait: waitAt(p[0].ref, p[0].kind === 'bus', res.startMin + res.oWalk + acc[0], p[0].refId), ride: 0, from: 0, to: 0 };
    wait += cur.wait;
    for (let n = 1; n < p.length; n++) {
      const a = res.path[n - 1], b = res.path[n];
      let w = Infinity;
      for (const e of (G[a] || [])) if (e.to === b) { const x = timed ? edgeMin(e, p[n - 1], p[n]) : e.w; if (x < w) w = x; }
      /* no edge: a gap where the short-bus rule (task 5) walked a hop between two legs: one change on foot between the stops */
      if (w === Infinity) w = (timed && typeof changeMin === 'function')
        ? changeMin(p[n - 1].name, p[n - 1].kind, p[n - 1].ref, p[n].name, p[n].kind, p[n].ref, metersBetween([p[n - 1].lat, p[n - 1].lng], [p[n].lat, p[n].lng]), WALK)
        : 0;
      real += w;
      if (p[n].ref !== p[n - 1].ref) {
        segs.push(cur);
        const wt = waitAt(p[n].ref, p[n].kind === 'bus', res.startMin + real + wait, p[n].refId);
        wait += wt;
        cur = { i: n, wait: wt, ride: 0, from: n, to: n };
      } else { cur.ride += w; cur.to = n; }
    }
    segs.push(cur);
    if (timed) {
      real += acc[1] + res.dWalk;
      if (Math.abs(real - res.total) > 0.05) warnings.push('option ' + oi + ': moving-time re-sum ' + round1(real) + ' vs engine ' + round1(res.total));
    }
    /* buildItinerary keeps a leg when it spans 2+ nodes, or when it is the very first one */
    const kept = segs.filter((s, si) => s.to > s.from || si === 0);
    if (kept.length !== rides.length) warnings.push('option ' + oi + ': ' + kept.length + ' timed legs vs ' + rides.length + ' rides');
    if (Math.abs(wait - (res.waitTotal || 0)) > 0.05) warnings.push('option ' + oi + ': wait re-sum ' + round1(wait) + ' vs engine ' + round1(res.waitTotal || 0));
    const legs = rides.map((s, li) => {
      const t = kept[li] || { wait: 0, ride: 0 };
      const ln = lineByRef[s.ref];
      return { ref: s.ref, bus: !!s.bus, mode: s.bus ? 'bus' : ((ln && ln.kind) || 'rail'), stops: s.stops,
               fromLat: s.fromLat, fromLng: s.fromLng, toLat: s.toLat, toLng: s.toLng,
               waitMin: round1(t.wait), rideMin: round1(t.ride),
               metres: Math.round(metersBetween([s.fromLat, s.fromLng], [s.toLat, s.toLng])) };
    });
    const also = [...new Set(rides.flatMap(s => s.siblings || []))];
    return { door: round1(it.doorTotal != null ? it.doorTotal : it.total), changes: it.transfers, walkMin: round1(walkMin), walkOnly: !legs.length, legs, card: null, also, or: (it.also || []).slice() };
  });
  return { ms, options, warnings };
}

/* ------------------------------------------------------------------ launching */
async function waitFor(fn, what, timeoutMs) {
  const end = Date.now() + timeoutMs; let last;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { last = e; } await sleep(250); }
  throw new Error('timed out waiting for ' + what + (last ? ' (' + last.message + ')' : ''));
}

/* Step 1 of two: spawn only. The handle exists (profile folder, port, pid) the moment the process does, so main() can put it
   under its try/finally BEFORE any wait that could time out. Step 2 (edgeReady) waits for the debugging port. */
async function spawnEdge() {
  if (!fs.existsSync(EDGE)) throw new Error('Edge not found at ' + EDGE + ' (set EDGE to override)');
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'edgecdp-'));
  const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + port, '--remote-allow-origins=*', '--user-data-dir=' + profile,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', 'about:blank'],
    { stdio: 'ignore', windowsHide: true });
  child.unref();
  return { kind: 'edge', profile, port, browserWs: null, pageWs: null, pid: child.pid, version: '' };
}

async function edgeReady(h, t = {}) {
  const base = 'http://127.0.0.1:' + h.port;
  const ver = await waitFor(() => getJson(base + '/json/version'), 'Edge to open its debugging port', t.portMs || 30000);
  h.browserWs = ver.webSocketDebuggerUrl; h.version = ver.Browser;
  const page = await waitFor(async () => (await getJson(base + '/json/list')).find(t => t.type === 'page'), 'an Edge page target', t.pageMs || 15000);
  h.pageWs = page.webSocketDebuggerUrl;
  return h;
}

/* Pure: the refusal text when adb is not where we look, or null when it is there. `exists` is injectable for tests. */
function adbMissingMessage(adbPath, exists = fs.existsSync) {
  if (exists(adbPath)) return null;
  return 'adb not found at ' + adbPath + '.\nSet the ADB environment variable to the full path of adb.exe (Android platform-tools) and run again. Nothing was sent to the phone.';
}

/* Pure-ish: open a new tab on the phone's Chrome. Newer Chrome wants PUT on /json/new, older builds only answered GET; the
   phone's build is untested, so a 405 on PUT falls back to the same URL with GET. Any other failure is an error. */
async function openNewTab(base, url, fetchImpl = fetch, cdp = browserCdp, pollMs = 250) {
  const target = base + '/json/new?' + url;
  let r = await fetchImpl(target, { method: 'PUT' });
  if (r.status === 405) r = await fetchImpl(target);
  if (r.ok) return r.json();
  const refusal = target + ' -> HTTP ' + r.status;
  /* Chrome 158 on the phone answers 500 "Could not create new page" to /json/new for every URL, but the browser-level
     Target.createTarget works. Fallback: create the tab that way, then find its page socket in /json/list by id. Nothing else is sent. */
  let ver = null, id = null;
  try {
    ver = await (await fetchImpl(base + '/json/version')).json();
    if (!ver || !ver.webSocketDebuggerUrl) throw new Error('no browser websocket in /json/version');
    const made = await cdp(ver.webSocketDebuggerUrl, 'Target.createTarget', { url });
    id = made && made.targetId;
    if (!id) throw new Error('Target.createTarget returned no targetId');
    for (let i = 0; i < 40; i++) {
      const list = await (await fetchImpl(base + '/json/list')).json();
      const t = (list || []).find(x => x.id === id && x.webSocketDebuggerUrl);
      if (t) return { id, webSocketDebuggerUrl: t.webSocketDebuggerUrl, viaCdp: true, browserWs: ver.webSocketDebuggerUrl };
      await sleep(pollMs);
    }
    throw new Error('new tab ' + id + ' never appeared in /json/list');
  } catch (e) {
    /* we may have created a tab the caller will never hear about: close exactly that one, best effort */
    if (id && ver && ver.webSocketDebuggerUrl) { try { await cdp(ver.webSocketDebuggerUrl, 'Target.closeTarget', { targetId: id }); } catch (e2) { /* nothing more we can do */ } }
    throw new Error(refusal + '; Target.createTarget fallback failed: ' + e.message);
  }
}

/* One browser-level CDP command over the browser websocket, then the socket is closed. Never Browser.close. */
async function browserCdp(browserWs, method, params) {
  const b = await new CDP(browserWs).open();
  try { return await b.send(method, params, 15000); } finally { b.close(); }
}

/* Close exactly OUR tab: Target.closeTarget when we made it that way, else /json/close/<id>. */
async function closeDeviceTab(h, fetchImpl = fetch, cdp = browserCdp) {
  if (h.viaCdp) return cdp(h.browserWs, 'Target.closeTarget', { targetId: h.tabId });
  return fetchImpl(h.base + '/json/close/' + h.tabId);
}

/* The owner's phone is touched only here and only for our own Chrome tab on the site. Not run unless --device a02 is given.
   Called by deviceSession once its adb forward and reverse are up. */
async function openDeviceTab() {
  const base = 'http://127.0.0.1:9223';
  const ver = await waitFor(() => getJson(base + '/json/version'), "the phone's Chrome devtools socket (is Chrome open on the phone?)", 15000);
  const tab = await openNewTab(base, SITE + '?city=istanbul');
  return { kind: 'device', base, tabId: tab.id, pageWs: tab.webSocketDebuggerUrl, version: ver.Browser, viaCdp: !!tab.viaCdp, browserWs: tab.browserWs };
}

/* A whole phone run: our adb reverse (the phone reaches the laptop's server on 8470) and forward (127.0.0.1:9223 reaches the
   phone's Chrome DevTools), our tab, `work(h)`, then - whatever failed - our tab closed and EXACTLY our forward and reverse
   removed. Left open, the forward lets any local process drive the owner's Chrome until adb restarts (final review #3). Never
   --remove-all (the owner's own forwards stay), never shell / input / am, never Browser.close. A removal that fails is reported
   with the command to run by hand, never thrown over the run's own result. `o` = { open, closeTab, report } for tests. */
async function deviceSession(adb, work, o = {}) {
  const open = o.open || openDeviceTab, closeTab = o.closeTab || closeDeviceTab, report = o.report || (m => console.error(m));
  const undo = [];   // pushed BEFORE each set-up call, so one that threw half-way is still undone
  let h = null;
  try {
    undo.unshift(['reverse', '--remove', 'tcp:8470']); adb('reverse', 'tcp:8470', 'tcp:8470');
    undo.unshift(['forward', '--remove', 'tcp:9223']); adb('forward', 'tcp:9223', 'localabstract:chrome_devtools_remote');
    h = await open();
    return await work(h);
  } finally {
    if (h) { try { await closeTab(h); } catch (e) { report('Could not close the benchmark tab on the phone (' + e.message + '). Please close it by hand in Chrome on the phone.'); } }
    for (const args of undo) {
      try { adb(...args); }
      catch (e) { report('Could not remove our adb ' + args[0] + ' (' + e.message + '). Remove it by hand: adb ' + args.join(' ')); }
    }
  }
}

function leftoverProcesses(profileName) {
  /* Our own profile folder name only; the powershell doing the looking is excluded by its PID. Never killed here. */
  const ps = "$me=$PID; Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $me -and $_.CommandLine -like '*" + profileName + "*' } | ForEach-Object { $_.ProcessId }";
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8' });
  return out.split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(Number);
}

async function closeEdge(h, t = {}) {
  /* the websocket URL is unknown if Edge never finished starting; ask the port once, else we can only report */
  if (!h.browserWs) { try { h.browserWs = (await getJson('http://127.0.0.1:' + h.port + '/json/version')).webSocketDebuggerUrl; } catch (e) { /* port never opened */ } }
  try { if (!h.browserWs) throw new Error('no socket'); const b = await new CDP(h.browserWs).open(); await b.send('Browser.close', {}, 10000).catch(() => {}); b.close(); } catch (e) { /* already gone */ }
  const name = path.basename(h.profile);
  let left = [];
  for (let i = 0; i < (t.polls || 20); i++) { await sleep(t.pollMs || 500); left = leftoverProcesses(name); if (!left.length) break; }
  if (!left.length) { try { fs.rmSync(h.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* a locked cache file is harmless */ } }
  return left;
}

/* ------------------------------------------------------------------ formatting */
function legLabel(l) { return (l.bus ? 'b' : '') + l.ref + '(' + l.stops + ')'; }
function optLabel(o) { return Math.round(o.door) + ' x' + o.changes + ' w' + Math.round(o.walkMin) + ' ' + (o.legs.map(legLabel).join('>') || 'walk') + (o.or && o.or.length ? ' or ' + o.or.join(', ') : ''); }
const med = xs => { const s = xs.slice().sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/* ------------------------------------------------------------------ main */
async function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  SITE = pageUrl(args.page);
  /* before anything else, and before the first adb call: a clean refusal if adb is not there */
  if (args.device) { const refusal = adbMissingMessage(ADB); if (refusal) { console.error(refusal); process.exit(2); } }
  try { const r = await fetch(SITE, { signal: AbortSignal.timeout(4000) }); if (!r.ok) throw new Error('HTTP ' + r.status); }
  catch (e) { console.error('The TurkMaps preview does not answer at ' + SITE + ' (' + e.message + ').\nStart the "istanbul-rail" preview (python http.server on port 8470, serving this working tree) and run again.'); process.exit(2); }

  /* Everything that can leave a browser behind is inside the guarded region: the spawn, the waits for its port, the page open. */
  let h = null, page = null, failure = null, pageDay = null;
  const results = []; let leftover = [];
  const measureAll = async () => {
    try {
      console.log('page: ' + SITE + '\nbrowser: ' + h.version + (h.kind === 'edge' ? '  profile ' + path.basename(h.profile) : '  (phone, own tab only)'));
      console.log('day: ' + args.day.asked + ' = ' + args.day.date + ' (' + args.day.type + '), the page clock is shifted to it');
      page = await new CDP(h.pageWs).open();
      await page.send('Page.enable'); await page.send('Runtime.enable');
      /* before any navigation, so every page we load (each city) runs it first; our own tab / our own Edge only */
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: clockShiftScript(args.day.date) });
      let loadedCity = null;
      const startedAll = Date.now();
      for (const trip of TRIPS) {
        if (loadedCity !== trip.city) {
          const loaded = page.once('Page.loadEventFired', 90000);
          await page.send('Page.navigate', { url: SITE + '?city=' + trip.city });
          await loaded.catch(() => {});
          /* the phone reloads another city's data slowly over USB: wait longer, and bound each poll so a hung evaluate during
             the reload cannot eat the whole wait. Laptop defaults unchanged. Page.navigate goes down OUR tab's socket only. */
          const dev = h.kind === 'device';
          await waitFor(() => page.eval('typeof routeOptions === "function" && typeof busDataPromise !== "undefined" && location.search.includes("city=' + trip.city + '")', dev ? 10000 : undefined), 'the app (' + trip.city + ')', dev ? 120000 : 90000);
          loadedCity = trip.city;
          /* the page's own answer: the shifted date, and the day type the app reads from it (an older build may have no depDayType) */
          const seen = await page.eval('({ now: new Date().toISOString(), type: typeof depDayType === "function" ? depDayType(0) : null })');
          const istDate = new Date(Date.parse(seen.now) + 3 * 3600e3).toISOString().slice(0, 10);
          if (istDate !== args.day.date || (seen.type && seen.type !== args.day.type))
            throw new Error('the page clock did not take the --day pin (' + trip.city + '): it reads ' + seen.now + ' / day type ' + seen.type + ', wanted ' + args.day.date + ' / ' + args.day.type);
          if (!pageDay) { pageDay = { now: seen.now, date: istDate, type: seen.type }; console.log('page day: ' + istDate + ' (' + (seen.type || 'no depDayType in this build') + ')  ' + seen.now); }
        }
        const row = { id: trip.id, city: trip.city, name: trip.name, km: trip.km, runs: {} };
        for (const t of args.times) {
          const m = await page.eval('(' + pageMeasure + ')(' + JSON.stringify({ from: trip.from, to: trip.to, min: minOfDay(t), runs: args.runs }) + ')', 240000);
          const entry = { ms: Math.round(med(m.ms)), msAll: m.ms.map(Math.round), options: m.options, metrobusBest: null, warnings: m.warnings };
          const v = benchVerdict(trip, entry.options, args.stage, { metrobusBest: entry.metrobusBest });
          entry.verdict = { stage: args.stage, pass: v.pass, fails: v.fails, flags: v.flags };
          row.runs[t] = entry;
          console.log(trip.id.padEnd(4) + t + '  ' + String(entry.ms).padStart(5) + ' ms  ' + (v.pass ? 'PASS' : 'FAIL ' + v.fails.join(',')) + (v.flags.length ? '  [' + v.flags.join(',') + ']' : ''));
          entry.options.forEach((o, i) => console.log('        ' + (i + 1) + '. ' + optLabel(o)));
          m.warnings.forEach(w => console.log('        ! ' + w));
        }
        results.push(row);
      }
      console.log('\nall trips done in ' + Math.round((Date.now() - startedAll) / 1000) + ' s');
    } finally { if (page) { page.close(); page = null; } }
  };
  try {
    if (args.device) {
      const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8' });
      await deviceSession(adb, async dh => { h = dh; await measureAll(); });   // closes our tab, removes our forward + reverse
    } else { h = await spawnEdge(); await edgeReady(h); await measureAll(); }
  } catch (e) {
    failure = e;
  } finally {
    if (h && h.kind === 'edge') leftover = await closeEdge(h);
  }
  if (failure) {
    if (h && h.kind === 'edge') console.error('Edge profile folder: ' + path.basename(h.profile) + (leftover.length ? '\nLEFTOVER processes with it in their command line (not killed): PID ' + leftover.join(', ') : '\nleftover-process check: none'));
    throw failure;
  }

  /* day: what was asked (--day), and what the page itself read (pageDay). Compare two files only when their day.type agrees:
     a weekday 08:30 is the rail peak, a Saturday/Sunday 08:30 is not. Files from before this pin have no day field: their
     day type was the real date they were run on (route-bench-baseline.json: Monday 23 Nov 2026). */
  const doc = { generated: new Date().toISOString(), page: args.page, stage: args.stage, device: args.device || 'laptop-edge', browser: h.version, times: args.times, runs: args.runs,
                day: { asked: args.day.asked, date: args.day.date, type: args.day.type, page: pageDay }, trips: results };
  if (args.out) { fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true }); fs.writeFileSync(args.out, JSON.stringify(doc, null, 1) + '\n'); console.log('wrote ' + args.out); }

  console.log('\nverdicts (stage ' + args.stage + ')');
  const tally = {};
  for (const r of results) for (const t of args.times) { const v = r.runs[t].verdict; for (const f of v.fails) (tally[f] = tally[f] || []).push(r.id + '@' + t); }
  for (const k of Object.keys(tally)) console.log('  ' + k.padEnd(10) + [...new Set(tally[k])].join(' '));
  if (!Object.keys(tally).length) console.log('  no failures');
  if (h.kind === 'edge') console.log(leftover.length ? 'LEFTOVER processes with ' + path.basename(h.profile) + ' in their command line (not killed): PID ' + leftover.join(', ') : 'leftover-process check: none');
  process.exit(leftover.length ? 3 : 0);
}

if (require.main === module) main().catch(e => { console.error('route-bench failed: ' + (e && e.stack || e)); process.exit(1); });
module.exports = { parseArgs, pageUrl, adbMissingMessage, openNewTab, closeDeviceTab, deviceSession, clockShiftScript, dateDayType, edgeReady, closeEdge, leftoverProcesses,
  /* V6.0: the CDP plumbing, reused by cold-start.cjs (not copied) */
  CDP, spawnEdge, waitFor, getJson, sleep, med, ADB, ROOT, PAGE_RE };
