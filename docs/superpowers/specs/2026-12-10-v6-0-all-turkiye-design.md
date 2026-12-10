# V6.0 All-Türkiye: design

*10 Dec 2026. Agreed between the owner, Gemini Neon and Claude over three rounds. The records are in `Map Building\Ai opinions\All-Turkey\`.*

## 1. Intent
The owner wants TurkMaps to cover public transport in **all of Türkiye**, not just six cities, and wants choosing a place to be **fun**:
1. Open the Türkiye map, split into its regions.
2. Tap a region and it zooms in slowly to its provinces.
3. Tap a province and its normal city screen opens.

It should look clean, with slow, smooth animations and effects, and be interactive.

**Success:**
- Every one of the 81 provinces opens to something useful and honest.
- The six existing cities are no slower and lose nothing.
- Riders always know how complete a province's data is.

## 2. Goals, non-goals, anti-goals
**Goals:**
- All 81 provinces can be chosen and opened.
- A region → province picker with smooth, interruptible animation.
- Every province shows what verifiable open data exists:
  - rail, buses, ferries and cable cars;
  - intercity rail, airports, piers and bus terminals;
  - weather.
- A visible coverage level and data date on every province.

**Non-goals (V6.0):**
- District or town municipalities as separate entries. They are tags inside a province.
- School and factory shuttles, private transfers, and tour boats.
- Live notices for the new provinces. They show "No live service alerts for this province yet".

**Anti-goals (a failure even if it works):**
- A made-up line, stop, time or headway.
- A province screen that looks complete when it isn't.
- The existing six cities getting slower, or anyone losing favourites, friends, links or downloaded offline maps.
- Secret keys or GPL code.

## 3. Constraints (measured 10 Dec 2026)
- **`index.html` is 2.37 MB:** 1.53 MB of code and styles, plus 0.84 MB of built-in city data. Gzipped it is 0.73 MB.
  - The built-in data is `CITIES` (397 KB), `BUS_ALL` (218 KB), `INTERCITY_LINES_JSON` (113 KB), `CARD_IMG` (48 KB), and small ones.
- **Some per-city data is already fetched when needed:** `transit_data/bus-geom-<city>.json`, `places-<city>.json`, `landuse-<city>.json`, `bus-data-<city>.json`.
- **All code assumes the city's data exists at start-up** (`const CITY = CITIES[CITY_ID]` in `00-diagnostics.js`). Switching city reloads the page with `?city=<id>`.
- **Service worker caches:** `raynet-shell-<build>`, `raynet-static-v1`, `raynet-pages-<build>`, `raynet-packs-v1` (offline map packs, about 98 MB for the first three cities), `raynet-tiles-v2` and `raynet-vtiles-v1`.
- **Phone layout:** the bottom bar has Map, Friends, Layers and Alerts, and Map means "this city's map". On desktop there is a city drop-down (`#cityBtn` / `#cityMenu`).
- **Test phone:** the Galaxy A02. The V5.2 median route search there is 0.41 s.
- **Data coverage** (`OSM-Healthy-Lines-by-Province-2026-12-10.md`):

| Level | Provinces |
|---|---|
| Timetable feed | 8 |
| 10 or more drawable lines, or urban rail | 14 |
| 1–9 lines | 18 |
| No city buses mapped | 41 |

- **Timetable feeds checked:**
  - **Konya:** CC BY 4.0, published 18 Nov 2026, 179 routes.
  - **Gaziantep:** its own open licence, in effect CC BY with commercial use allowed; published 20 Aug 2026, 167 routes.

## 4. Approaches considered
- **A. Keep building every city into `index.html`.** Rejected: 81 provinces would make start-up unbearable on the A02.
- **B. Split the data out *and* switch to a new data format** (encoded polylines, flat stop arrays) in one step. Rejected for now: it rewrites the planner and every panel during the move, two risks at once.
- **C. Chosen: move the data out as it is, behind a small pre-start loader, then add provinces in waves in the same shape.** It is the lowest risk, and the six cities are proven unchanged before anything new arrives. A format change, if still wanted, comes later on its own.

