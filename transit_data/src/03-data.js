/* ===========================================================================
   TURKMAPS  ·  Leaflet edition
   Real OSM-derived geometry for the entire metropolitan rail network plus the
   Metrobüs BRT, rendered on real map tiles, with live carriage simulation,
   predictive arrivals, and Dijkstra trip planning.
   =========================================================================== */

/* --- Network dataset (injected from OpenStreetMap-derived build) --- */
const NETWORK = CITY.lines.concat(INTERCITY_LINES_JSON);
/* --- Bus directory: every İETT line {ref,from,to,id,op} (geometry fetched on demand) --- */
const BUS_ALL = { [window.__TM.id]: window.__TM.bus };                     // { city: [routes] }
const BUS_OPERATOR = CITY.busOperator || '';      // İETT, UlaşımPark, …
const BUS_DIR = HAS.bus ? (BUS_ALL[CITY_ID] || []) : [];
/* --- Live disruptions: faults / closures / suspensions (editable transit_data/disruptions.json) --- */
let DISRUPTIONS = HAS.disruptions ? __DISRUPTIONS_JSON__ : [];   // baked-in fallback; overridden by the live fetch below
let DISR_FERRY_CHECKED = null;  // ms: the same for the ferry page, which can be read without the rail page (V4.5.2); null = as DISR_CHECKED
let DISR_CHECKED = null;        // ms: when the rail/ferry notices were last read from the status page (disruptions-status.json); null = unknown
let SURFACE_NOTICES = [];       // live İETT bus notices (İstanbul only); empty until the feed and the bus data have both arrived
/* --- Upcoming line openings: curated İBB projected launch dates (subject to change). Shown as
       "coming soon" cards in the announcements panel; auto-hide once the projected date passes. --- */
const OPENINGS = HAS.openings ? __OPENINGS_JSON__ : [];
/* --- Bus routing graph: per İETT line ordered stops [[lat,lng,name],...] for the trip planner --- */
/* İETT GTFS bus graph + schedules are ~3.1 MB — 85% of the whole app — so they are NOT baked
   in. They are fetched from transit_data/bus-data-<city>.json right after first paint (see
   loadBusData in the boot section): the map is interactive in a fraction of the time, and
   bus routing/schedules light up seconds later. Until then both stay empty and every
   consumer (busDirs, siblingBuses, busScheduleHTML, planner) degrades gracefully. */
let BUS_GRAPH = [];   // İETT GTFS: per line per direction {ref,dir,head,stops}
let BUS_SCHED = {};   // İETT GTFS departure schedules {ref:[{dir,head,wd,sat,sun}]}
let BUS_GEOM  = {};   // real road shape per bus ref: [[ [lat,lng]… ], …] (baked, no live fetch)
/* Road geometry is the larger half of the bus payload (0.66 MB gzipped for İstanbul against
   0.48 MB for graph+schedules) and is only read when a specific route is drawn, which most
   visitors never do. It is therefore fetched on first use rather than with the rest. Cities
   with no baked geometry never request it, and a failure is remembered so a route draw does
   not retry on every click — the stop-polyline fallback already covers that case. */
let busGeomPromise = null;
function ensureBusGeom(){
  if (busGeomPromise) return busGeomPromise;
  busGeomPromise = fetch('transit_data/bus-geom-' + CITY_ID + '.json')
    .then(r => r.ok ? r.json() : null)
    .then(g => { if (g) BUS_GEOM = g; return BUS_GEOM; })
    .catch(() => BUS_GEOM);           // offline, or a city that ships none
  return busGeomPromise;
}
let busReady = false;
let busReadyResolve;
const busDataPromise = new Promise(res => { busReadyResolve = res; });
const BUS_COLOR = '#E8A33D';
// bus directions available for a line ref (0/1 = the two directions, from the GTFS graph)
function busDirs(ref){ return BUS_GRAPH.filter(l=>l.ref===ref); }
// typical headway (min) for a ref across directions/day-types — for a compact "every ~N min" label
function busHeadway(ref){ const s=BUS_SCHED[ref]; if(!s) return null;
  const hs=[]; for(const d of s) for(const k of ['wd','sat','sun']) if(d[k]&&d[k].hw) hs.push(d[k].hw);
  if(!hs.length) return null; hs.sort((a,b)=>a-b); return hs[Math.floor(hs.length/2)]; }
