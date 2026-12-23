# Tourist walk (V6.3) implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native, inline). Steps use checkbox syntax.

**Goal:** A first-time visitor opens TurkMaps, taps Walks, and follows seven numbered Old City stops they tick off, warned about what is closed today, with no internet needed.

**Architecture:** All content (stops, words, prices, dates, walking lines, holidays) is in one lazily loaded file, `transit_data/walks.json`, kept offline like `updates.json`. One new source file, `src/22i-walk.js`: a pure block (clock, progress, warnings, segments) and the screen (panel, map layer). On a phone the panel is a sheet; on a computer it is a card at the bottom left.

**Spec:** `docs/superpowers/specs/2026-12-23-tourist-walk-design.md`, update 1 only.

## Global constraints

- Prices, hours and closed days only from official pages, each with `src`, `on`, `by` (= on + 90 days). After `by`: "check at the door", never the old number.
- Entry is called free only where an official page says so.
- İstanbul time everywhere, whatever the phone's zone is.
- Progress stays on the device (`irn_walk`), listed in `legal-content.cjs`.
- Four languages; walk words live in `walks.json` (`ui`), so the page stays small.
- No change for other cities. No new allowed address. Nothing about location in this update.
- Closing the walk restores the view, the lines and the pins.

## Desk test of "back to route" (done first, 23 Dec)

225 places a lost person could stand, 60 to 200 m from the line; straight distance to the nearest point of the line against the real walk to it. "Misleading" = the walk is over twice as long and at least 100 m longer.

| Where | Leg | Misleading |
|---|---|---|
| Topkapı | Hagia Sophia → Topkapı | 40% |
| Topkapı | Topkapı → Gülhane | 51% |
| Cistern | Blue Mosque → Cistern | 22% |
| Cistern | Cistern → Hagia Sophia | 4% |
| Tahtakale | Gülhane → Spice Bazaar | 18% |

So the straight-line version is not good enough near the palace walls. It changes before update 2 is built; it is not in this update.

## Review focus

1. A phone set to New York or Tokyo at İstanbul Tuesday 00:30 → Tuesday's warnings.
2. A hand-edited or half-written `irn_walk` → a fresh walk, never an error.
3. All seven stops skipped, or the first stop skipped → no line to nowhere, a clear way back.
4. The walk file missing (offline before the first visit) → a plain message and the map untouched.
5. Planner, Layers or the city picker opened mid-walk → the map is itself again.

## Tasks

### Task 1: the data
**Files:** create `transit_data/walks.json`, `transit_data/walk-lines.cjs`; modify `attractions.json` (`walk` id on eight sights), `build.cjs` + `sw.template.js` (offline list), `DATA-SOURCES.md`; test `test/walk.test.cjs`.
- [ ] Tests: every text in four languages (Arabic in Arabic); every fact has an https official `src`, `by` = `on` + 90; routes name known stops; a leg exists for every forward pair, starts and ends at its stops (≤ 30 m) and is ≥ the straight distance; Diyanet's 2027 dates; the file is precached and served; attraction ids match stops.
- [ ] `walk-lines.cjs`: fills `legs` (OSRM foot, one request a second) and the corner map (from `water-mask.json`).

### Task 2: the rules (pure block `WALK-PURE`)
`walkClock(date) → {day, dow, min}` · `walkFresh(fact, day)` · `walkStop(stop, now, data) → {shut, hol, opens, closes, left, ended, price, hours}` · `walkLoad(raw, data, day) → {walk, route, day, done, skip, old}` · `walkNext(data, p)` · `walkSegs(data, p) → [{key, m, state}]` · `walkOther(data, p, now)` (the other route, when fewer of its stops are closed)
- [ ] Tests: each weekday, Friday noon, New Year, both bayrams and 29 October, run under `TZ=America/New_York` and `Asia/Tokyo`; skip joins past; expired price gone; broken stores.

### Task 3: the panel and the map
**Files:** create `src/22i-walk.js`; modify `app.template.html`, `01-i18n.js` (4 keys), `06-explore.js` (Walk here), `09-simulation.js`, `15-ui-wiring.js`, `18-mobile-shell.js`, `18b-sheet-drag.js`, `21-history.js`, `24c-province-search.js`, `legal-content.cjs`.
- [ ] Tests: opening and closing around a fake map restores the view and calls `setTab` once; opening another sheet or tab ends the walk; Back closes it; a `?walk=` link skips the picker and the welcome; popup button only for sights with a walk id and only in İstanbul.
- [ ] Check in the running app: 360 px phone, Arabic, dark and light, turned map, offline reload.

### Task 4: release
- [ ] `updates.json` V6.3 entry, page-size bar, break-check rows, full suite, records, PR. Prices re-read in January before release.