## 5. Owner decisions (given via Neon, 10 Dec 2026)
1. **Version and order:** this is **V6.0**. It starts right after V5.2 (PR #52) merges, ahead of the parked AI assistant, which moves to a later number.
2. **Licences:** new provinces follow the same policy as the six cities (`Licences-and-Data-Sources.md`).
3. **Opening the Türkiye picker:**
   - the city pill at the top;
   - a **second tap** on the bottom-bar Map tab while already on the city map;
   - a deliberate **pull-and-release** at maximum zoom-out, with a visible "Release to see all of Türkiye". It must never trigger by accident.
4. **First-ever open** (no saved city): the Türkiye picker. After that, the app opens in the last province.
5. **Dolmuş / minibus layer:** off by default, switched on in Layers.

## 6. Data rules
- **Unit:** the province (81).
  - Ids: the six existing ids stay (`istanbul`, `ankara`, `izmir`, `bursa`, `antalya`, `kocaeli`); the rest get plain ASCII slugs. The registry is Neon's checked 81-row table (`Neon-Province-Table-2026-12-10.csv`).
  - Plate codes 01–81 = ISO `TR-01…81`.
  - Lines get a canonical id field `province:operator_or_district:ref` (non-breaking), and a `district` where it isn't the centre, e.g. Boztram → Bozüyük.
- **Counting a line** (`health.cjs`):
  - Active (no disused/abandoned/proposed/construction tags).
  - Directions grouped by network/operator + ref, otherwise by sorted end points.
  - Bus routes over 80 km are treated as intercity and excluded.
  - **Drawable** = has a path. **Routable** = path + at least 3 stops.
  - Ferries and dolmuş lines are counted by path alone.
- **Coverage level** (`tier`, for display), counted on drawable lines:

| Tier | Rule |
|---|---|
| 1 | A timetable feed (8 provinces) |
| 2 | 10 or more lines, or urban rail |
| 3 | 1–9 lines |
| 4 | None |

- **Routing mode** (`routingMode`, kept apart from the tier):

| Mode | When | What the planner does |
|---|---|---|
| `scheduled` | Tier 1 | Today's planner, unchanged (walk links 170 m) |
| `path_only` | At least 2 routable lines, no times | Lines, stops, changes and walking; "No timetable" instead of a time. Walk links 400 m |
| `map_only` | Drawable lines but fewer than 2 routable | Lines are drawn with a "Route line only · Stops not mapped" pill. The planner says "Trip planning unavailable — stops not yet mapped in OpenStreetMap" |
| `none` | Tier 4 | No planner |

- **Labels say what exists.** For example "5 trams · No buses mapped", or "1 tram (Bozüyük) · No buses mapped", never a generic label that implies buses.
- **Freshness:**
  - Each province shows "Data as of … · Source …".
  - For timetable feeds, `publishedAt` is the portal's upload date, never `calendar.txt` (both feeds use fake far-future end dates).
  - A soft note appears after 12 months without an update.
  - A yearly spot check of 3–5 lines against the operator site, stored as `lastVerifiedAt`.
- **Ferries:** only domestic passenger ferries. Both end piers in Türkiye, or a known Turkish operator (Şehir Hatları, İDO domestic, İZDENİZ, BUDO, GESTAŞ, Kocaeli's sea lines, etc.).
  - Exclude international lines (e.g. Taşucu–Girne, Greek island ferries) and vehicle-only ferries (`foot=no` / `passenger=no`).
  - Take both `route=ferry` relations and standalone `route=ferry` ways, deduplicated by pier pair.
- **Cable cars:** urban public ones only. Ski lifts are excluded (`chair_lift`, `drag_lift`, `t-bar`, `platter`, anything with `piste:*` or inside `landuse=winter_sports`). Each teleferik is checked by hand before it is shown.
- **Trains:** local lines like Gaziray, Adaray, Marmaray and İZBAN are local rail. TCDD intercity and regional trains stay in the national intercity layer and are never counted twice.

## 7. The picker
- **Regions:** the 7 geographic regions, each the union of its whole provinces. The usual school-book assignment gives Marmara 11, Ege 8, Akdeniz 8, İç Anadolu 13, Karadeniz 18, Doğu Anadolu 14 and Güneydoğu Anadolu 9.
- **Borders:** OSM admin_level=4 (ODbL, already credited), simplified at build time into one small SVG asset. GADM is not allowed.
- **Drawing:** inline SVG, not MapLibre. It works offline and is accessible: every province is a focusable button with a name in 4 languages. The map is locked left-to-right even in Arabic.
- **The flow:**
  1. **Country:** the graphite/neon Türkiye map, 7 glowing regions, a search box (names, old names, plate codes, with or without Turkish letters, e.g. `63`, `urfa`, `Sanliurfa`, `Elazığ`/`Elâzığ`) and "Recent / Home" chips.
  2. **A tap on a region:** one GPU transform zooms in, about **half a second**, ease-out. Province borders, names, coverage dots and mode counts fade in. A **province list strip** under the map mirrors the highlight, with big tap targets for tiny provinces such as Yalova and Kilis.
  3. **A tap on a province:** a short zoom-and-fade into the city map. The province's data starts loading on finger-down.
  - **Back** steps Province → Region → Country (hardware Back, Escape, or the breadcrumb "Türkiye › Marmara").
  - **Every animation can be cut short by a tap.**
- **Slow, ambient effects (the owner's "slow animations"):**
  - A gentle opacity "breathing" glow on the region layer and the active region only, using CSS opacity on 1–2 composited layers.
  - No animated filters or dash offsets across all paths.
  - The effect pauses when a province opens, and is off under reduce-motion. Reduce-motion turns zooms into about 120 ms cross-fades.

## 8. Waves
### Wave 0: groundwork (the six cities only)
- **Move out of `index.html`, as they are:** each city's `CITIES` entry, its `BUS_ALL` part and its `CARD_IMG` part go into per-city files using the existing `transit_data/<kind>-<city>.json` pattern. `INTERCITY_LINES_JSON` goes into one national file.
- **A thin pre-start loader** picks the city exactly as `pickCityId()` does today, fetches its files (from the cache when offline), and only then starts the app. The rest of the code stays synchronous and unchanged.
- **Add `manifest.json`:** all 81 provinces with region, plate, tier, `routingMode`, `noticesMode` (`live` for the six, `none` otherwise), weather coordinates, counts and data dates. In Wave 0 only the six open; the rest are listed.
- **Caches:**
  - Keep every existing `raynet-*` cache name, so no one loses offline packs.
  - Add `raynet-recent-v1` for viewed provinces, at most 4 unpinned.
  - The current city's files are kept for offline use.
- **Gate:**
  - `npm test` and the full break-check pass.
  - On the A02: cold start no slower than V5.2, median route search ≤ 0.41 s, and a city switch fetches only that city.
  - `?city=` links, favourites, friends and offline packs all still work.

### Wave 1: the picker + 8 timetable provinces + verified rail
- The picker (section 7), the three ways in, and the first-run picker.
- **All 81 province shells:**
  - TCDD stations, airports, piers, bus terminals (otogar, from OSM) and weather;
  - the explicit "No live alerts" state;
  - the Tier 4 note: "local buses aren't in open data yet", with an "Improve on OpenStreetMap" link.
- **Konya and Gaziantep from their GTFS feeds** (Tier 1).
- **Verified rail:**
  - Adana M1, Eskişehir EsTram, Kayseri, Samsun, Gaziantep T1–T3 + Gaziray, Bilecik Boztram (Bozüyük), and Sakarya Adaray.
  - Adaray only once its current timetable and the Adapazarı Gar closure are confirmed from Sakarya's own site.
  - Not before they open: Konya Metro, Mersin Metro, Gebze–Darıca.

### Wave 2: nationwide OSM
- **The weekly extraction:**
  - Geofabrik Turkey PBF with `@osmix/pbf` (MIT, v0.0.10), falling back to regional Overpass queries.
  - The drawable/routable split, `path_only` and `map_only`.
  - The ferry rules, the ski-lift exclusion, the dolmuş layer, Malatya's trolleybus.
- **Decide here,** once the 81-province data size is measured: whether generated data stays on `main` or moves to a data branch or release asset.

### Wave 3: timetables
- Check the official open-data portals of the big Tier 4 metropolitan cities first (Erzurum, Van, Şanlıurfa, Hatay, Mersin), then others.
- A feed is added only after its licence is read, and it is dated.
- An in-app "report stale data" link.

## 9. Testing
- **A fast data check over all 81 provinces,** under 2 minutes:
  - valid coordinates;
  - non-empty paths;
  - unique ids;
  - 4 language names;
  - tier and `routingMode` consistent with the counts;
  - dates present.
- **The full suite** runs on the six cities plus one province per tier: Konya (1), one Tier 2/3 OSM province, Batman (`map_only`), Bayburt (4).
- **The A02 bench** for each wave.

## 10. Left to the builder
- Exact file names inside the `<kind>-<city>.json` pattern, and the loader's form, as long as the gate holds.
- The SVG simplification tolerance and asset layout (target tens of KB).
- Exact easing curves and glow values within the limits above.
- Province names in Arabic and French: seeded from OSM `name:ar` / `name:fr`, frozen in a reviewed file, and never overwritten by the weekly run.

## 11. Still to check before it ships
- Boztram's details (Neon: 20 stops, about 12 km, since 2022; `bozuyuk.bel.tr`).
- Adaray's timetable and the Adapazarı Gar closure.
- That ULASAV is reachable (it didn't answer from here).
- Neon's ferry operator list. As written it "excluded" İZDENİZ, BUDO, GESTAŞ and others, which are domestic passenger ferries that should be included. Only international and vehicle-only lines are excluded.