/* --- Official Metro İstanbul station registry [[Id,LineName,lat,lng,Name],...] — resolves a
       clicked station to its official ID for EXACT scheduled departures (api.ibb.gov.tr, CORS-open) --- */
const MI_STATIONS = HAS.miStations ? __MISTATIONS_JSON__ : [];
/* --- Step-free / accessibility per station: İBB open data (elevator + escalator counts)
       merged with OpenStreetMap wheelchair tags. {name,elevators,escalators,size,district,wheelchair,stepFree}. --- */
const ACCESS_RAW = HAS.access ? __ACCESS_JSON__ : [];
/* Where every shipped dataset came from and when, measured at build time. The app uses this
   to say what it knows and how well it knows it, rather than presenting a community-mapped
   route and an operator timetable with the same confidence. */
const PROVENANCE = __PROVENANCE_JSON__;
/* V4.6.3: the PUBLIC Firebase web config ({apiKey, projectId}), or null until the project is set up (build.cjs checks it) */
const FIREBASE = __FIREBASE_JSON__;
/* --- curated İstanbul landmarks for the "Explore" layer (real places; the app computes the
       nearest station + walk). {name,cat,lat,lng} --- */
const ATTRACTIONS = CITY.attractions || __ATTRACTIONS_JSON__;
const ATTR_CAT = { historic:'🏛️', mosque:'🕌', palace:'👑', museum:'🖼️', market:'🛍️', viewpoint:'🌆', park:'🌳', waterfront:'🌊', landmark:'📍', tower:'🗼' };

/* --- line kind metadata: travel speed (km/h) + render style --- */
const KIND = {
  subway:   { speed:70, weight:4.5, dash:null,    label:"Metro" },
  marmaray: { speed:95, weight:5,   dash:null,    label:"Marmaray" },
  suburban: { speed:80, weight:4,   dash:null,    label:"Banliyö (Suburban)" },
  tram:     { speed:32, weight:3.5, dash:null,    label:"Tram" },
  funicular:{ speed:28, weight:3.5, dash:null,    label:"Funicular" },
  cable:    { speed:14, weight:3.5, dash:null,    label:"Cable Car" },
  metrobus: { speed:42, weight:3.5, dash:"7,6",   label:"Metrobüs (BRT)" },
  ferry:    { speed:26, weight:1.5, dash:"1,7",   label:"Ferry (Vapur)" },
  intercity:{ speed:200,weight:3,   dash:null,    label:"Intercity (TCDD)" }
};
const GROUP_ORDER = ["subway","marmaray","suburban","tram","funicular","cable","metrobus","ferry","intercity"];
const DWELL = 4;             // seconds dwell at each station (sim time)
const TRANSFER_MIN = 4;      // walking-transfer penalty (minutes)
// typical Metro İstanbul service hours / headways (per mode)
const SCHEDULE = {
  subway:   { hours:'06:00 – 00:00', freq:'every 4–10 min' },
  marmaray: { hours:'06:00 – 00:00', freq:'every 5–15 min' },
  suburban: { hours:'06:00 – 00:00', freq:'every 15–30 min' },
  tram:     { hours:'06:00 – 00:00', freq:'every 5–10 min' },
  funicular:{ hours:'07:00 – 00:00', freq:'every 3–5 min' },
  cable:    { hours:'08:00 – 22:00', freq:'every 5–10 min' },
  metrobus: { hours:'24 hours',      freq:'every 1–4 min' },
  ferry:    { hours:'06:30 – 21:00', freq:'every 15–40 min' }
};
// Per-line accurate timings: commercial speed (km/h) drives realistic live ETAs;
// peak–offpeak headway (min) drives how often trains arrive + the panel frequency.
/* Route planner B (C1): `spd` is also the speed the ROUTE PLANNER rides a line at (routeRideSpeed below). It is a commercial
   speed, so it already contains the stops. Each İstanbul value was checked on 23 Nov 2026 against the operator's published
   one-way run time: implied speed = OUR line length (the sum of the station `_s` gaps the planner rides) ÷ that time. A value
   more than 10% off was replaced by the implied speed, with the source beside it; "checked" means within 10%, left as it was;
   "unverified" means no published run time was found, left as it was. metro.istanbul pages = Metro İstanbul "Hat Detay". */
