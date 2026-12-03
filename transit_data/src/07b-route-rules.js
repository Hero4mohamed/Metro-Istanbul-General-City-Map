/* ===========================================================================
   ROUTE RULES (route planner B, stage 1)
   Pure rules for the planner's costs and for the times it SHOWS. The routing engine (07-routing.js: routeXY, edgeMin, waitAt)
   uses WALK_DETOUR, xferPenalty, stationAccessMin, changeMin and isPeakRail; the planner's option list (13-planner.js, PLANOPTS)
   uses shortBusWalkWins and sameOption.
   Why they exist (the owner's complaint, 23 Nov 2026: the planner's times did not match what a rider lives, and the same trip
   came back as several near-identical cards):
     - xferPenalty      a change costs the SEARCH extra minutes by mode pair (rail<->rail 2, rail<->bus 4, bus<->bus 7). It is a
                        search cost only and is never added to a time the rider sees.
     - stationAccessMin the minutes it takes to get from the street to a platform (and back). A deep Marmaray or M11 platform is
                        not a street stop. Shown time.
     - changeMin        the minutes a change takes. Inside a big hub the table time; elsewhere the real street walk, never below
                        2 minutes. Shown time.
     - isPeakRail       which hours use the rail peak headway (weekday rush only).
     - shortBusWalkWins a one-or-two-stop bus hop that walking beats is shown as a walk (step-free keeps the bus).
     - sameOption       two cards that board and alight at the same places by the same modes are one option.
   ESTIMATES: the access minutes (4 / 2.5 / 1 / 0) and the hub change minutes (3.0 / 4.5) are estimates until someone times them
   with a stopwatch; each value then carries its date. The walking detour factor 1.35 is a rule of thumb, not a measurement.
   Design: docs/superpowers/specs/2026-11-23-route-planner-b-design.md (Stage 1, items 3-7 and 10)
   ---------------------------------------------------------------------------
   Everything between the markers is pure: no DOM, no network, no app state, and nothing declared elsewhere (the accent folding
   and the distance formula are re-declared inside on purpose). */
/* ==ROUTERULES-PURE-START== */

/* Streets are not straight lines: a straight-line walk is multiplied by this. */
const WALK_DETOUR = 1.35;

/* A change costs the search this many extra minutes. Bus is 'bus'; every other kind (subway, tram, marmaray, metrobus, ferry...)
   counts as rail. Search cost only. */
function xferPenalty(kindA, kindB){
  const a = kindA === 'bus', b = kindB === 'bus';
  return a && b ? 7 : (a || b) ? 4 : 2;
}

