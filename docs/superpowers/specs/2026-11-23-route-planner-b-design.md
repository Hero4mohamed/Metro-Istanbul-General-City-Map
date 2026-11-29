# Route planner overhaul (approach B) — design

*23 Nov 2026. Builds on V4.9 (PR #46) and V4.8.3 (PR #48); both merge first. Version names are the owner's to give. Stage 1 and stage 2 can ship as separate versions.*

## Why

The owner's words: the planner "makes the walks longer by telling you to use a bus for no real reason just to go to one small stop just to climb another bus that we could've instead waited for", and "it doesn't put more options where using things like the Metrobüs make it easier". They want routes a local would actually take, compared against Google Maps, and "more efficient, better and effective".

The evidence is in the owner's records folder, `Map Building\Ai opinions\Routing\`:
- `TurkMaps-Routing-Baseline-2026-11-23.md`: 20 trips run on TurkMaps (V4.9) and Google Maps, Monday 08:30 and 14:00. Its six code-audit answers describe how the engine works today.
- `TurkMaps-Routing-Debate-2026-11-23.md`: the Claude × Gemini debate and its agreed rules.

## Goals

1. No pointless hops: no ride of 0 stops, and no short bus leg that walking beats.
2. Direct services are found when they exist (the benchmark's 57UL, 522 and 99A).
3. **Show both** (owner's decision, 23 Nov): the fastest route AND the fewest-changes route, side by side. Plus a rapid-spine card (Metrobüs / rail / ferry) and a walk-only card where they make sense. At most 4 cards.
4. No duplicate cards: parallel buses, or two ferry lines between the same piers, become ONE card ("46T or 46KT").
5. Honest times. Walking follows streets, not straight lines, and getting to deep platforms takes time. The rail-only ETAs come within a sane distance of Google's.
6. Fast enough on the owner's Galaxy A02 (measured, not assumed).

## Non-goals

- A different engine (RAPTOR or any rewrite). Ruled out in the debate: no trip timetables for most lines, and the current engine carries features that must not be lost.
- Live traffic, per-trip bus timetables, hourly bus headways (later, when data exists).
- Fares in the ranking (the fare sort chip stays as it is).
- Combined waiting for parallel lines in the SEARCH. The per-line graph cannot know the alighting stop at boarding. Parallel lines are merged for DISPLAY only.

## Anti-goals (a technical success that would still be a failure)

- Times shown that the rider cannot achieve. Every penalty in this design is **search cost only**. Shown times are real walking + waiting + riding (+ station access / hub change minutes).
- Losing what works today: arrive-by, night answers ("wait until the first train", waits up to 6 h modelled on purpose), avoid-mode / avoid-line, step-free preference, V4.9 closed-section blocking, offline packs, six cities.
- Numbers presented as facts that nobody measured. Hub change times and phone timings are **estimates/targets** until measured, and are labelled so in code comments and records.

## Constraints

- Zero dependencies, offline-capable, client-side.
- Edit `transit_data/src/*.js` and rebuild; never hand-edit `index.html`.
- PRs only, never push to main; the owner says "merge once green".
- Tests and the deliberate-break check must stay green; new rules get tests that fail first.

## Approaches (owner picked **B**, 23 Nov)

| | What | Trade-off |
|---|---|---|
| A | Fixes on the current engine only | Quick, low risk; "show both" stays a re-search workaround |
| **B** | **Stage 1 = A's fixes, measured on the 20 trips. Stage 2 = one search labelled by number of changes, returning fastest + fewest changes together, plus the card set. Stage 2 ships only if fast enough on the A02.** | More work; each stage is measured; stage 1 is worth having even if stage 2 fails its speed gate |
| C | RAPTOR rewrite | Rejected in the debate |

## Stage 1 — fixes on the current engine

1. **Bus snapping without the 12-line cap near the door.**
   - Today: the nearest stop of each bus line within 1,100 m, capped at 12 lines.
   - New: **every bus line whose nearest stop is within 400 m** is a starting/ending candidate (nearest stop per line), plus the 12 nearest lines beyond that, up to 1,100 m. All rail / Metrobüs / ferry lines within 1,100 m stay, as today.
   - (Gemini's "3 clusters within 800 m" was overruled: it would drop the Metrobüs stop 750–1,100 m away that an earlier version deliberately keeps.)
2. **No 0-stop rides.** A route may not board a line and leave it at the same stop.
   - At the start: a change straight out of a starting stop is not allowed.
   - A route whose only ride is 0 stops is a walk, and is shown as walk-only (benchmark trip 3's "M4 (0 stops)").
3. **Short-bus rule (time-based, not distance-based; İstanbul is hilly).**
   - Applies to a bus leg of ≤2 stops.
   - It is replaced by walking when walking (straight line ×1.35 at the rider's pace) ≤ that leg's wait + ride + 2 min. The route is then re-costed.
   - Kept when Settings → Prefer step-free is on.
4. **Change costs by mode pair (search only, never shown).**
   - On top of the real change walk and the next line's wait: rail/Metrobüs/ferry ↔ rail/Metrobüs/ferry **+2**, rail ↔ bus **+4**, bus ↔ bus **+7** minutes.
   - "Fewest changes" keeps its existing extra weight in stage 1.
5. **Walking on streets.** Every straight-line walk (to/from stops, inside changes, walk-only) is ×**1.35**. The rider's pace setting stays (Slow 65 / Normal 80 / Fast 100 m/min).
6. **Station access (shown time).** Added once on entering from the street and once on leaving to the street, never on a change inside the same station complex. All values are estimates until measured:

   | Station type | Minutes each way |
   |---|---|
   | Marmaray, M11 (deep) | 4.0 |
   | Other metro, underground (incl. Ankara/İzmir metros) | 2.5 |
   | Tram, Metrobüs, ferry pier, funicular/cable, surface suburban (İZBAN, Gebze–Halkalı surface stops), bus | 1.0 (bus 0) |

7. **Change times at the big hubs (shown time).**
   - A small table for about 10 hubs: Yenikapı, Üsküdar, Ayrılık Çeşmesi, Gayrettepe, Mecidiyeköy, Şişhane/Taksim, Kabataş, Sirkeci, Zeytinburnu, Mahmutbey.
   - Elsewhere the default is the real walk (×1.35), with a 2-minute floor.
   - Table defaults until measured: underground ↔ underground **3.0**, underground ↔ surface **4.5** minutes.
   - The owner may later time them with a stopwatch; each value then carries its date.
8. **Ranking by door-to-door time.** The default order sorts by door-to-door time, waiting included (today it ignores waiting; benchmark trip 10).
9. **Rail peak and off-peak headways.** The timing table already has both. Weekdays 07:00–10:00 and 16:30–20:00 use peak; all other times and weekends use off-peak. Buses keep one headway per day type. (Gemini's "bus ×1.25 at peak" was overruled as an unmeasured guess.)
10. **Duplicate cards merged.**
    - Two options are the same when every leg has the same mode and the same boarding and alighting stop cluster (stops within 120 m).
    - The faster one is kept; the other line is named on it ("or 46KT"; for ferries, "or Adalar (Kabataş)").
11. **Walk-only option** when walking the whole way takes ≤20 min AND ≤ the fastest option + 5 min.

## Stage 2 — one search labelled by changes, and the card set

- **The search.**
  - The existing time-dependent A* (same graph, same waits, same heuristic for time; 0 for changes).
  - A search state = (node, changes so far), changes 0–3.
  - A state is dropped when another state at the same node has ≤ time and ≤ changes.
  - A state is pruned when its time + heuristic ≥ the best time already found at the destination with ≤ its number of changes.
  - The 8-search "+45 min per used line" loop is removed.
- **Night.** The existing night behaviour stays exactly as it is: waits up to 6 h, and the existing pruning. (Gemini's "180-min horizon" was overruled.)
- **Cards (max 4, shown as labelled chips).**
  1. **Fastest:** lowest door-to-door time.
  2. **Fewest changes:** fewer changes than Fastest, and ≤ Fastest + 15 min or ≤ 1.3× Fastest, whichever allows more.
  3. **Metrobüs / rail / ferry:** ≥60% of in-vehicle distance on rail, Metrobüs or ferry; not the same as 1 or 2; ≤ 1.35× Fastest.
  4. **Walk:** as stage 1 item 11.

  The Fastest / Fewest-changes setting chooses which card opens first; both are always offered when both exist. Duplicate merging (stage 1 item 10) applies to the cards.
- **Speed gate.** Stage 2 ships only if, on the owner's Galaxy A02 (Chrome, the built site), the 20 trips run within the targets: **under 150 ms for trips under 5 km, under 450 ms for trips over 15 km** (targets, to be measured). If it misses, stage 2 stays unmerged and the owner gets the measurements.

What a rider sees (stage 2), sketched:

```
[ ⚡ Fastest 36 min ]  [ ⇄ Fewest changes 37 min ]  [ 🚇 Metrobüs/rail 41 min ]  [ 🚶 Walk 17 min ]
  M4 › Marmaray › M2      Ferry Kadıköy–Kabataş (or Adalar)     ...
```

## How it is checked

- **The 20 benchmark trips** (`Map Building\Ai opinions\Routing`) become a route regression suite.
  - Run in the real app in a headless browser on the laptop (`npm run bench:routes` or similar), at Monday 08:30 and 14:00. Its report is compared with the baseline file.
  - **Hard rules:**
    - no 0-stop legs;
    - no ≤2-stop bus leg that fails the short-bus rule;
    - the direct 57UL (trip 1), 522 (trip 10) and 99A or another direct bus/tram (trip 13) are offered;
    - a Metrobüs card on Gemini's 8 Metrobüs trips (4–10, 17) where a Metrobüs route exists within 1.35× of the fastest;
    - no duplicate cards.
  - **Sanity band (not a hard fail):** on rail-only trips, our door time within ±25% of Google's best is flagged for a human look. Google has its own oddities (2 h 24 min for Avcılar→Mecidiyeköy).
- **GitHub CI:** the new rules as pure functions with tests (short-bus rule, duplicate key, card selection, labelled dominance on small synthetic graphs, access/hub times, peak windows), plus deliberate-break rows.
- **Phone timing:** the 20 trips on the A02 through Chrome remote debugging over USB, with the built site open in Chrome on the phone (inside the browser/app only; never the launcher).

## Settled after the builder check (Claude's calls, 23 Nov)

A fresh reviewer read this design as its builder and raised ten questions. Each is settled here from what the owner has already said, and marked as Claude's call.

1. **The Metrobüs/rail/ferry card needs its own search.**
   - Stage 2 runs a second search, "rapid spine", in which buses may only be the first or last leg. A bus in the middle of the journey is not allowed.
   - Both searches count against the speed gate.
   - The hard rule reads: on trips 4–10 and 17, **some card rides the Metrobüs** whenever a Metrobüs route exists within 1.35× of the fastest.
2. **Never a lonely card when real alternatives exist.** The owner's complaint was "not enough options".
   - After cards 1–4, the remaining slots are filled with the next-best *distinct* routes. Distinct means a different line or a different pier pair after duplicate merging.
   - They come from the labelled search's other results and the rapid-spine search, up to 4 cards in total, each ≤ 1.5× the fastest.
   - If the fewest-changes route falls outside its limit, card 2 shows the route with the next-fewest changes that fits; if none fits, there is no card 2.
3. **What the stage-2 search compares.**
   - States are compared and pruned on **search cost** (real time + the search-only change penalties + step-free).
   - Each state also carries its **real door-to-door time**.
   - "Fastest" = the lowest real door-to-door time among the routes found.
   - The old +20-per-change weight of "Fewest changes" is removed in stage 2: the setting only chooses which card opens first.
4. **The speed gate, exactly.**
   - Measured on the A02 in Chrome, on the built site, over the whole options request (all searches, building the cards).
   - Each of the 20 trips is run 3 times and the median is taken. Every trip must pass.
   - Limits: <5 km **150 ms**, 5–15 km **300 ms**, >15 km **450 ms**.
   - A 02:00 run of the same trips is measured and reported, but does not block.
   - Stage 1 has a bar too: no trip more than 25% slower than the baseline on the laptop, measured the same way. Stage 1 is also timed on the A02, and the result is reported.
5. **What stage 1 must pass to merge.**
   - no 0-stop legs;
   - the short-bus rule;
   - the direct 57UL / 522 / 99A (or a direct tram) offered;
   - the order by door-to-door time;
   - no duplicates in its option list;
   - the existing suite green.

   The Metrobüs-card rule is a stage-2 rule.
6. **More than 3 changes.** If the labelled search finds nothing within 3 changes, it falls back to today's unlabelled search. A route is never lost that the app finds now.
7. **One honest number everywhere.**
   - The card shows **door-to-door time, waiting included** (the same number the order uses).
   - Station access and hub change times feed both the card and the step-by-step timeline. In the timeline the hub time is a floor under the existing transfer buffer.
   - When online walking paths are fetched (OSRM), their **distance** at the rider's pace replaces the ×1.35 estimate; OSRM's own foot speed is not used.
   - The benchmark compares the offline card number.
8. **Depth is set per station, from a hand-made list.**
   - 4.0 min for the Marmaray tunnel stations: Kazlıçeşme, Yenikapı, Sirkeci, Üsküdar, Ayrılık Çeşmesi.
   - 4.0 for M11.
   - The other Marmaray (Gebze–Halkalı) stops are surface: 1.0.
   - Other metros: 2.5 per line, with surface or elevated exceptions where the builder finds them in the data or operator maps.
   - All marked as estimates.
9. **Merged cards keep the kept line's own wait.** No combined-wait maths (a non-goal). The other line is only named ("or 46KT").
10. **Reviews.**
    - `gemini-4-neon` checks this design before building, if its quota allows; otherwise as soon as it resets, with changes folded into the plan.
    - The owner's approval of this document covers the three overruled Gemini rules, unless they say otherwise.

## Addendum: stage 1 completion before V5.0 (owner's choice "C", 23 Nov evening)

After stage 1 was built, measured (laptop + Galaxy A02), reviewed by a fresh whole-branch reviewer, and reviewed by gemini-4-neon (owner ran it manually: `Map Building\Ai opinions\Routing\5-Neon-answer.md`), the owner chose to finish these BEFORE stage 1 ships as **V5.0**:

- **C1 — Real rail ride times (root cause of "rail trips 16–23 min under Google").** Ride edges use each mode's *map-animation* speed (`KIND`: metro 70 km/h, Marmaray 95 km/h + a 4-s stop), not the line's commercial speed. Measured: Bostancı→Yenikapı on Marmaray at 83 km/h, Yenikapı→Taksim on M2 at 62 km/h. Fix: routing ride minutes = track distance ÷ the line's **commercial speed** from its timing row (`LINE_TIMING` / `CITY.timing`), which already includes stops (no extra dwell); lines with no row use a per-mode commercial default (marked estimate). Each İstanbul rail line's commercial speed is checked against the operator's published end-to-end run time (source + date in a code comment; unverifiable ones flagged, never invented). The map animation keeps its own speeds.
- **C2 — The Metrobüs only once.** İETT's Metrobüs routes (34, 34A, 34AS, 34B, 34BZ, 34C, 34G, 34Z) are removed from the routing bus layer (they duplicated the Metrobüs trunk as 18 km/h buses: G4's "34AS, 1 stop", G8's phantom 49-min 34AS). Bus lists/panels that show them stay as they are.
- **C3 — Two regressions explained and fixed:** G3 Kadıköy→Moda lost its T3 tram card; G13 Eminönü→Eyüp prices the direct 99A at 42 min. Root cause first, then the fix, with a test each.
- **C4 — Wider duplicate merge for buses:** two single-bus options are one card when each line is among the other's parallel lines (`siblingBuses`, its existing 300 m) — catches G2 48N/46KT and G3 14B/14ŞB.
- **C5 — Speed bar (owner: re-measure and trim):** G2, G3, G12 re-measured back to back against the V4.9 baseline on the laptop; trimmed (alternatives budget/ceiling) until no trip is more than 25% slower.
- **C6 — Final-review fixes + polish:** re-anchor the inert 120 m break row; commit the stage-1 benchmark file; version **V5.0** + version tests; fix the stale "Buses stay capped" comment; after timetables load, open the new fastest card if the user hasn't tapped one; Go mode's walk steps include the platform minutes; arrive-by gets a final check on long-headway lines; a 02:00 benchmark run.
- **C7 — Neon's station facts, only if verified:** Kazlıçeşme deep vs surface — checked against an official source; changed only if confirmed.

Left for stage 2 preparation (not V5.0): hub times per line pair and the missing hubs (Ünalan/Uzunçayır, Altunizade, İncirli, Söğütlüçeşme…), Metrobüs station access minutes, the mid-trip 170 m / 5-line bus transfer cap, peak/off-peak bus headways, water barriers, and Neon's stage-2 search changes (k=0 single-card collapse, real-time dominance, A02 performance work).

## Left to the builder

- Code structure, names, and where pure blocks go.
- How the 400 m / 12-line snapping is implemented, provided the start of the search stays fast (measure it).
- The exact cluster method (120 m) for duplicates.
- The chip styling.

## For the owner to confirm when reviewing

- Claude overruled three Gemini rules: the 180-min search horizon, bus ×1.25 at peak, and snapping within 800 m.
- The station-access and hub values are estimates until someone times them.
- **`gemini-4-neon` checks this final design once its free quota resets** (owner's request, 23 Nov). It was over quota during the debate, which used gemini-3.5-flash.