const LINE_TIMING_IST = {
  'M1A':{spd:34,peak:5,off:10},     // checked: 35 min, metro.istanbul HatDetay?hat=M1A, read 2026-11-23 (19.81 km -> 34.0 km/h)
  'M1B':{spd:30.2,peak:6,off:10},   // published: 25 min, metro.istanbul HatDetay?hat=M1B, read 2026-11-23 (12.58 km -> 30.2 km/h; was 34)
  'M2':{spd:38,peak:4,off:9},       // checked: 32 min, metro.istanbul HatDetay?hat=M2, read 2026-11-23 (19.16 km -> 35.9 km/h)
  'M2S':{spd:30,peak:6,off:12},     // unverified: the Sanayi–Seyrantepe shuttle has no published run time (M2 page gives only its 8.5-min headway)
  'M3':{spd:35,peak:5,off:10},      // checked: 44 min, metro.istanbul HatDetay?hat=M3, read 2026-11-23 (25.39 km -> 34.6 km/h)
  'M4':{spd:38,peak:4,off:8},       // checked: 52 min, metro.istanbul HatDetay?hat=M4, read 2026-11-23 (32.74 km -> 37.8 km/h)
  'M5':{spd:33.5,peak:4,off:8},     // published: 50 min, metro.istanbul HatDetay?hat=M5, read 2026-11-23 (27.91 km -> 33.5 km/h; was 38)
  'M6':{spd:24.9,peak:6,off:10},    // published: 7 min, metro.istanbul HatDetay?hat=M6, read 2026-11-23 (2.91 km -> 24.9 km/h; was 30)
  'M7':{spd:31.5,peak:5,off:9},     // published: 36 min, metro.istanbul HatDetay?hat=M7, read 2026-11-23 (18.88 km -> 31.5 km/h; was 36)
  'M8':{spd:31.9,peak:5,off:9},     // published: 26 min, metro.istanbul HatDetay?hat=M8, read 2026-11-23 (13.81 km -> 31.9 km/h; was 38)
  'M9':{spd:36,peak:6,off:10},      // checked: 26 min, metro.istanbul HatDetay?hat=M9, read 2026-11-23 (16.70 km -> 38.5 km/h)
  'M11':{spd:72.1,peak:8,off:12},   // published: Halkalı–Gayrettepe 57 min, uab.gov.tr (Ministry of Transport) news 17 Jun 2026 "Türkiye'nin en uzun metro ringinin son halkası tamamlandı", read 2026-11-23 (68.50 km -> 72.1 km/h; was 50)
  'Marmaray':{spd:42,peak:5,off:12}, // published: Gebze–Halkalı 108 min, uab.gov.tr news 25 Jul 2023 "Marmaray Avrupa kıtası nüfusundan daha fazla yolcu taşıdı", read 2026-11-23 (75.65 km -> 42.0 km/h; was 50)
  'B2':{spd:36.9,peak:15,off:30,hours:'06:00 – 23:00'}, // published: Halkalı–Bahçeşehir 22 min, aa.com.tr 23 May 2022 (Ministry officials), read 2026-11-23 (13.52 km -> 36.9 km/h; was 45)
  'T1':{spd:18,peak:5,off:10},      // checked: 65 min, metro.istanbul HatDetay?hat=T1, read 2026-11-23 (end to end 17.99 km -> 16.6 km/h; the station gaps sum to the same 17.99 km since T1's order was fixed at Zeytinburnu, task 7c)
  'T2':{spd:12.8,peak:15,off:20,hours:'07:00 – 21:00'}, // published: 6 min one way, iett.istanbul EnRouteDetail?hkod=T2, read 2026-11-23 (1.28 km -> 12.8 km/h; was 10)
  'T3':{spd:7.3,peak:12,off:20,hours:'07:00 – 21:00'},  // published: 20 min (the loop), metro.istanbul HatDetay?hat=T3, read 2026-11-23 (2.42 km -> 7.3 km/h; was 12)
  'T4':{spd:20,peak:7,off:12},      // checked: 45 min, metro.istanbul HatDetay?hat=T4, read 2026-11-23 (14.14 km -> 18.8 km/h)
  'T5':{spd:18.9,peak:6,off:10},    // published: 32 min, metro.istanbul HatDetay?hat=T5, read 2026-11-23 (10.06 km -> 18.9 km/h; was 22)
  'T6':{spd:22,peak:8,off:15},      // checked: 17 min Sirkeci→Kazlıçeşme / 25 min back (mean 21), uab.gov.tr news 26 Feb 2026 "Sirkeci-Kazlıçeşme hattı 2 yaşında", read 2026-11-23 (8.17 km -> 23.3 km/h)
  'F1':{spd:13.6,peak:4,off:5},     // published: 2.5 min, metro.istanbul HatDetay?hat=F1, read 2026-11-23 (0.567 km -> 13.6 km/h; was 25)
  'F2':{spd:18,peak:5,off:7},       // unverified for routing: İETT gives 90 s (iett.istanbul/icerik/Tunnel, read 2026-11-23) but our F2 has no stations, so there is no length to divide
  'F3':{spd:25,peak:5,off:8},       // unverified: no published run time found
  'F4':{spd:18.4,peak:5,off:8},     // published: 2.5 min, metro.istanbul HatDetay?hat=F4, read 2026-11-23 (0.765 km -> 18.4 km/h; was 25)
  'TF1':{spd:5.8,peak:8,off:10,hours:'08:00 – 20:00'},  // published: 3.5 min, metro.istanbul HatDetay?hat=TF1, read 2026-11-23 (0.336 km -> 5.8 km/h; was 12)
  'TF2':{spd:7.7,peak:8,off:10,hours:'08:00 – 23:00'},  // published: 3.25 min, metro.istanbul HatDetay?hat=TF2, read 2026-11-23 (0.418 km -> 7.7 km/h; was 12)
  'Metrobüs':{spd:40,peak:1,off:4,hours:'24 hours'}     // checked: 83 min Beylikdüzü–Söğütlüçeşme, iett.istanbul/icerik/Metrobus, read 2026-11-23 (50.46 km -> 36.5 km/h)
};
const LINE_TIMING = CITY.timing || LINE_TIMING_IST;   // each city ships its own published timings
/* Route planner B (C1): how fast the ROUTE PLANNER rides a line, in km/h. A ride edge is track distance ÷ this, with no extra
   stop time, because a commercial speed already contains the stops. The line's own timing row first (İstanbul's table above, or
   the city's CITY.timing); a line with no row rides at its mode's default below.
   ROUTE_SPEED_DEFAULT values are ESTIMATES (commercial speeds, stops included), not measured or published figures.
   KIND[...].speed is the map's animation speed and is NOT used for ride minutes: metro 70 / Marmaray 95 km/h made rail rides
   about a third too short (Bostancı→Taksim 31 min against Google's 52). */