/* Lower-case, accent-free, Turkish-aware: "Ayrılık Çeşmesi", "AYRILIK CESMESI" and "Ayrilik Cesmesi" all become the same text. */
function routeRulesFold(s){
  return String(s == null ? '' : s)
    .replace(/İ/g, 'i').replace(/I/g, 'i').replace(/ı/g, 'i')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/* Marmaray tunnel stations (ESTIMATE list, hand-made): deep platforms. The other Gebze-Halkali stops are surface. */
const ACCESS_DEEP_MARMARAY = ['Kazlıçeşme', 'Yenikapı', 'Sirkeci', 'Üsküdar', 'Ayrılık Çeşmesi'].map(routeRulesFold);
/* Metro lines that are at the surface or elevated, so they do not get the 2.5 underground time. Starts EMPTY: a line is added
   here only from the data or from an operator map, never from memory (Bursa B1/B2 and the like are the candidates). */
const ACCESS_SURFACE_REFS = [];

/* Minutes to get between the street and the platform of one station. ESTIMATES until measured. Never throws: an unknown kind
   or a missing name gets the 1-minute default. */
function stationAccessMin(ref, kind, stationName){
  if(ref === 'M11') return 4;
  if(kind === 'marmaray') return ACCESS_DEEP_MARMARAY.indexOf(routeRulesFold(stationName)) >= 0 ? 4 : 1;
  if(kind === 'subway') return ACCESS_SURFACE_REFS.indexOf(ref) >= 0 ? 1 : 2.5;
  if(kind === 'bus') return 0;
  return 1;
}

/* The big interchanges, each under one key, with every name the data may give a station there. Checked against the İstanbul
   station names in the app's own data on 23 Nov 2026: M2's station at Mecidiyeköy is called "Şişli" there (M7 Mecidiyeköy is
   220 m from it). Marmaray's "Zeytinburnu-Fişekhane" is about 2 km from the Zeytinburnu interchange and is NOT part of it.
   Task 7f2 (29 Nov 2026, Neon's list, owner "go all out"): seven more, names and distances read from the same data. The times
   are the same 3.0 / 4.5 ESTIMATES (from the line kinds, as above), not measured at these stations:
     - unalan:       M4 "Ünalan" + Metrobüs "Uzunçayır" (313 m apart in the data). 4.5.
     - altunizade:   M5 + Metrobüs, both "Altunizade" (98 m). 4.5.
     - incirli:      M1A "Bakırköy-İncirli", M3 "İncirli", Metrobüs "İncirli" (112-215 m). M1A<->M3 3.0, either<->Metrobüs 4.5.
     - bakirkoy:     Marmaray "Bakırköy" + M3 "Özgürlük Meydanı" (220 m). 4.5: the Marmaray stop counts as surface under the
                     hand-made deep list above; its real depth is not checked (ESTIMATE). M3 "Bakırköy Sahil" (about 0.9 km off) is not
                     in it, and M1A's "Bakırköy-İncirli" is the incirli hub, not this one.
     - kagithane:    M7 + M11, both "Kağıthane" (299 m). 3.0.
     - halkali:      Marmaray, M11 and B2, all "Halkalı" (M11 187 m from the others). M11<->either 4.5; Marmaray<->B2 street walk.
     - sogutlucesme: Marmaray + Metrobüs, both "Söğütlüçeşme" (142 m). Both are surface today, so the change stays the street
                     walk; the entry matters once a depth or Metrobüs access time is measured.
   The transfers themselves are the operator's: Metro İstanbul's M3, M4, M5 and M7 line pages (metro.istanbul/Hatlarimiz/
   HatDetay?hat=M3 / M4 / M5 / M7, read 29 Nov 2026) list İncirli -> M1A + Metrobüs, Özgürlük Meydanı -> Marmaray, Ünalan ->
   Metrobüs, Altunizade -> Metrobüs, Kağıthane -> M11. Halkalı M11 <-> Marmaray and Söğütlüçeşme Marmaray <-> Metrobüs are
   from the data's distances only (no operator page read). As at the first ten, an İETT stop with the same name within the
   170 m bus change radius (e.g. "KAĞITHANE" beside M7, "BAKIRKÖY" beside M3 Özgürlük Meydanı) is in the hub too: bus <-> underground there is 4.5, not the walk. */
const ROUTE_HUBS = {
  yenikapi:    ['Yenikapı'],
  uskudar:     ['Üsküdar'],
  ayrilik:     ['Ayrılık Çeşmesi'],
  gayrettepe:  ['Gayrettepe'],
  mecidiyekoy: ['Mecidiyeköy', 'Şişli'],
  taksim:      ['Şişhane', 'Taksim'],
  kabatas:     ['Kabataş'],
  sirkeci:     ['Sirkeci'],
  zeytinburnu: ['Zeytinburnu'],
  mahmutbey:   ['Mahmutbey'],
  unalan:       ['Ünalan', 'Uzunçayır'],
  altunizade:   ['Altunizade'],
  incirli:      ['İncirli', 'Bakırköy-İncirli'],
  bakirkoy:     ['Bakırköy', 'Özgürlük Meydanı'],
  kagithane:    ['Kağıthane'],
  halkali:      ['Halkalı'],
  sogutlucesme: ['Söğütlüçeşme'],
};
const ROUTE_HUB_BY_NAME = (() => {
  const m = {};
  for(const key of Object.keys(ROUTE_HUBS)) for(const n of ROUTE_HUBS[key]) m[routeRulesFold(n)] = key;
  return m;
})();

/* The hub key of a station name, or null. Remembered per name: the planner asks for every change edge it times, and the
   folding (a regex pass and a Unicode normalisation) costs far more than the lookup. */
const ROUTE_HUB_MEMO = new Map();
function hubOf(stationName){
  const raw = String(stationName == null ? '' : stationName);
  const hit = ROUTE_HUB_MEMO.get(raw);
  if(hit !== undefined) return hit;
  const k = routeRulesFold(raw);
  const v = Object.prototype.hasOwnProperty.call(ROUTE_HUB_BY_NAME, k) ? ROUTE_HUB_BY_NAME[k] : null;
  if(ROUTE_HUB_MEMO.size > 50000) ROUTE_HUB_MEMO.clear();
  ROUTE_HUB_MEMO.set(raw, v);
  return v;
}

/* The minutes a change takes, as shown. Inside one hub: underground<->underground 3.0, one side underground 4.5. Those hub times are
   ESTIMATES, floored by the street walk: a change is never shown shorter than walking it (metres x detour at the rider's pace, at least
   2 minutes), so a wide hub like Kağıthane (~300 m) shows its walk. Two surface stops in a hub, or anywhere else: the street walk. */
function changeMin(nameA, kindA, refA, nameB, kindB, refB, metres, pace){
  const hub = hubOf(nameA);
  if(hub && hub === hubOf(nameB)){
    const deepA = stationAccessMin(refA, kindA, nameA) >= 2.5, deepB = stationAccessMin(refB, kindB, nameB) >= 2.5;
    const walk = Math.max(2, metres * WALK_DETOUR / pace);
    if(deepA && deepB) return Math.max(3.0, walk);
    if(deepA || deepB) return Math.max(4.5, walk);
  }
  return Math.max(2, metres * WALK_DETOUR / pace);
}

/* Rail runs at the peak headway on weekdays 07:00-10:00 and 16:30-20:00; every other time, and weekends, off-peak. */
function isPeakRail(minOfDay, dayType){
  if(dayType !== 'wd') return false;
  return (minOfDay >= 7*60 && minOfDay < 10*60) || (minOfDay >= 16*60 + 30 && minOfDay < 20*60);
}

/* A bus leg of 1-2 stops becomes a walk when walking (street detour, rider's pace) takes no longer than the leg's wait + ride + 2
   minutes. Kept when step-free is on. */
function shortBusWalkWins(leg, pace, stepFree){
  if(stepFree || !leg || !leg.bus || leg.stops > 2) return false;
  return leg.metres * WALK_DETOUR / pace <= leg.waitMin + leg.rideMin + 2;
}

/* Two options are one when they have the same number of legs, the same mode on every leg, and boarding and alighting each within
   120 m. The distance is the same haversine as metersBetween, re-declared so this block stays pure. */
function routeRulesMetres(lat1, lng1, lat2, lng2){
  const rad = d => d * Math.PI / 180, R = 6371000;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const h = Math.sin(dLat/2)**2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng/2)**2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/* Two walks (no legs) are not "the same option": they are not cards that duplicate each other. A missing or NaN coordinate makes
   the distance NaN, and NaN is never within 120 m (written as !(d <= 120) so NaN fails). */
function sameOption(a, b){
  if(!a || !b || !a.length || a.length !== b.length) return false;
  for(let i = 0; i < a.length; i++){
    const x = a[i], y = b[i];
    if(x.mode !== y.mode) return false;
    if(!(routeRulesMetres(x.fromLat, x.fromLng, y.fromLat, y.fromLng) <= 120)) return false;
    if(!(routeRulesMetres(x.toLat, x.toLng, y.toLat, y.toLng) <= 120)) return false;
  }
  return true;
}
/* ==ROUTERULES-PURE-END== */
