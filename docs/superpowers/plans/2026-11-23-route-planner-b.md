# Route planner overhaul (approach B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Routes a local would take: no 0-stop rides or pointless short bus hops, direct services found, honest door-to-door times, and (stage 2) the fastest AND fewest-changes routes side by side in up to 4 labelled cards.

**Architecture:**
- The rules are pure functions in a new `07b-route-rules.js` (marker block `ROUTERULES-PURE`), unit-tested from the built page.
- The engine in `07-routing.js` and the options/cards in `13-planner.js` call them.
- A headless-Edge benchmark runner drives the real app over 20 fixed trips and judges each one with a pure verdict function.
- Stage 1 (Tasks 1–7) is fixes on today's search. Stage 2 (Tasks 8–10) replaces the 8-search options loop with one search labelled by number of changes, plus a rapid-spine search and the card set, gated on A02 timing.

**Tech Stack:** plain JS (zero dependencies), `node:test`, vm-based tests on the built page, headless Microsoft Edge over CDP (Node's built-in `WebSocket`), adb for the A02.

**Spec:** `docs/superpowers/specs/2026-11-23-route-planner-b-design.md` (read its "Settled after the builder check" section: those calls are binding).

## Global Constraints

- Edit `transit_data/src/*.js` / `transit_data/app.template.html` and run `npm run build`; never hand-edit `index.html`.
- All penalties are **search cost only**. Shown times = real walking + waiting + riding + station access + hub change minutes.
- `WALK_DETOUR = 1.35` on every straight-line walk. Rider pace stays `WALK` (65 / 80 / 100 m/min).
- Change penalties by mode pair: rail/Metrobüs/ferry↔same **+2**, rail↔bus **+4**, bus↔bus **+7** minutes.
- Station access, each way, shown: Marmaray tunnel stations (Kazlıçeşme, Yenikapı, Sirkeci, Üsküdar, Ayrılık Çeşmesi) **4.0**; M11 **4.0**; other `subway` lines **2.5**; tram, Metrobüs, ferry, funicular, cable, suburban, other Marmaray stops **1.0**; bus **0**. Every value is an ESTIMATE until measured, and the code comment says so.
- Hub changes (shown): underground↔underground **3.0**, underground↔surface **4.5**; elsewhere max(2, walk×1.35). Hubs: Yenikapı, Üsküdar, Ayrılık Çeşmesi, Gayrettepe, Mecidiyeköy, Şişhane/Taksim, Kabataş, Sirkeci, Zeytinburnu, Mahmutbey. ESTIMATES.
- Rail peak windows: weekdays 07:00–10:00 and 16:30–20:00 use `peak`; all other times and `sat`/`sun` use `off`. Buses unchanged.
- Night behaviour unchanged: `WAIT_HORIZON` 360, existing pruning. No search-horizon cap.
- Never lose a route the app finds today: when the labelled search finds nothing within 3 changes, fall back to `routeXY`.
- Keep arrive-by, avoid-mode/avoid-line, step-free (`SF_PEN`), V4.9 closed sections (`noticeRoutingNow`, `nrEdges`), offline packs, and all six cities working.
- New user-facing words are added in all four languages (en, tr, ar, fr).
- Never quote an unmeasured number as fact; phone timings are TARGETS.
- PRs only; the version name comes from the owner. Ask before bumping `appVersion`.

## Review Focus

1. **Arrive-by with the new search:** the two-pass anchor in `routeOptions` still lands a route arriving on or before the target time. Tests in Task 9.
2. **Avoid-line, avoid-mode and V4.9 closed sections:** a blocked node or closed track edge never appears in any card, including the rapid-spine and fill-in cards. Tests in Tasks 8 and 9.
3. **Prefer step-free:** the short-bus rule keeps the bus, and `SF_PEN` still applies in the labelled search. Tests in Tasks 5 and 8.
4. **Cities with thin data** (Bursa/Kocaeli/Antalya: no or few buses, missing timing rows): the rules return defaults and never throw. Tests in Task 1.
5. **A 02:00 search:** returns the same "first train" answer as today, and finishes. Tests in Task 8.

---

### Task 1: The route rules (pure)

**Files:**
- Create: `transit_data/src/07b-route-rules.js`
- Test: `transit_data/test/routing-b.test.cjs`
- Modify: `transit_data/testkit/verify-suite.cjs` (rows)

**Interfaces:**
- Produces (all inside `/* ==ROUTERULES-PURE-START== */ … END`, using only the arguments plus `fold`-like normalising done inside):
  - `WALK_DETOUR` (1.35).
  - `xferPenalty(kindA: string, kindB: string) -> number`: 2 / 4 / 7. 'bus' is bus; every other kind is rail.
  - `stationAccessMin(ref: string, kind: string, stationName: string) -> number`: the access table. `ref === 'M11'` → 4; `kind === 'marmaray'` and the name in the deep list → 4, other Marmaray → 1; `kind === 'subway'` → 2.5 unless the ref is in `ACCESS_SURFACE_REFS` (start empty, with a comment that the builder may add Bursa B1/B2 etc. only from data or operator maps); bus → 0; anything else or unknown → 1.
  - `hubOf(stationName: string) -> string|null`: the hub key (accent- and case-insensitive match against each hub's names).
  - `changeMin(nameA, kindA, refA, nameB, kindB, refB, metres: number, pace: number) -> number`: shown change minutes.
    - Same hub, both underground (access ≥ 2.5) → 3.0.
    - Same hub, one underground → 4.5.
    - Otherwise `Math.max(2, metres * WALK_DETOUR / pace)`.
  - `isPeakRail(minOfDay: number, dayType: 'wd'|'sat'|'sun') -> boolean`.
  - `shortBusWalkWins(leg: {bus:boolean, stops:number, waitMin:number, rideMin:number, metres:number}, pace: number, stepFree: boolean) -> boolean`.
  - `sameOption(a: Leg[], b: Leg[]) -> boolean`, where `Leg = {mode, fromLat, fromLng, toLat, toLng}`: the same number of legs, the same `mode` on every leg, and boarding and alighting each within 120 m.

- [ ] **Step 1: Write the failing tests** in `routing-b.test.cjs`. Load `region('ROUTERULES-PURE')` from `H.appScript()` into a vm, the same way `v483.test.cjs` loads its block.

```js
test('routing-b: bus-to-bus changes cost more in the search than rail-to-rail', () => {
  assert.strictEqual(k.xferPenalty('subway','marmaray'), 2);
  assert.strictEqual(k.xferPenalty('subway','bus'), 4);
  assert.strictEqual(k.xferPenalty('bus','subway'), 4);
  assert.strictEqual(k.xferPenalty('bus','bus'), 7); });
test('routing-b: getting to a deep platform takes time, a surface stop little', () => {
  assert.strictEqual(k.stationAccessMin('Marmaray','marmaray','Yenikapı'), 4);
  assert.strictEqual(k.stationAccessMin('Marmaray','marmaray','Bostancı'), 1);
  assert.strictEqual(k.stationAccessMin('M11','subway','Gayrettepe'), 4);
  assert.strictEqual(k.stationAccessMin('M2','subway','Levent'), 2.5);
  assert.strictEqual(k.stationAccessMin('T1','tram','Sirkeci'), 1);
  assert.strictEqual(k.stationAccessMin('500T','bus','Zincirlikuyu'), 0);
  assert.strictEqual(k.stationAccessMin('X9','unknownkind',''), 1); });          // thin-data city: a default, never a throw
test('routing-b: a change inside a big hub uses the hub time, elsewhere the street walk', () => {
  assert.strictEqual(k.changeMin('Yenikapı','marmaray','Marmaray','Yenikapı','subway','M2', 50, 80), 3);
  assert.ok(Math.abs(k.changeMin('Kabataş','funicular','F1','Kabataş','ferry','Kabataş–Kadıköy', 120, 80) - 2.025) < 1e-9);  // same hub, both surface: the street walk
  assert.strictEqual(k.changeMin('Sirkeci','marmaray','Marmaray','Sirkeci','tram','T1', 100, 80), 4.5);
  assert.strictEqual(k.changeMin('Levent','subway','M2','Levent','bus','29', 40, 80), 2);
  assert.ok(Math.abs(k.changeMin('A','bus','1','B','bus','2', 300, 80) - 300*1.35/80) < 1e-9); });
test('routing-b: rail runs at peak frequency only in the weekday rush', () => {
  assert.strictEqual(k.isPeakRail(8*60+30,'wd'), true);  assert.strictEqual(k.isPeakRail(14*60,'wd'), false);
  assert.strictEqual(k.isPeakRail(17*60,'wd'), true);    assert.strictEqual(k.isPeakRail(20*60,'wd'), false);
  assert.strictEqual(k.isPeakRail(8*60+30,'sat'), false); });
test('routing-b: a short bus hop that walking beats becomes a walk, unless step-free is on', () => {
  const hop = { bus:true, stops:1, waitMin:4, rideMin:2, metres:350 };      // walk 350*1.35/80 = 5.9 ≤ 4+2+2
  assert.strictEqual(k.shortBusWalkWins(hop, 80, false), true);
  assert.strictEqual(k.shortBusWalkWins(hop, 80, true), false);
  assert.strictEqual(k.shortBusWalkWins({ ...hop, stops:3 }, 80, false), false);
  assert.strictEqual(k.shortBusWalkWins({ ...hop, metres:900 }, 80, false), false);   // 15.2 min walk: the bus is sane
  assert.strictEqual(k.shortBusWalkWins({ ...hop, bus:false }, 80, false), false); });
test('routing-b: two options on the same street or between the same piers are one option', () => {
  const a = [{ mode:'bus', fromLat:41.0430, fromLng:29.0055, toLat:41.0474, toLng:29.0270 }];
  assert.strictEqual(k.sameOption(a, [{ ...a[0], fromLat:41.0435 }]), true);      // ~55 m apart
  assert.strictEqual(k.sameOption(a, [{ ...a[0], toLat:41.0500 }]), false);       // ~290 m apart
  assert.strictEqual(k.sameOption(a, [{ ...a[0], mode:'ferry' }]), false); });
```

- [ ] **Step 2: Run** `node --test transit_data/test/routing-b.test.cjs`. Expected: FAIL, "the ROUTERULES-PURE block is missing".
- [ ] **Step 3: Implement** `07b-route-rules.js`.
  - The header comment explains the why (owner's words, link to the spec) and marks the table values as estimates.
  - Distance in `sameOption` uses the same haversine formula as `metersBetween`, re-declared inside the block so it stays pure.
- [ ] **Step 4: Run** `npm run build && node --test transit_data/test/routing-b.test.cjs`. Expected: PASS.
- [ ] **Step 5: Add verify-suite rows**, one per rule, each failing a named test above:
  - bus↔bus penalty 7→2;
  - deep list loses Yenikapı;
  - the hub returns the street walk;
  - peak ignores the weekend;
  - step-free ignored;
  - the 120 m tolerance becomes 1,200 m.

  Run `MUT_ONLY="routing-b" node transit_data/testkit/verify-suite.cjs` (row names start with "routing-b:"). Expected: every row `ok`.
- [ ] **Step 6: Commit** `feat(routing-b): the route rules as pure functions`.

### Task 2: The 20-trip benchmark (runner + verdict + baseline)

**Files:**
- Create: `transit_data/test/fixtures/route-bench-trips.json`
- Create: `transit_data/testkit/bench-verdict.cjs`
- Create: `transit_data/testkit/route-bench.cjs`
- Test: `transit_data/test/route-bench-verdict.test.cjs`
- Modify: `package.json` (script `"bench:routes": "node transit_data/testkit/route-bench.cjs"`)
- Create (output, committed): `transit_data/test/fixtures/route-bench-baseline.json`

**Interfaces:**
- Trips file: `[{ id:'G1', city:'istanbul', name, from:[lat,lng], to:[lat,lng], km, metrobusTrip:boolean, mustOfferAny:[refs]|null, railOnly:boolean, googleBestMin:{a:number|null,b:number|null} }]`.
  - Values come from `Map Building\Ai opinions\Routing\TurkMaps-Routing-Baseline-2026-11-23.md`: the 20 trips, coordinates as used there.
  - `metrobusTrip` is true for G4–G10 and G17.
  - `mustOfferAny`: G1 `['57UL','22','U1','40T']`; G10 `['522']`; G13 `['99A','99','T5']`.
  - `railOnly` is true for G9, G14, G15, G11.
  - `googleBestMin` is copied from the baseline (G20: null).
- An option, as reported by the runner: `{ door:number, changes:number, walkMin:number, legs:[{ref, bus:boolean, mode, stops:number, fromLat, fromLng, toLat, toLng, waitMin, rideMin, metres}], card:string|null, also:[refs] }`.
- `benchVerdict(trip, options, stage: 1|2) -> { pass:boolean, fails:string[], flags:string[] }` in `bench-verdict.cjs` (CommonJS, pure). The rules:
  - `ZERO_STOP`: any leg with `stops === 0`.
  - `SHORT_HOP`: any leg where `shortBusWalkWins` holds. Re-implemented by requiring the built page's block through the same loader the tests use, so there is one copy of the rule.
  - `MUST_OFFER`: `mustOfferAny` given and no single-ride option uses one of them.
  - `DUPLICATE`: two options are `sameOption`.
  - `METROBUS` (stage 2 only): `metrobusTrip`, no option rides `Metrobüs`, while the runner's `metrobusBest` (the best route forced through the Metrobüs, reported alongside) is ≤1.35× the fastest.
  - Flag only, never fail: `RAIL_BAND`, when `railOnly` and the fastest door time is outside ±25% of `googleBestMin.a`.
- The runner `route-bench.cjs [--out file] [--times 0830,1400,0200] [--device a02] [--runs 3]`:
  - Launches headless Edge (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe --headless=new --remote-debugging-port=<free> --user-data-dir=<tmp edgecdp-*>`).
  - Opens `http://localhost:8470/?city=<city>` and waits for `busDataPromise`.
  - Per trip and time: `setPlanWhen('depart', min)`, times `routeOptions(...)` (median of `--runs`), and maps each option to the shape above.
  - Writes JSON, prints a table and the verdicts, and closes the browser with CDP `Browser.close`. After that it checks that no process whose command line contains `edgecdp-` is left, and reports any by PID. It never kills by name.
  - `--device a02`: `adb reverse tcp:8470 tcp:8470`, `adb forward tcp:9223 localabstract:chrome_devtools_remote`, then the same steps on the phone's Chrome. Only Chrome tabs with the site; nothing else on the phone.
  - It refuses to run if `localhost:8470` does not answer, and says to start the `istanbul-rail` preview.

- [ ] **Step 1: Write the failing tests** in `route-bench-verdict.test.cjs`, with hand-made options:
  - a `stops:0` leg → `fails` contains `ZERO_STOP`;
  - a 1-stop bus leg with walk 5.9 ≤ 8 → `SHORT_HOP`;
  - G1 without 57UL/22/U1/40T → `MUST_OFFER`; with a single-ride 22 → no `MUST_OFFER`;
  - two `sameOption` options → `DUPLICATE`;
  - stage 1 never reports `METROBUS`; stage 2 does when `metrobusBest ≤ 1.35×fastest` and no option has Metrobüs;
  - G9 at 31 min vs Google 48 → `flags` has `RAIL_BAND` and `pass` stays true.
- [ ] **Step 2: Run** `node --test transit_data/test/route-bench-verdict.test.cjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `bench-verdict.cjs` and the trips file.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Implement** `route-bench.cjs`. Run `npm run bench:routes -- --out transit_data/test/fixtures/route-bench-baseline.json --times 0830,1400` on the UNCHANGED engine (this commit's parent build). Expected:
  - the option lists match the baseline doc trip by trip;
  - verdicts reproduce today's failures (ZERO_STOP on G1/G3/G10, SHORT_HOP on G1, MUST_OFFER on G1/G10/G13, DUPLICATE on G2/G12/G17).

  A mismatch is a runner bug: fix the runner, never the expectation.
- [ ] **Step 6: Commit** `test(routing-b): the 20-trip benchmark, its verdicts and the baseline`.

### Task 3: No 0-stop rides; bus snapping without the 12-line cap near the door

**Files:**
- Modify: `transit_data/src/07-routing.js` (`nearbyNodes`, the `routeXY` relax loop)
- Modify: `transit_data/src/13-planner.js` (`buildItinerary`, `routeOptions`)
- Test: `transit_data/test/routing-b.test.cjs`

**Interfaces:**
- Consumes: Task 1 (nothing yet).
- Produces:
  - `nearbyNodes(lat, lng, radius, cap)`. The same signature and return shape: every rail line within `radius`; every bus line whose nearest stop is ≤ **400 m**; then up to `cap` more bus lines beyond 400 m.
  - In `routeXY`, a source node may not take a change edge (`vm.ref !== um.ref && prev[u] === null` → skip).
  - `buildItinerary` marks `it.walkOnly = true` when every ride has `stops === 0`; `routeOptions` then reports it as a walk option, not a ride.
- An `engineKit(graph)` test helper, created here and reused by Tasks 4 and 8:
  - It loads `fnSrc('MinHeap')`, `fnSrc('routeXY')` and `fnSrc('nearbyNodes')` from the built page into a vm with stub globals: `nodeMeta`, `G`, `nodeGrid` (built from the graph), `GCELL`, `metersBetween`, `WALK=80`, `FASTEST_KMH=60`, `ACCESS=1100`, `avoidModes`/`tripAvoidLines = new Set()`, `ensureRefIds()`, `suspendedRefs()=>new Set()`, `markBlocked()=>false`, `searchStartMin()=>600`, `stepFreePref=false`, `routePref='fast'`, `waitAt=(ref)=>graph.waits[ref]`, `noticeRoutingNow()=>null`, `accByStation=new Map()`, `fold=s=>s`.
  - It also loads the Task 1 block.
  - Add stubs as the run demands; never change engine code to suit the test.

- [ ] **Step 1: Write the failing tests:**
  - `'routing-b: you are never told to board a bus and get off at the same stop'`. Graph: origin next to a stop served by bus `10` and bus `522`, where `522` alone reaches the destination. The 12-line cap is simulated by 12 other bus lines at 50 m, and `522` sits 60 m away. Expect `res.path` to start on `522`, and `buildItinerary` to have no ride with `stops === 0`.
  - `'routing-b: a route whose only ride is 0 stops is a walk'`. Expect `it.walkOnly === true`.
  - `'routing-b: every bus line within 400 m of the door is a candidate'`. 30 bus lines between 50 and 390 m, plus a Metrobüs stop at 900 m. `nearbyNodes` returns all 30 buses and the Metrobüs.
- [ ] **Step 2: Run.** Expected: FAIL (path starts `10>522`; 12 buses returned).
- [ ] **Step 3: Implement** the three changes listed under Interfaces.
- [ ] **Step 4: Run** `npm run build && npm test`. Expected: all PASS. Then `npm run bench:routes -- --times 0830`. Expected: no `ZERO_STOP` anywhere. Report each trip's time vs the baseline. Any trip more than 25% slower is a stop-and-fix before continuing (spec: stage-1 speed bar).
- [ ] **Step 5: Add verify-suite rows:** the cap back at 12; the source-change rule removed; `walkOnly` never set. Run them with `MUT_ONLY`. Expected: `ok`.
- [ ] **Step 6: Commit** `fix(routing-b): no 0-stop rides, every bus at the door is a candidate`.

### Task 4: Honest costs (walking ×1.35, access, hub changes, mode-pair penalties, rail peak)

**Files:**
- Modify: `transit_data/src/07-routing.js`:
  - rail transfer edges (~line 30): store metres `xm` and both node keys;
  - bus transfer edges in `integrateBuses`: the same;
  - `routeXY`: sources/destinations, the relax loop, the re-sum;
  - `waitFacts` / `waitAt`.
- Test: `transit_data/test/routing-b.test.cjs`

**Interfaces:**
- Consumes: Task 1 `WALK_DETOUR`, `changeMin`, `stationAccessMin`, `xferPenalty`, `isPeakRail`; Task 3 `engineKit`.
- Produces:
  - Transfer edges become `{to, w, xm}`. `w` is still filled at build time (pace 80) for old readers. The search and the re-sum use `edgeMin(e, um, vm)`, which is `changeMin(...)` at the current `WALK` for an edge with `xm`, otherwise `e.w`.
  - Source cost = `metres*WALK_DETOUR/WALK + stationAccessMin(m.ref, m.kind, m.name)` for the source node's `nodeMeta` `m`. Destination cost: the same with the last node.
  - `res.oWalk` / `res.dWalk` include the detour. New `res.accessMin` holds the two access minutes. All of these go into `total`.
  - On a change, the relax loop adds `xferPenalty(um.kind||'rail', vm.kind||'rail')` as search cost only, never in the re-sum.
  - `waitFacts(ref, isBus, refId, peak)` takes a fourth argument. The cache key is `refId*2 + (peak?1:0)`. For rail with a `LINE_TIMING` row, the headway is `peak ? t.peak : t.off`. `waitAt` passes `isPeakRail(atMin % 1440, depDayType())` for rail and `false` for buses.

- [ ] **Step 1: Write the failing tests** (engineKit):
  - `'routing-b: a bus-to-bus change must save real time to beat waiting for the direct bus'`. Direct bus `22` from the origin waits 6 and rides 10. The alternative is bus `30M`, 1 stop (wait 3, ride 2), then a 0 m change to `22`. Expect `22` from the origin.
  - `'routing-b: the shown time contains no search penalty'`. A rail→bus change route; expect `res.total` = walks×1.35 + access + rides + changeMin exactly, with no +4.
  - `'routing-b: Marmaray at Yenikapı costs 4 minutes to reach from the street'`. Expect `res.accessMin` to include 4.
  - `'routing-b: rail waits follow the rush hour'`. `waitAt('M2', false, 8*60+30)` < `waitAt('M2', false, 14*60)`, using the real `LINE_TIMING_IST` row through the loaded functions.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** as listed under Interfaces.
- [ ] **Step 4: Run** `npm run build && npm test` (fix any older test that pinned `TRANSFER_MIN + d/80`: update its expectation to `changeMin` and ledger the ruling). Then `npm run bench:routes -- --times 0830,1400`. Expected:
  - G1 offers a direct bus;
  - the rail-only trips move toward Google (report each against `RAIL_BAND`; flags are fine);
  - 08:30 and 14:00 differ on rail trips.
- [ ] **Step 5: Add verify-suite rows:** the penalty leaks into `total`; the detour dropped on sources; the peak cache key ignores `peak`. Run them with `MUT_ONLY`. Expected: `ok`.
- [ ] **Step 6: Commit** `feat(routing-b): honest walking, station access, hub changes and mode-pair change costs`.

### Task 5: Short-bus rule, door-to-door order, merged duplicates, walk option

**Files:**
- Modify: `transit_data/src/13-planner.js` (`routeOptions`, `renderOptChips`, `optLines`)
- Modify: `transit_data/src/02-settings.js` (`sortOptsByPref`)
- Modify: `transit_data/src/01-i18n.js`: keys `optOr` (en "or {l}", tr "veya {l}", ar "أو {l}", fr "ou {l}") and `optWalkOnly` (en "Walk", tr "Yürü", ar "سيرًا", fr "À pied")
- Test: `transit_data/test/routing-b.test.cjs`

**Interfaces:**
- Consumes: Task 1 `shortBusWalkWins`, `sameOption`; Task 3 `it.walkOnly`.
- Produces:
  - `applyShortBusRule(res, it) -> it`. A leg that `shortBusWalkWins` (at `WALK`, `stepFreePref`) is replaced by a walk step, and the itinerary is re-costed with its door time recomputed.
    - The rule's inputs per bus leg: `waitMin` = `waitAt(ref, true, <minute you reach the stop>, refId)`; `rideMin` = the sum of that leg's graph edge minutes along `res.path`; `metres` = `metersBetween` of the leg's `fromLat/fromLng` and `toLat/toLng`.
  - `mergeDuplicates(opts) -> opts`. Keeps the lower door time and sets `kept.also = [other refs]`.
  - `walkOption(o, d) -> opt|null`: walk-only when ≤20 min and ≤ fastest + 5.
  - In `sortOptsByPref`, the `'pref'` branches compare `doorTotal`.

- [ ] **Step 1: Write the failing tests:**
  - `'routing-b: the default order is door to door'`. Source test plus a vm run of `sortOptsByPref`: options with `{total:60, doorTotal:70}` and `{total:62, doorTotal:66}` → 66 first.
  - `'routing-b: a 1-stop bus hop that walking beats is shown as a walk'`. The `applyShortBusRule` vm test.
  - `'routing-b: step-free keeps the short bus'`.
  - `'routing-b: 46T and 46KT on the same street are one card that names both'`. `mergeDuplicates`: one option, `also` = `['46KT']`.
  - `'routing-b: a short trip offers walking'`. `walkOption` at 1.2 km returns an option; at 3 km returns null.
  - `'routing-b: "or" and "Walk" are written in all four languages'`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**, wiring `applyShortBusRule`, then `mergeDuplicates`, then `walkOption` into `routeOptions` after the existing loop. The chip text shows `optOr` for `also`.
- [ ] **Step 4: Run** `npm run build && npm test`, then `npm run bench:routes -- --times 0830,1400`. Expected: the stage-1 verdict passes on all 20 trips (ZERO_STOP, SHORT_HOP, MUST_OFFER, DUPLICATE). RAIL_BAND flags are listed only.
- [ ] **Step 5: Add verify-suite rows:** the order back to `total`; `also` dropped; step-free ignored; walk option on a 3 km trip. Run them with `MUT_ONLY`. Expected: `ok`.
- [ ] **Step 6: Commit** `feat(routing-b): short hops become walks, door-to-door order, one card per street, a walk option`.

### Task 6: One honest number everywhere

**Files:**
- Modify: `transit_data/src/13-planner.js`:
  - the card and ETA headline (`showItinerary`, `renderOptChips`);
  - `itinPlan` (the hub floor under `transferBuffer`);
  - `upgradeRoute` (OSRM distance at the rider's pace).
- Test: `transit_data/test/routing-b.test.cjs`

**Interfaces:**
- Consumes: Task 4 `res.accessMin`, `changeMin`.
- Produces:
  - Chip and headline minutes = `it.doorTotal`.
  - `itinPlan` uses `Math.max(transferBuffer(...), changeMin(...))` at each change.
  - `upgradeRoute` replaces a walk's minutes with `osrmMetres / WALK`. OSRM's duration is never used.

- [ ] **Step 1: Write the failing tests** (source-level, as v483 does for its wiring):
  - `'routing-b: the card shows door-to-door minutes'`;
  - `'routing-b: the timeline never shows a hub change shorter than the hub time'`;
  - `'routing-b: online walking paths use their distance at your pace'`. The `upgradeRoute` source divides a distance by `WALK` and never reads an OSRM `duration`.
- [ ] **Step 2: Run.** FAIL. **Step 3: Implement.** **Step 4:** `npm run build && npm test`. PASS.
- [ ] **Step 5: Verify in the browser** (`istanbul-rail` preview, 375×812 and desktop):
  - Kadıköy→Taksim at 08:30: the chip minutes = the headline = the timeline's last arrival minus the departure.
  - Screenshot for the record.
- [ ] **Step 6: Commit** `feat(routing-b): one honest number on the card, the headline and the timeline`.

### Task 7: Stage 1 gate and hand-over

**Files:**
- Create (committed): `transit_data/test/fixtures/route-bench-stage1.json`
- Modify the records, outside the repo, in `Map Building\Ai opinions\Routing\`: create `TurkMaps-Routing-Stage1-<date>.md`, and update `Update-Journal.txt` and `Changelog.md`.

- [ ] **Step 1:**
  - On the laptop, run `npm run bench:routes -- --times 0830,1400 --runs 3 --out transit_data/test/fixtures/route-bench-stage1.json`. Expected: every stage-1 verdict passes; no trip more than 25% slower than the baseline.
  - Then run with `--device a02` (the owner's phone on USB, unlocked; Chrome only). Report the A02 medians per trip; there is no gate for stage 1.
- [ ] **Step 2:** Write the stage-1 record: a before/after table per trip, the Google column, and the flags.
- [ ] **Step 3:** `npm run verify` (build, test, the full break-check in the background). Expected: green, all rows caught.
- [ ] **Step 4: STOP and ask the owner for the version name.** Then bump `appVersion`, update the version tests, push the branch and open the PR (no label until the owner says "merge once green").

## Stage 1 completion (spec addendum C1–C7; owner: "C", version V5.0) — Tasks 7a–7g run BEFORE Task 7 Step 4

Every task: TDD, `npm test` green, the 20-trip bench (`--times 0830,1400`) shows the stage-1 verdict still passing, verify rows named "routing-b: …" run with `MUT_ONLY`. Never invent a number: every operator figure carries its source and date in a code comment, and anything unverifiable is reported, not guessed.

### Task 7a: Real rail ride times (C1 + C7)
**Files:** `transit_data/src/07-routing.js` (rail edge build, ~lines 9-24: `sp = KIND[line.kind].speed`, `w = dist/sp + DWELL/60`), `transit_data/src/03-data.js` (`LINE_TIMING_IST` comments/values; a new `ROUTE_SPEED_DEFAULT` per kind), `transit_data/src/07b-route-rules.js` (Kazlıçeşme only if verified), tests.
**Interfaces — Produces:** `routeRideSpeed(ref, kind) -> km/h`: the line's timing row `spd` (`LINE_TIMING[ref].spd`, which also serves other cities via `CITY.timing`), else `ROUTE_SPEED_DEFAULT[kind]` (estimates: subway 35, marmaray 45, suburban 45, tram 18, funicular 15, cable 12, metrobus 40, ferry 25 — marked ESTIMATE). Rail ride edge minutes = `dist_km / routeRideSpeed * 60` with NO extra dwell (commercial speed includes stops). The map animation keeps `KIND[...].speed`.
- [ ] Step 1: tests — `'routing-b: rail rides use the line's commercial speed, not the map's animation speed'` (an edge of a line with `spd` 38 over 4.66 km = 7.36 min); `'routing-b: a line with no timing row uses its mode's routing default'`; the animation constants are untouched (source check).
- [ ] Step 2: for EACH İstanbul rail line in `LINE_TIMING_IST` (M1A…M11, Marmaray, T1–T6, F1–F4, TF1–TF2, Metrobüs): find the operator's published end-to-end run time (Metro İstanbul line pages, TCDD Taşımacılık/Marmaray, İETT Metrobüs; date them). Compute the implied commercial speed = our line length (from the station `_s` distances) ÷ that time. If it differs from the table's `spd` by more than 10%, update `spd`, with a comment `// published: <run time> <source> <date>`. Report every line: table spd, published time, implied speed, action. Unfindable = flagged, unchanged.
- [ ] Step 3: C7 — Kazlıçeşme: deep (tunnel) or surface? Change `stationAccessMin`'s deep list only if an official/primary source confirms; report the source either way.
- [ ] Step 4: build, `npm test`, bench. Report G9/G14/G15 (and all rail trips) before/after vs Google; RAIL_BAND flags before/after.
- [ ] Step 5: verify rows (the animation speed back in routing; dwell double-counted); commit.

### Task 7b: The Metrobüs only once (C2)
**Files:** `transit_data/src/07-routing.js` (`integrateBuses`), tests.
**Produces:** `ROUTE_SKIP_BUS_REFS` (İstanbul: `34, 34A, 34AS, 34B, 34BZ, 34C, 34G, 34Z`), used only when building the ROUTING bus layer; bus panels/lists unchanged.
- [ ] Tests: `'routing-b: Metrobüs routes are not also routed as buses'` (an integrated graph has no node with those refs); the bus panel's data still lists them (source/data check).
- [ ] Bench: G4, G8, G10 cards no longer contain `🚌34*`; the stage-1 verdict passes. Verify row; commit.

### Task 7c: Two regressions explained (C3)
**Files:** as the root cause dictates.
- [ ] Use systematic debugging on: G3 Kadıköy Boğa (40.9905,29.0290) → Moda (40.9820,29.0235) — baseline card 1 "15 T3 (4)" vanished in stage 1; G13 Eminönü (41.0165,28.9705) → Eyüp (41.0478,28.9338) — the direct 99A appears only as "42 33ES or 99A" / "99A (5) › 55T". Find the cause of each (dump leg minutes, waits, access, filters); fix the cause, not the symptom; a test that fails before the fix for each. If a "regression" is in fact correct behaviour (e.g. T3 honestly slower than walking after access/waits), prove it with the numbers and leave it.

### Task 7c2: İzmir İZBAN rides (found in Task 7c; owner "go all out")
- [ ] İZBAN's southern branch: about 70 km ridden in about 0 min (Task 7c's rail-line scan). Find the cause in `transit_data/izmir-lines.json` or the preprocessing (`_s` distances, branch handling); fix it at the source. Add a test: every İzmir rail line's `_s` increases monotonically and its ride time over the full line is within 15% of length ÷ its `CITY.timing` speed. Scan all six cities' rail lines with the same check and report any other line. G19 (İzmir) must still pass the bench; report İZBAN trip times before/after.

### Task 7f2: Missing hubs (Neon's list; owner "go all out")
- [ ] Add to the hub table in `07b-route-rules.js` (same 3.0 / 4.5 ESTIMATE defaults, names matched as they appear in the data, test like Task 4's): Ünalan/Uzunçayır (M4 / Metrobüs), Altunizade (M5 / Metrobüs), İncirli (M3 / M1A / Metrobüs), Bakırköy/Özgürlük Meydanı (M3 / Marmaray), Kağıthane (M7 / M11), Halkalı (Marmaray / M11), Söğütlüçeşme (Marmaray / Metrobüs). Bench: report G8, G9, G10, G15, G17 before/after.

### Task 7d: Same-street buses merge (C4)
**Files:** `transit_data/src/13-planner.js` (`mergeDuplicates`), tests.
- [ ] Rule: two single-bus options are one card when each option's line is among the other's parallel lines (`siblingBuses`, its existing 300 m), keeping the faster and naming the other ("or …"). Tests incl. G2-like (48N/46KT) and a NOT-merged case (different streets). Bench: no DUPLICATE, G2/G3 cards merged; card counts not reduced where a distinct route exists (the loop refills). Verify row; commit.

### Task 7e: Speed trim (C5)
- [ ] Re-measure G2, G3, G12 (and all 20) back to back: baseline commit `2522967`'s build vs HEAD, laptop, `--runs 5`, same machine state. Trim the alternatives loop (`ALT_BUDGET_MS`, search ceiling, early stop) until no trip is >25% slower than baseline, without losing a distinct card any trip has now (compare card lists). Report the before/after table; commit.

### Task 7f: Review fixes and polish (C6 code part)
- [ ] Re-anchor the inert verify row "routing-b: two options 1,200 m apart count as one" to the new `!(… <= 120)` text, run it.
- [ ] Fix the stale "Buses stay capped" comment in `nearbyNodes`.
- [ ] After the timetables load (`warmAllOptions`), if the user has not tapped a chip since `runRoute`, open the new first card (test).
- [ ] Go mode walk steps include the platform minutes (`res.accessMin`) like the card (test).
- [ ] Arrive-by in timetable mode: after the shift loop, if still late, step back to the departure before the one caught (or by one headway) and re-plan once (test with a fixed 30-min schedule).
- [ ] Commit.

### Task 7g: V5.0 gate (controller)
- [ ] Laptop bench `--times 0830,1400,0200 --runs 3` → `route-bench-stage1.json` (committed); A02 bench `--device a02 --times 0830,1400`; full `npm run verify` (all rows caught); `appVersion` V5.0 + version tests; records (stage-1 record, journal, Changelog); then Task 7 Step 4 (push, PR, no label).

### Task 8: The labelled search (stage 2)

**Files:**
- Modify: `transit_data/src/07-routing.js` (new `routeXYLabelled`; `routeXY` unchanged as the fallback)
- Test: `transit_data/test/routing-b.test.cjs`

**Interfaces:**
- Consumes: everything from Tasks 3–4 (the same graph, costs, access, penalties, step-free, blocked nodes, `nrEdges`).
- Produces: `routeXYLabelled(o, d, startMin, opts:{spine?:boolean}) -> Result[]`.
  - `Result` has `routeXY`'s shape plus `changes:number`.
  - The array is the Pareto set over (search cost, changes), changes 0–3, sorted by changes.
  - Rules:
    - State key `node + '|' + c`.
    - A state is dropped if a label at the same node has ≤ cost and ≤ changes.
    - Pruning: `cost + h ≥ min over k ≤ c of bestAtDest[k]` → skip.
    - Changes > 3 → skip.
  - `opts.spine`: a change ONTO a bus is allowed only from a source (first leg); a change OFF a bus only onto the destination walk. In practice, a bus may not be boarded after a rail leg unless the next step is the destination.
  - It returns `[]` when nothing is found. The caller then falls back to `[routeXY(...)]`.

- [ ] **Step 1: Write the failing tests** (engineKit):
  - `'routing-b: one search returns the fastest route and the fewer-changes route'`. A 2-change 30-min route and a 0-change 38-min route → both, changes `[0,2]`.
  - `'routing-b: a route dominated in time and changes is not returned'`.
  - `'routing-b: no route within 3 changes falls back to the old search'`. A 4-change-only graph → `routeOptions` still returns it.
  - `'routing-b: a closed track and an avoided line never appear'`. `nrEdges` blocks one edge; `markBlocked` blocks a ref.
  - `'routing-b: step-free still steers away from a station without a lift'`.
  - `'routing-b: at 02:00 the answer is the first train, as today'`. Waits from `waitAt` with the service starting at 06:00. `routeXYLabelled` and `routeXY` agree on the 0-change result's path.
  - `'routing-b: the rapid-spine search never puts a bus in the middle'`.
- [ ] **Step 2: Run.** FAIL. **Step 3: Implement.** **Step 4:** `npm run build && npm test`. PASS.
- [ ] **Step 5: Add verify-suite rows:** dominance compares cost only; the change cap removed; the fallback removed; spine allows a mid bus. Run them with `MUT_ONLY`. Expected: `ok`.
- [ ] **Step 6: Commit** `feat(routing-b): one search, labelled by number of changes`.

### Task 9: The card set

**Files:**
- Modify: `transit_data/src/07b-route-rules.js` (pure `pickCards`)
- Modify: `transit_data/src/13-planner.js`:
  - `routeOptions` (replace the +45 loop);
  - `renderOptChips` (card labels).
- Modify: `transit_data/src/02-settings.js`: remove `XFER_PREF` +20 from the search; `routePref` picks the first card.
- Modify: `transit_data/src/01-i18n.js`: `cardFastest` (Fastest / En hızlı / الأسرع / Le plus rapide), `cardFewest` (Fewest changes / En az aktarma / أقل تبديلات / Moins de changements), `cardSpine` (Metrobüs & rail / Metrobüs ve raylı / المترو بوس والسكك / Metrobüs et rail), `cardWalk` (= `optWalkOnly`).
- Modify: `transit_data/app.template.html` (chip label style).
- Test: `transit_data/test/routing-b.test.cjs`

**Interfaces:**
- Consumes: Task 8 `routeXYLabelled`; Task 5 `mergeDuplicates`, `walkOption`, `applyShortBusRule`.
- Produces: `pickCards(cands: Cand[], walk: Cand|null) -> Cand[]`, where `Cand = {door, changes, spineShare, sig, legs}` and each card gets `card: 'fastest'|'fewest'|'spine'|'walk'|null`. In order:
  1. **fastest** = lowest `door`.
  2. **fewest** = fewest `changes` among those with `changes < fastest.changes` and `door ≤ max(fastest.door+15, fastest.door*1.3)`; the next-fewest that fits if the fewest doesn't; none if nothing fits.
  3. **spine** = `spineShare ≥ 0.6`, not `sameOption` as 1 or 2, `door ≤ 1.35×fastest`.
  4. **walk** as given.
  5. Fill to 4 with distinct candidates `door ≤ 1.5×fastest` (`card: null`).

  Max 4. `sameOption` duplicates are merged first.
- `routeOptions(o, d, maxOpts)`:
  - normal searches: `routeXYLabelled(o,d,t0)` and `routeXYLabelled(o,d,t0,{spine:true})`;
  - each result → `buildItinerary` → `applyShortBusRule`;
  - candidates → `pickCards`;
  - the arrive-by probe is kept as is.

- [ ] **Step 1: Write the failing tests:**
  - `pickCards` table tests for each rule and limit above: fastest-only when 0 changes; fewest within +15; fewest by ×1.3 on a 90-min trip; next-fewest fallback; spine 0.59 rejected; fill-ins ≤1.5×; max 4.
  - `'routing-b: arrive by 09:00 still arrives by 09:00'`. `routeOptions` with `planWhen={mode:'arrive',min:540}` on an engineKit graph; the first card's arrival ≤ 540.
  - `'routing-b: card labels are written in all four languages'`.
  - Source test: `routeOptions` no longer contains `+=45` or `penalty.add`.
- [ ] **Step 2: Run.** FAIL. **Step 3: Implement.** **Step 4:** `npm run build && npm test`. PASS.
- [ ] **Step 5: Verify in the browser** at 375×812 and desktop:
  - Kadıköy→Taksim and Bakırköy→Levent at 08:30 show labelled chips;
  - the setting "Fewest changes" opens that card first;
  - screenshot.
- [ ] **Step 6: Add verify-suite rows:** the 1.3× limit becomes 3×; spine 0.6 becomes 0; fill-ins unlimited; `routePref` ignored. Run them with `MUT_ONLY`. Expected: `ok`.
- [ ] **Step 7: Commit** `feat(routing-b): fastest and fewest changes side by side, plus Metrobüs/rail and walk`.

### Task 10: Stage 2 gate (speed on the A02) and hand-over

**Files:**
- Create (committed): `transit_data/test/fixtures/route-bench-stage2.json`
- Records: `Map Building\Ai opinions\Routing\TurkMaps-Routing-Stage2-<date>.md`, the journal, the Changelog.

- [ ] **Step 1:** Run the laptop bench at 0830 and 1400. Expected: every stage-2 verdict passes, METROBUS included.
- [ ] **Step 2:** `npm run bench:routes -- --device a02 --times 0830,1400,0200 --runs 3`. The gate is each trip's median for the whole `routeOptions`:
  - under 5 km: **150 ms**;
  - 5–15 km: **300 ms**;
  - over 15 km: **450 ms**.

  The 02:00 run is reported only.
- [ ] **Step 3:**
  - **If every trip passes:** `npm run verify`, write the stage-2 record, then STOP and ask the owner for the version name. Push and open the PR; no label until "merge once green".
  - **If any trip misses:** do not open the PR. Write the measurements to the stage-2 record, and STOP and report them to the owner.
- [ ] **Step 4:** `gemini-4-neon` design check: if not done before building, run it now on the spec plus the stage reports, and fold any agreed change in before the PR.