const ROUTE_SPEED_DEFAULT = { subway:35, marmaray:45, suburban:45, tram:18, funicular:15, cable:12, metrobus:40, ferry:25 };   // ESTIMATES
function routeRideSpeed(ref, kind){
  const t = HAS.lineTiming && Object.prototype.hasOwnProperty.call(LINE_TIMING, ref) ? LINE_TIMING[ref] : null;
  if(t && typeof t.spd === 'number' && t.spd > 0) return t.spd;
  if(Object.prototype.hasOwnProperty.call(ROUTE_SPEED_DEFAULT, kind)) return ROUTE_SPEED_DEFAULT[kind];
  return (KIND[kind] && KIND[kind].speed) || 30;   // a mode with no routing default (intercity): its own speed
}
const HW_FALLBACK = { subway:8, marmaray:10, suburban:20, tram:10, funicular:6, cable:8, metrobus:3, ferry:25 };
/* Memoised. These are static per line, and the time-dependent router asks for them inside a
   loop that relaxes hundreds of thousands of edges — rebuilding an object and re-formatting a
   frequency string each time cost more than the search itself. */
let _lineTimingMemo = Object.create(null);
function lineTiming(ref){
  const hit = _lineTimingMemo[ref];
  if(hit) return hit;
  const t = HAS.lineTiming ? LINE_TIMING[ref] : null, kind = lineByRef[ref] && lineByRef[ref].kind;
  // a line with one published gap (Kocaeli's ferries) reads "every 81 min", not "every 81–81 min"
  if(t) return _lineTimingMemo[ref] = { spd:t.spd, hwMin:(t.peak+t.off)/2, hours:t.hours||'06:00 – 00:00',
                 freq:`every ${t.peak===t.off ? t.peak : t.peak+'–'+t.off} min` };
  const s = SCHEDULE[kind] || SCHEDULE.subway;
  return _lineTimingMemo[ref] = { spd:(KIND[kind]&&KIND[kind].speed)||40, hwMin:HW_FALLBACK[kind]||10, hours:s.hours, freq:s.freq };
}
/* The parsed form of a line's operating hours, and whether a disruption has suspended it.
   Parsing "06:00 – 00:00" with a regex and re-running Date.parse over the disruption list on
   every call made lineClosedAt the single most expensive function in the router. Invalidated
   by clearTimingMemo() when the disruption feed refreshes. */
