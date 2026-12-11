/* ===== DIAGNOSTICS ========================================================================
   Installed before anything else, so a fault during boot is recorded rather than lost.

   This is deliberately NOT automatic remote telemetry. There is no server to send to, and
   the strongest thing this app has is that nothing about where you are or where you go ever
   leaves the device. Silently posting stack traces to a third party would trade that away
   for the developer's convenience. So: faults are kept locally, the user can see exactly
   what would be shared, and reporting is one tap that they initiate.

   The report carries the fault, the build, the city, the language and the browser. It never
   carries location, saved places, trip history or the API key. ===== */
const BUILD = "__BUILD__";
const DIAG_MAX = 20;
let DIAG = [];
try { DIAG = JSON.parse(localStorage.getItem("irn_diag") || "[]"); } catch (e) { DIAG = []; }
function diagSave(){ try { localStorage.setItem("irn_diag", JSON.stringify(DIAG.slice(-DIAG_MAX))); } catch (e) {} }
function diagRecord(kind, message, stack){
  const entry = {
    t: new Date().toISOString(),
    kind: kind,
    msg: String(message || "").slice(0, 300),
    // a stack can be long and can contain the full URL; keep the useful head only
    at: String(stack || "").split("\n").slice(0, 4).join(" | ").slice(0, 500),
    build: BUILD,
  };
  const last = DIAG[DIAG.length - 1];
  if (last && last.msg === entry.msg && last.kind === entry.kind) { last.n = (last.n || 1) + 1; last.t = entry.t; }
  else DIAG.push(entry);
  if (DIAG.length > DIAG_MAX) DIAG = DIAG.slice(-DIAG_MAX);
  diagSave();
  try { if (typeof refreshDiagRow === "function") refreshDiagRow(); } catch (e) {}
}
window.addEventListener("error", e => {
  if (e && e.target && e.target !== window && e.target.tagName) {
    // a failed image or stylesheet, not a script fault — worth knowing, not worth alarming
    diagRecord("resource", (e.target.tagName || "").toLowerCase() + " failed to load: " +
      String(e.target.src || e.target.href || "").slice(0, 120), "");
    return;
  }
  diagRecord("error", e && e.message, e && e.error && e.error.stack);
}, true);
window.addEventListener("unhandledrejection", e => {
  const r = e && e.reason;
  diagRecord("promise", (r && r.message) || String(r), r && r.stack);
});

/* Never run inside someone else's page (V4.3). A page's own Content-Security-Policy cannot say frame-ancestors (only a response
   header can, and GitHub Pages sets none), so a site that framed this app, to lay an invisible layer over its buttons ("clickjacking"),
   is stopped here: the app takes over the window, and if the browser forbids that (a sandboxed frame) it hides itself. */
if (window.top !== window.self) {
  try { window.top.location.href = window.self.location.href; } catch (e) { document.documentElement.style.display = "none"; }
}

/* ---------------------------------------------------------------------------
   CITY SELECTION. Every city ships its own line set + centre, fare table,
   districts (weather), landmarks and feature flags. The chosen city is picked
   BEFORE any derived structure is built, so the station registry, routing
   graph, carriage sim, legend, stats, weather, fares and search all come from
   it — switching city reloads the page so nothing can be left half-updated.
   Intercity (TCDD) rail is national and is appended for every city.
   --------------------------------------------------------------------------- */
/* V6.0 Wave 0: the page carries only a small stub per city (name, label, feature flags, line count, modes: what the city menu and
   the offline / favourites panels read). The open city's full data and the intercity list come from the pre-start loader
   (boot/loader.js), which fetched them before this script ran. */
const CITIES = (s => Object.assign(s, { [window.__TM.id]: Object.assign({}, s[window.__TM.id], window.__TM.city) }))(__CITY_STUBS_JSON__);
const INTERCITY_LINES_JSON = window.__TM.intercity;
const CITY_IDS = Object.keys(CITIES);
/* is this a city of the app? An own key of CITIES only: CITIES['toString'] is truthy too, and a stored 'toString' once broke every start */
function cityKnown(id){ return typeof id === 'string' && Object.prototype.hasOwnProperty.call(CITIES, id); }
function pickCityId(){
  if(window.__TM && cityKnown(window.__TM.id)) return window.__TM.id;   // the loader already chose (same rules, below) and fetched its data
  try{
    const q = new URLSearchParams(location.search).get('city');
    if(cityKnown(q)) { localStorage.setItem('irn_city', q); return q; }
    const s = localStorage.getItem('irn_city');
    if(cityKnown(s)) return s;
  }catch(e){}
  return 'istanbul';
}
const CITY_ID = pickCityId();
const CITY = CITIES[CITY_ID];
const HAS = CITY.has || {};                       // per-city feature flags (bus, ferries, live disruptions…)
/* `extra`: more address-bar values for the new page, e.g. { fav: id } to open a favourite there (V4.7) */
function switchCity(id, extra){
  if(!cityKnown(id) || id===CITY_ID) return;
  /* not remembered here: the loader remembers ?city= once its data has loaded (V6.0 final review: a province that failed offline
     must not trap every later start) */
  const u = new URL(location.href); u.searchParams.set('city', id);
  if(extra) Object.keys(extra).forEach(k => u.searchParams.set(k, extra[k]));
  location.replace(u.toString());
}
"use strict";
