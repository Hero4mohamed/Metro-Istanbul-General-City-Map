'use strict';
/* V6.0 Wave 0 gate: how long the app takes to start, V5.2 against V6.0. Run BY HAND, never in CI:
 *   node transit_data/testkit/cold-start.cjs --page <index.html | index-<sha>.html> --runs N [--device a02] [--city istanbul] [--out file]
 *
 * Wave 0 moved the cities' data out of the page into files a loader fetches before the app runs, so the question is whether a
 * rider waits longer. Each run opens the page in OUR tab and reads three times (ms from navigation start), recorded by a small
 * probe injected before the page's own scripts (Page.addScriptToEvaluateOnNewDocument). The probe is the same for both builds,
 * so the old page needs no mark of its own:
 *   app    - the first moment the app's whole script has run (its global CITY_ID exists; a script runs in one go, so a timer
 *            that sees it fires after the script has finished);
 *   load   - the page's load event;
 *   ready  - the later of the two: when 20-splash.js's whenMapReady runs in both builds (V5.2: at load, the app ran before it;
 *            V6.0: when the app runs, after load);
 *   splash - when the loading screen is told to go (it also waits for the first map tiles, so it carries network noise).
 * cold: our origin's service worker and Cache Storage removed (Storage.clearDataForOrigin, the test origin only) and the HTTP
 *       cache bypassed for our tab (Network.setCacheDisabled). On the phone nothing else of Chrome's is touched.
 * warm: one priming load, then the measured loads with caches and the service worker in place.
 *
 * Process and phone hygiene are route-bench.cjs's (its plumbing is reused, not copied): headless Edge in a temp "edgecdp-" profile
 * closed with Browser.close, or on --device a02 our own Chrome tab, our adb reverse/forward, removed afterwards.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const RB = require('./route-bench.cjs');

const ORIGIN = 'http://localhost:8470';

function parse(argv) {
  const a = { page: 'index.html', runs: 5, device: null, city: 'istanbul', out: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => { const x = argv[++i]; if (x == null) throw new Error(k + ' needs a value'); return x; };
    if (k === '--page') a.page = v();
    else if (k === '--runs') a.runs = Math.max(1, parseInt(v(), 10) || 1);
    else if (k === '--device') a.device = v();
    else if (k === '--city') a.city = v();
    else if (k === '--out') a.out = v();
    else throw new Error('unknown argument ' + k);
  }
  if (!RB.PAGE_RE.test(a.page)) throw new Error('--page takes index.html or index-<sha>.html, not "' + a.page + '"');
  if (!fs.existsSync(path.join(RB.ROOT, a.page))) throw new Error('--page ' + a.page + ' not found next to index.html');
  if (a.device && a.device !== 'a02') throw new Error('--device takes a02');
  if (!/^[a-z]+$/.test(a.city)) throw new Error('--city takes a city id');
  return a;
}

/* runs in the page before its own scripts; the same text for both builds */
const PROBE = '(' + function () {
  const t = window.__cs = {};
  addEventListener('load', function () { t.load = performance.now(); });
  const a = setInterval(function () {
    try { if (typeof CITY_ID !== 'undefined' && CITY_ID) { t.app = performance.now(); clearInterval(a); } } catch (e) { /* not yet */ }
  }, 4);
  const s = setInterval(function () {
    const el = document.getElementById('bootSplash');
    if (t.app && (!el || el.classList.contains('done'))) { t.splash = performance.now(); clearInterval(s); }
  }, 20);
} + ')();';

async function runAll(h, args) {
  const page = await new RB.CDP(h.pageWs).open();
  try {
    await page.send('Page.enable'); await page.send('Runtime.enable'); await page.send('Network.enable');
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE });
    const url = ORIGIN + '/' + (args.page === 'index.html' ? '' : args.page) + '?city=' + args.city;
    const once = async () => {
      const loaded = page.once('Page.loadEventFired', 90000);
      await page.send('Page.navigate', { url });
      await loaded.catch(() => {});
      const r = await RB.waitFor(() => page.eval('window.__cs && window.__cs.app && window.__cs.load ? window.__cs : null', 10000), 'the app to start', 90000);
      const sp = await RB.waitFor(() => page.eval('window.__cs && window.__cs.splash ? window.__cs.splash : null', 10000), 'the loading screen to go', 30000).catch(() => null);
      return { app: Math.round(r.app), load: Math.round(r.load), ready: Math.round(Math.max(r.app, r.load)), splash: sp == null ? null : Math.round(sp) };
    };
    const out = { cold: [], warm: [] };
    for (let i = 0; i < args.runs; i++) {
      await page.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'service_workers,cache_storage' });
      await page.send('Network.setCacheDisabled', { cacheDisabled: true });
      out.cold.push(await once());
      console.log('cold ' + (i + 1) + ': ' + JSON.stringify(out.cold[i]));
    }
    await page.send('Network.setCacheDisabled', { cacheDisabled: false });
    await once();                                   // priming: the worker installs and keeps the files
    await RB.sleep(3000);
    await once();                                   // and takes control of the page
    for (let i = 0; i < args.runs; i++) {
      out.warm.push(await once());
      console.log('warm ' + (i + 1) + ': ' + JSON.stringify(out.warm[i]));
    }
    return out;
  } finally { page.close(); }
}

const medianOf = (rows, k) => { const xs = rows.map(r => r[k]).filter(x => x != null); return xs.length ? Math.round(RB.med(xs)) : null; };

async function main() {
  let args;
  try { args = parse(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  try { const r = await fetch(ORIGIN + '/', { signal: AbortSignal.timeout(4000) }); if (!r.ok) throw new Error('HTTP ' + r.status); }
  catch (e) { console.error('Nothing answers at ' + ORIGIN + ' (' + e.message + '). Start the preview server on 8470 and run again.'); process.exit(2); }
  let h = null, res = null, failure = null, leftover = [];
  try {
    if (args.device) {
      const refusal = RB.adbMissingMessage(RB.ADB); if (refusal) { console.error(refusal); process.exit(2); }
      const adb = (...a) => execFileSync(RB.ADB, a, { encoding: 'utf8' });
      await RB.deviceSession(adb, async dh => { h = dh; res = await runAll(h, args); });
    } else { h = await RB.spawnEdge(); await RB.edgeReady(h); res = await runAll(h, args); }
  } catch (e) { failure = e; }
  finally { if (h && h.kind === 'edge') leftover = await RB.closeEdge(h); }
  if (failure) throw failure;
  const summary = {};
  for (const mode of ['cold', 'warm']) summary[mode] = Object.fromEntries(['app', 'load', 'ready', 'splash'].map(k => [k, medianOf(res[mode], k)]));
  const doc = { generated: new Date().toISOString(), page: args.page, device: args.device || 'laptop-edge', browser: h.version, city: args.city, runs: args.runs, median: summary, cold: res.cold, warm: res.warm };
  console.log('median ' + JSON.stringify(summary));
  if (args.out) { fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true }); fs.writeFileSync(args.out, JSON.stringify(doc, null, 1) + '\n'); console.log('wrote ' + args.out); }
  if (h && h.kind === 'edge' && leftover.length) { console.log('LEFTOVER processes (not killed): PID ' + leftover.join(', ')); process.exit(3); }
}

if (require.main === module) main().catch(e => { console.error('cold-start failed: ' + (e && e.stack || e)); process.exit(1); });
module.exports = { parse, PROBE };