let _lineHoursMemo = Object.create(null);
function clearTimingMemo(){ _lineTimingMemo = Object.create(null); _lineHoursMemo = Object.create(null); }
/* ---- ONE disruption clock. ----------------------------------------------------------------
   `until` is an end-of-day date: the fault is over once that day is out, and the line is back
   in normal service. The router and the operating-hours check each carried their own copy of
   this arithmetic; the map overlay, the announcements list, the follow-alerts and the assistant
   carried none, so B2's engineering works kept a caution band painted over the line — and kept
   the line's own colour hidden underneath it — for as long as the entry sat in the feed. The
   date is the operator's; expiry is not a judgement call, so it belongs in one place. */
function disruptionActive(d){
  if(!d) return false;
  if(!d.until) return true;                                  // open-ended: active until withdrawn
  const end = Date.parse(d.until + 'T23:59:59');
  if(Number.isNaN(end)) return true;                         // unparseable date → never silently drop a fault
  return end >= Date.now();
}
/* Rail and ferry notices come from disruptions.json (DISRUPTIONS); bus notices are read live from İETT in the browser
   (SURFACE_NOTICES, see 14a-surface-notices.js). Everything that asks "what is wrong right now" gets both. */
function activeDisruptions(){ return (DISRUPTIONS||[]).concat(SURFACE_NOTICES).filter(disruptionActive); }
function lineHours(ref){
  const hit = _lineHoursMemo[ref];
  if(hit) return hit;
  const d=(DISRUPTIONS||[]).find(x=> x.ref===ref && x.scope==='line' && x.severity==='major'
        && disruptionActive(x));
  const h=(lineTiming(ref).hours)||'';
  const f = { susp:d||null, hours:h, always:/24/.test(h), start:null, end:null, opens:null };
  if(!f.always){
    const m=h.match(/(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})/);
    if(m){ f.start=+m[1]*60+ +m[2]; f.end=+m[3]*60+ +m[4]; f.opens=m[1]+':'+m[2]; }
  }
  return _lineHoursMemo[ref] = f;
}
/* ---- is this line actually running right now? Two reasons it may not be:
   (a) suspended by an active line-scope MAJOR disruption (e.g. B2 engineering works);
   (b) outside its operating hours (İstanbul time; ranges may span midnight).
   Simulated carriages + the predictive-arrivals board both respect this. ---- */
// Same check at an ARBITRARY minute-of-day, so the planner can ask "will this line be
// running when I actually board it?" rather than only "is it running right now?".
function lineClosedAt(ref, atMin){
  const f = lineHours(ref);
  if(f.susp) return { why:'susp', d:f.susp };
  if(f.always || f.start==null) return null;          // 24-hour service, or unparseable → open
  const now=((Math.round(atMin)%1440)+1440)%1440;     // planner times can run past midnight
  const open = f.start<=f.end ? (now>=f.start && now<f.end) : (now>=f.start || now<f.end);   // spans midnight
  return open ? null : { why:'hours', hours:f.hours, opens:f.opens };
}
function lineClosedNow(ref){ return lineClosedAt(ref, nowIstanbulMin()); }
let closedCache={};                                    // ref -> closure info (checked per frame → cached)
function refreshClosed(){
  const c={};
  (typeof liveLines!=='undefined'?liveLines:[]).forEach(l=>{ const x=lineClosedNow(l.ref); if(x) c[l.ref]=x; });
  closedCache=c;
}
setInterval(refreshClosed, 30000);

/* --- geo helpers --- */
const R = 6371000;
const toRad = d => d*Math.PI/180;
function metersBetween(a, b){
  const dLat = toRad(b[0]-a[0]), dLng = toRad(b[1]-a[1]);
  const la1 = toRad(a[0]), la2 = toRad(b[0]);
  const h = Math.sin(dLat/2)**2 + Math.cos(la1)*Math.cos(la2)*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));
}

