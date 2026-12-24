# Tourist mode, step 1 (V6.5): design as built

Approved by the owner on 24 Dec 2026 ("yes to the Tourist mode design, call it V6.5"). Turkish cards come later. Next step: the Beyoğlu and Galata walk, then the bazaars.

## What it is

A mode on the same İstanbul map, switched by a button under the search bar, a row in Settings, the first welcome ("Visiting İstanbul?", asked once) or a link: `?city=istanbul&mode=tourist`.

| Part | Where |
|---|---|
| Button, welcome question, loader, link | `transit_data/src/22j-tourist.js` (in the page) |
| Four tabs (Explore, Walks, My day, Help), pins, map | `transit_data/tourist.js`, `tourist.css` (fetched when first switched on, kept offline) |
| Areas, kinds, 35 places, words in four languages | `transit_data/tourist.json` |
| Price, hours and "checked" lines | `twStop` and `twFacts` in `walk.js`, shared with the walk |
| Total, currencies | `day-money.js`, shared with the walk; euro tickets are kept apart from lira |

## Decisions

- The eight stops of the Old City walk keep their words and prices in `walks.json`; `tourist.json` only points at them. Each fact is written once.
- The map in the mode: `tourist.lines` drawn thicker over the grey trace of the network, no carriages, warnings only on those lines. The planner is unchanged and uses every line.
- Hooks in the app: `tmSync()` at the end of `setTab()` and in `setRouteFocus()`, `tmBar()` at the end of `openSheet()`. Leaving calls `setTab('active')`, which rebuilds the normal map.
- While a trip is drawn, the places are hidden. Explore ends the trip and brings them back; the other tabs keep it.
- In the mode the walk offers "Add these stops to My day" instead of its own total, so there is one total.
- A place with no official price says "check at the door". Facts disappear 90 days after they were read; closed days stay as a warning.
- Kept on the phone: `irn_tourist` (on or off) and `irn_tourday` (places and day). Nothing new is sent anywhere.
- `fetchFoot` now waits so that FOSSGIS's walking-route server gets at most one request a second.

## Limits

- Not tried on a real phone or on site. Turkish, Arabic and French were not read by native speakers.
- Rides are counted without transfer discounts, which is right for the anonymous card.
- The page itself is nearly full (about 100 bytes under its limit): the next version that adds anything to it must first take something out.
