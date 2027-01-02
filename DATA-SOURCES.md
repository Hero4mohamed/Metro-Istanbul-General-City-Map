# Data sources and their terms

The **code** in this repository is MIT (see `LICENSE`). The **data** is not — it comes from
several third parties on different terms, and some of those terms follow the data when you
redistribute it.

> **This is a record of what each provider states, not legal advice.** Two questions below are
> flagged as needing a qualified Turkish lawyer, and neither should be treated as settled.

## Summary

| Source | Used for | Stated terms | Attribution shown in-app |
|---|---|---|---|
| **OpenStreetMap** (via Overpass) | Rail, tram, ferry and funicular geometry; station positions; Ankara/İzmir/Bursa/Antalya bus routes; **every named street, district, neighbourhood, landmark, shop, café, pharmacy, school, mosque and so on that the search runs on, on the device** (`places-<city>.json`, refreshed monthly by `places.yml`; the processor assigns each place to its district and neighbourhood by point-in-polygon and ranks well-known ones, with a Wikidata entry, higher); **forest, park, campus and airport outlines** painted into the basemap (`landuse-<city>.json`, refreshed monthly by `landuse.yml`) | ODbL 1.0 — attribution **and share-alike** | yes, map credit |
| **OpenFreeMap** (tiles.openfreemap.org) · **OpenMapTiles** schema | The day and night basemaps: vector tiles of OpenStreetMap data, drawn on the device by MapLibre in the app's own palette (`transit_data/src/08-basemap-vector.js`), so names are real text that grows as you zoom and can be thinned out, not a picture. Only the tile files and a small index naming the current data version are fetched; nothing about the user is sent. Tiles stop at zoom 14 and are enlarged beyond that | Free, no key, commercial use stated as allowed, attribution required and shown (its own site, checked 24 Oct 2026). **No SLA** ("I don't offer SLA guarantees or personalized support"); its software is MIT-licensed open source and the public instance can be replaced by a self-hosted one, which a release with real traffic should do (see *Basemap provider risk*) | yes, map credit: OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors |
| **Esri** World Street Map | The **fallback** day and night basemap, used only when the device cannot draw the vector map (no WebGL) or its tiles cannot be reached. The tiles are **recoloured in the browser** into the app's own palette (see `transit_data/src/08-basemap.js`); only Esri's original tiles are fetched and cached, never the recoloured result. Anonymous use of this endpoint in a commercial app is **not something Esri's published terms clearly grant**, which is one reason it is no longer the default | Esri's published terms for its basemap tile services; the keyless endpoint is used as published | yes, map credit: © Esri, HERE, Garmin, USGS, © OpenStreetMap contributors |
| **Esri / Maxar / Earthstar** | Satellite imagery layer | Esri World Imagery terms of use | yes, map credit |
| **İETT** (via İBB Open Data) | İstanbul bus routes, stops and GTFS timetables | İBB Open Data portal terms | yes, "İETT GTFS" on the bus panel |
| **İBB Open Data** | Station registry, lift/escalator counts, live arrivals | İBB Open Data portal terms | yes |
| **İETT live bus positions** (`api.ibb.gov.tr`, İBB Open Data, SOAP method `GetHatOtoKonum_json`) | Since V4.5.1: **where the buses of the open İstanbul line are**, each with the time İETT heard from it and where it is heading. İETT's server answers neither a web page (no CORS header) nor Cloudflare (measured 12 Nov 2026), so the app asks its own relay (`relay/`): a Cloudflare Worker fed by a script on a computer in Türkiye, which asks İETT only about lines people have open. Positions older than ten minutes are dropped; nothing is stored beyond ten minutes; with no feeder the app shows no buses and says so | İBB Open Data portal terms (CC BY 4.0 with the attribution line shown on the Credits page) | yes: on the live strip of the bus panel, and on the Credits page |
| **İzmir Metropolitan Municipality Open Data** (acikveri.bizizmir.com; live service `openapi.izmir.bel.tr`) | İzmir's bus lines, stops and route geometry (fetched at build time by `fetch-izmir-bus.cjs`), and, since V4.5, **the live positions of the buses of the bus line that is open** (dataset "Hatta Ait Otobüslerin Anlık Konum Bilgileri", `/api/iztek/hatotobuskonumlari/{line}`, anonymous, CORS-open, asked from the browser about every 20 s while a line is open; nothing is stored). The service lists some buses several times with frozen positions and no time: a bus listed at several places is drawn only at the one seen to change, and a bus that has not changed place for 2 minutes is drawn as standing (`transit_data/src/16c-live-buses.js`) | İzmir Metropolitan Municipality Open Data Licence = **CC BY 4.0** (commercial use allowed, attribution required; read 11 Nov 2026 at acikveri.bizizmir.com/tr/license). The provider does not guarantee the data or its continuity | yes: on the live strip of the bus panel, and on the Credits page |
| **Trabzon Büyükşehir Belediyesi Open Data** (acikveri.trabzon.bel.tr) | Trabzon's 117 bus lines: route geometry (`otobus_hat.geojson`) and stops (`otobus_durak.geojson`), 31 Mar 2026, fetched by `fetch-opendata-bus.cjs` and processed by `process-opendata-bus.cjs` into `transit_data/opendata/trabzon.json` (V6.0.2b). The portal does not say which stops a line uses, so a direction is given the stops within 20 m of its route on the right-hand side, in ride order | Trabzon Açık Veri Lisansı: commercial use allowed, attribution with a link to the licence required (read 14 Dec 2026 at https://acikveri.trabzon.bel.tr/license); no guarantee of accuracy or continuity | yes: province note, bus list, Credits page |
| **Balıkesir Büyükşehir Belediyesi Open Data** (acikveri.balikesir.bel.tr) | Bus routes (`bttas_guzergahlari.kml`) and the stop list with the lines that use each stop (`btt-duraklar.xlsx`), 8 Jan 2025; a route is used only when the stop list names it, and Bandırma stays on OpenStreetMap (`transit_data/opendata/balikesir.json`, V6.0.2b). The portal's fare table (Jan 2025) is not used | Balıkesir Açık Veri Lisansı: commercial use allowed, attribution with a link to the licence required (read 14 Dec 2026 at https://acikveri.balikesir.bel.tr/license); no guarantee of accuracy or continuity | yes: province note, bus list, Credits page |
| **Adana Büyükşehir Belediyesi transport portal** (ulasimbilgi.adana.bel.tr) | Adana Metro M1: the 13 stations' names and order, and the timetable (30 Oct 2026) from the API its own metro page reads, fetched by `fetch-adana-metro.cjs`; `rail-timing.cjs` turns the weekday departures into hours, gaps between trains and a speed from its own Hastane → Cumhuriyet ride time (V6.0.2c). Station positions are OSM's (the portal's are rounded). The portal's fares link answers 404, so M1 shows no fare | No reuse licence stated; the owner accepted using the published timetable with credit (14 Dec 2026) | yes: province note, Credits page |
| **Sakarya Büyükşehir Belediyesi Ulaşım Portalı** (ulasim.sakarya.bel.tr) | ADARAY A1: the five stations Mithatpaşa – Arifiye and the timetable from 13 Dec 2026 (16 trips each way, every day), read from the page by hand into `transit_data/sakarya-adaray-timetable.json` (V6.0.2c). No ride time is published, so the speed is an estimate. The portal's API refuses requests that do not come from its own page, and TurkMaps does not get round that. The ADARAY fare there (28 ₺) is not used: Sakarya's buses are not priced, and one city-wide table would price them at ADARAY's fare | No reuse licence stated; the fare page says its tariffs are for information and are not to be copied | yes: province note, Credits page |
| **EsTram** (estram.com.tr) | The nine Eskişehir tram lines and their two ends (timetable page, in text), their numbers (line scheme), and the fare (Ücret Tarifesi, read 14 Dec 2026). Tracks and stop positions are OpenStreetMap's; each line's stops are the OSM stop points along its route between the two ends (`rail-lines.cjs`, V6.0.2c): EsTram's own per-line lists are pictures | No reuse licence stated; facts only | yes: province note, fare note, Credits page |
| **Şehir Hatları** (sehirhatlari.istanbul) and **Dentur Avrasya** (denturavrasya.com) | İstanbul boat fares: Şehir Hatları's Vapur Hatları tariff (line fares and transfer prices) and the prices on Dentur's Üsküdar – Beşiktaş and Üsküdar – Kabataş pages, read 23 Dec 2026 by hand into `cities.json` | none stated for the prices; numbers only are used | yes, named in the fare note |
| **İETT service notices** (`api.ibb.gov.tr`, İBB Open Data) | Bus detours, delays, cancelled departures and terminal changes, **read live in the browser** (CORS-open SOAP method `GetDuyurular_json`; nothing is stored in this repository). A detour is drawn on the route only when both stops it names are found on that route's stop list, in order; everything else is shown in İETT's own words | İBB Open Data portal terms | yes, "İETT" on the announcement and the bus panel |
| **Şehir Hatları announcements** (sehirhatlari.istanbul) | Ferry timetable changes, extra and cancelled trips, scraped by `scrape-ferry.cjs` and kept only while their own dates say they matter. The page keeps its text in an ASP.NET view-state (not a documented interface), so a page that cannot be read gives no notice, never a wrong one. Translated into English, Arabic and French by whole-sentence templates for the shapes the operator keeps using (timetable change, event re-routing, cancellation, extra trips, season change, a stop added or restored); every time and date is carried across by capture and a translation whose numbers differ from the original is rejected. Wording the templates do not know (a card-check reminder, an assembly call) stays in the operator's Turkish, labelled as such | No published open-data licence | yes, linked to the announcement |
| **Boats in Tourist mode** (V6.8, `transit_data/boats.json`): Şehir Hatları's timetable pages (Kabataş – Adalar, Adalar – Beşiktaş, Bostancı – Adalar, Rumelikavağı – Eminönü, the short and the long Bosphorus tour) and its two price pages; short facts about the four islands from Adalar Belediyesi (adalar.bel.tr); public holidays from law 2429 (mevzuat.gov.tr) | Times and prices, copied by `boat-times.cjs` (run by hand; nobody types a time), each with its page and the day it was read (2 Jan 2027). Hidden 90 days after that, when the app points to the official page instead. Texts are our own words; the lines on the map are our own, drawn over water between the piers | Facts only | yes, links and the date at each trip |
| **Tourist walks** (V6.3 Old City, V6.6 Beyoğlu and Galata, V6.7 the bazaars, `transit_data/walks.json`): the Fatih district governor (fatih.gov.tr: the Book Bazaar), the ministry's museum pages (muze.gov.tr: Galata Tower, Galata Mevlevi Lodge), Sent Antuan Bazilikası (sentantuan.com), visit.istanbul (İBB; the Camondo Stairs), Yerebatan Sarnıcı (yerebatansarnici.gov.tr), T.C. Kültür Portalı (kulturportali.gov.tr), Millî Saraylar (millisaraylar.gov.tr), İBB İstanbul Senin Haber (istanbulseninhaber.ibb.istanbul), Ayasofya-i Kebir Cami-i Şerifi (ayasofyacamii.gov.tr), Fatih Belediyesi (fatih.bel.tr), Diyanet (holiday dates) | Prices, opening hours, closed days, dates and short facts of the eight, the seven and the three new stops, each with its page and the day it was read (23 and 25 Dec 2026). A price or an hour is hidden 90 days after it was read. Texts are our own words. The walking lines are OpenStreetMap paths, routed once by FOSSGIS's public service (routing.openstreetmap.de) and stored; the phone never asks it for them | Facts only; © OpenStreetMap contributors for the lines | yes, "Official page" and the date at each stop; map credit |
| **Tourist mode** (V6.5, `transit_data/tourist.json`): the ministry's museum pages (muze.gov.tr), T.C. Kültür Portalı (kulturportali.gov.tr), Kültür ve Turizm Bakanlığı (basin.ktb.gov.tr), Millî Saraylar (millisaraylar.gov.tr), İBB (istanbulseninhaber.ibb.istanbul, visit.istanbul), Sarıyer, Üsküdar and Kadıköy municipalities, İstanbul Modern, Miniatürk, Panorama 1453, Zorlu Center; İçişleri Bakanlığı (112) and Göç İdaresi (157) | Prices, hours, closed days and short facts of 22 more places, and the two help numbers, each with its page and the day it was read (24 Dec 2026). Prices and hours are hidden 90 days after that. Prices stay in the currency the page uses (euros at the ministry's museums). Texts are our own words. No official price could be confirmed for Chora and İsfanbul, and the app says so | Facts only | yes, "Official page" and the date at each place |
| **metro.istanbul** | Live service disruptions (scraped); the Vision tab's project facts (contractor, cost, stations) from its public project pages | No published open-data licence | yes, source linked |
| **Municipal, ministry and press sources** (EGO, İzmir BB, Bursa BB, Kocaeli BB, news reports) | Vision tab status, progress and opening targets, read by hand and cited per entry with an as-of date in `planned-registry.json` | n/a: facts cited, nothing copied or scraped | yes, each source linked in the line panel |
| **Kocaeli Büyükşehir / UlaşımPark** | Kocaeli bus routes (scraped from published route pages) | No published open-data licence | yes, operator named |
| **TCDD Taşımacılık** | Intercity rail lines | No published open-data licence | yes |
| **Photon** (komoot) | Optional top-up only: when the offline places file has fewer than two answers, or the query has a number in it (a house number is the one thing the file does not hold), what the user typed (plus the city centre, never their own position) is sent here for what the file cannot hold, such as a house number or a shop that opened last week. Also used for "what is near" searches (the coordinates searched around are sent, the user's own position for "near me"). **Off until the person allows "Online look-ups"** (Settings → Search & privacy, or the one-time privacy notice; V4.3). **Not a dependency**: its own README says heavy use "will be throttled or completely banned" and it promises no availability, so nothing relies on it. A commercial release should self-host Photon, use a paid geocoder, or ship with this off | Free for reasonable use, no guarantee; underlying data ODbL; software Apache-2.0 | yes |
| **Open-Meteo** (forecast + air-quality services) | The Weather tab, for every city: now, the next 24 hours and 7 days for the city centre and each district, plus the European Air Quality Index. One request per refresh (all places at once), nothing stored. The "hints" on the card (rain, gusts, heat, frost, UV, poor air) are arithmetic on those numbers with the thresholds written in the code and tests; they are labelled as not being warnings, and link to the State Meteorological Service for the official ones | Free for non-commercial use, CC-BY 4.0 | yes |
| **Frankfurter** (api.frankfurter.dev, V6.4) | Exchange rates for the day total of the tourist walk: its daily blend of central-bank reference rates for 40 currencies. Asked at most once a day and only after a visitor picked a second currency; the request is the same for everyone. IRR and DZD are left out: the rate people really get is far from the official one. Rates older than 30 days are not shown | Free, no key, commercial use and storing allowed for blended rates (FAQ on frankfurter.dev, read 23 Dec 2026) | yes: Credits page |
| **İstanbulkart** (istanbulkart.istanbul/ucretler-limitler) | The price of a new card, 165 TL (read 23 Dec 2026; hidden after 23 Mar 2027) | No reuse licence stated; one fact, with a link | yes, beside the price |
| **OSRM** (routing.openstreetmap.de, run by FOSSGIS) | Walking-leg geometry refinement: the start and end of each walking part of a planned trip (which can be the user's own position) are sent. **Only after the person allows "Online look-ups"** (off by default, V4.3); without it a walk keeps its straight-line estimate. **V6.4:** the tourist walk's "back to the route" also asks it for the way from the person's position to the next stop, only after telling them so and a tap to agree, whatever the look-ups setting. Its about page asks for at most one request a second, no heavy use, the attribution and a "fix the map" link (now in the map credit). **V6.5:** the owner supplied the full FOSSGIS terms of use (24 Dec 2026); the limit of one request a second is now kept by the app itself (`fetchFoot` waits for the next free second), and the attribution, the "fix the map" link and a contact address were already there | Public demo server, no SLA; ODbL data | yes |
| **Leaflet** 1.9.4 | Map rendering. Shipped in `vendor/leaflet/` (until V4.3 it was loaded from unpkg.com on every visit, which told that host the visitor's address); the version and a hash of each file are recorded in `vendor/README.md` and a test fails if a file changes without the record | BSD-2-Clause (`vendor/leaflet/LICENSE`) | in the map credit |
| **Inter** · **Space Grotesk** · **JetBrains Mono** | The app's three typefaces, shipped in `vendor/fonts/` as WOFF2 files (until V4.3 they were loaded from Google Fonts on every visit, which told Google the visitor's address — now removed, and the policy no longer allows either Google host) | SIL Open Font License 1.1 (`vendor/fonts/LICENSE-OFL.txt`) | on the credits page |
| **MapLibre GL JS** 4.7.1 · **maplibre-gl-leaflet** 0.0.22 | Draws the vector basemap inside the Leaflet map. Shipped in `vendor/` (not loaded from a CDN) with the version and a hash of each file recorded in `vendor/README.md`; a test fails if a file changes without the record | BSD-3-Clause · BSD-2-Clause (licence files in `vendor/maplibre/`) | no |
| **Noto Sans** (as MapLibre glyph files) | The typeface of the map's names, shipped in `vendor/glyphs/` so every name draws offline and a cold start never waits on a font server | SIL Open Font License 1.1 (`vendor/glyphs/LICENSE-NotoSans-OFL.txt`) | no |

## The two things that actually need a decision

**1. ODbL share-alike on the derived data.** A large part of `transit_data/` is a *derived
database* of OpenStreetMap: the stitched line geometry, station registry, and the Ankara bus
graph. ODbL requires that a derived database be offered under ODbL. In practice this repository
already publishes that data openly, which is consistent with it — but "the code is MIT" must not
be read as placing the data under MIT, which is why `LICENSE` says so explicitly. **Whether the
current arrangement fully satisfies ODbL §4.4 is a question for a lawyer**, particularly if the
project is ever monetised or a data file is reused elsewhere.

**2. Scraped operator content.** The disruption text from metro.istanbul, and the Kocaeli route
pages, are scraped from sites with no published open-data licence. The app stores only short
factual service statements, attributes the source, links back, and refreshes rather than
archiving. That is a narrow and conventional use, **but it rests on no explicit permission**. If
this becomes a public product with real traffic, this is the item to raise with a lawyer first,
and the cleaner path is to ask İBB and Kocaeli BB for permission or an API.

## Tile usage policy

Esri's and OpenStreetMap's tile policies prohibit bulk downloading. The offline feature is
deliberately built to respect this: it caches only tiles the user has actually viewed, the
"Save this area" action is user-initiated and capped (~340 tiles for the current view across
four zoom levels), and the cache is LRU-trimmed at 3,000 tiles. Do not raise those limits
without re-reading the providers' terms.

The vector map keeps its tiles the same way, in a cache of its own (`raynet-vtiles-v1`, trimmed at
3,000 files). OpenFreeMap states its limit for apps that keep tiles offline: at most 3,000 tiles or
50 MB, at most 4 requests in parallel, and larger downloads by arrangement with the operator.
"Save this area" stays inside that: it asks for the tile each view will use, once, with four
requests at a time, so saving a screenful fetches about seventy small files (about 2 MB, measured on
Bursa) instead of hundreds of pictures. (A browser cannot set its own User-Agent, which the
operator also asks for; the page's own origin is what the service sees. Another reason to host the
tiles for a release.)
A vector tile's address carries its data version, so a saved tile is never stale; the small index
that names the current version is read from the network whenever there is one.

## Third-party services the browser contacts

Every host the app can reach at run time is enumerated in the Content-Security-Policy emitted by
`transit_data/build.cjs`. Nothing else can be contacted, by design. Since V4.3 that list no longer
includes any CDN or font host: Leaflet and the three typefaces ship with the app (`vendor/`).

What each host is sent is written, for people, in `legal/privacy.html` (and `.tr.html`), and
`test/legal.test.cjs` fails if a host the policy allows is missing from that page. In short:

- **Always, as part of showing the app:** the page host (GitHub Pages), the map tiles
  (OpenFreeMap; Esri for the satellite layer and the fallback map), İBB (the station you open
  for its timetable; bus notices), Open-Meteo (the city and district centres, never the user's
  own position) and Overpass (the route number of a bus line whose shape is not shipped). These
  see an IP address and browser details, like any host.
- **Only after the person says yes to "Online look-ups"** (off by default since V4.3, asked once
  by a notice and changeable in Settings): **Photon** gets the text typed into a place search
  with the city centre, and the coordinates a "what is near" search is centred on, which is the
  person's own position for "near me"; the **OSRM routing server** (`routing.openstreetmap.de`)
  gets the two ends of each walking leg of a planned trip, which can also be the person's own
  position. **Exception since V6.4:** in the tourist walk, "back to the route" sends the person's
  position and the next stop to the same server after its own explanation and a tap to agree. (Before V4.3 both were on by default and the routing call was not mentioned
  anywhere, and this section claimed no location was transmitted: that was wrong.)
- **Only while the Environment tab is open (V4.9):** **AWS Terrain Tiles**
  (`elevation-tiles-prod.s3.amazonaws.com`, Terrarium PNG, an AWS open dataset made by Mapzen/Tilezen, no key) gets
  requests for the terrain tiles of the area on screen. Checked 19 Nov 2026: HTTP 200 with `Access-Control-Allow-Origin: *`;
  the `elevation-tiles-prod-eu` mirror answered 403 and is not used. The tiles blend many sources, so the app shows the
  maker's whole required credit list (`tilezen/joerd/docs/attribution.md`): Mapzen; ArcticDEM; Australia (Geoscience
  Australia); Austria (DGM Österreich); Canada (Open Government Licence – Canada); Europe (Copernicus EU-DEM); Global
  ETOPO1 (NOAA); Mexico (INEGI); New Zealand (LINZ); Norway (Kartverket); United Kingdom (Environment Agency); United
  States 3DEP and global GMTED2010 and SRTM (USGS). The exact wording is in the credits page and in the tab's own
  "Terrain credit". The 3D buildings come from the OpenFreeMap tiles above (`building` layer, `render_height`), not from a
  new service.
- **Only if the person pastes their own Anthropic API key:** their assistant questions and the
  key go to `api.anthropic.com`. The key is stored only in that browser and is never committed,
  bundled or sent anywhere else.

The app sets no cookies, has no analytics or advertising and uses no IndexedDB or session
storage; the keys it does write to local storage are listed in `legal/storage.html`, and
"Delete all my data on this device" (Settings > Search & privacy) removes them, the offline
copies and the service worker, and nothing else at that address.

## If you reuse this

- **Code**: MIT, keep the notice.
- **OSM-derived data**: ODbL, keep the attribution and honour share-alike.
- **Operator data** (İETT, İBB, metro.istanbul, Kocaeli, TCDD): go to the source. Do not assume
  this repository's copy grants you anything.

## Why Bursa and Antalya have rail but no buses

Not an oversight, and not worth re-investigating without new information. Probed 2026-08-22,
with İzmir's portal as a control so that a local network or TLS problem could be told apart
from a genuinely missing feed:

| Endpoint | Result | Reading |
|---|---|---|
| `acikveri.bursa.bel.tr`, `data.bursa.bel.tr`, `openfiles.bursa.bel.tr` | DNS does not resolve | these hosts do not exist |
| `www.bursa.bel.tr` | 200 | the site is up; its only data link is one meteorology page |
| `acikveri.antalya.bel.tr` | resolves, never answers | portal host exists but is unreachable |
| `ulasim.antalya.bel.tr` | 200 | a DataTables web app — timetables behind a UI, not a feed |
| `api.transit.land` (both cities) | 401 | needs an API key |
| `acikveri.bizizmir.com` (control) | 200 | so the path out is fine |

So neither city publishes an open bus feed that can be fetched. İzmir does, and is now wired in
at operator depth. The remaining route for Bursa/Antalya would be scraping the transport sites
the way Kocaeli was scraped — possible, but unlicensed and fragile, so it is a deliberate
choice not taken rather than a gap nobody looked at.

## Basemap provider risk

CARTO withdrew keyless access in September 2026 by serving an "API KEY REQUIRED" placeholder
image with HTTP 200 for roughly a third of tiles — a failure no status code can see. The app is a
public static site, so a provider that needs a key cannot be used at all (a key in the page is a
key given away). Esri's endpoints are keyless today and the same thing could happen to them.

`npm run check-tiles` (and the daily *Basemap health* workflow) is the alarm: it hashes a grid of
tiles over inland İstanbul and fails if any image repeats, because a placeholder is the same
bytes everywhere and a real map never is. A green run means "not serving placeholders right
now", not "healthy" — the CARTO degradation was intermittent. It watches the Esri raster
tiles, which are now the fallback; the vector map's equivalent failure is a tile service that
does not answer, which the page already handles by switching to the raster map after the first
tile errors (`vecFallback` in `08-map.js`).

**The vector map's provider.** OpenFreeMap's public instance promises no availability (it says so,
and mentions a possible paid plan). That is fine for a project like this one and not for an app people *depend on*.
Before a Play Store release with real traffic, host the tiles yourself — OpenFreeMap's own
software is open source and publishes how, and the style in `08-basemap-vector.js` reads the tiles
from one constant (`VEC_TILEJSON`) — or buy a vector-tile plan from a provider that signs a
service agreement. Nothing else in the app changes: the style asks only for the standard
OpenMapTiles layers, which any such provider serves.
