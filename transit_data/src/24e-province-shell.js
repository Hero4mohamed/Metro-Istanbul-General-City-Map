/* ===========================================================================
   V6.0 Wave 1a: the screen of a "shell" province (one of the 75 with no lines of its own yet, CITY.shell).
   - its train stations, airports, ferry piers and bus terminals as small markers (OpenStreetMap), each naming itself; a switch in
     Settings ("Show on map") hides them;
   - a short note, once a visit: what TurkMaps does not have for the province yet, with a way to help (tier 4: no local buses in open
     data; tiers 1–3: local lines come in a later update);
   - the Alerts card says "No live alerts" instead of "network running normally" (17-boot.js).
   The six full cities are not touched. Pure parts (which note, which points) are in 24c-province-search.js.
   =========================================================================== */
const PROV_POI_ICON = { rail: '🚆', airport: '✈', pier: '⛴', terminal: '🚌' };
const PROV_POI_WORD = { rail: 'poiRail', airport: 'poiAirport', pier: 'poiPier', terminal: 'poiTerminal' };
let provPoiLayer = null;

(function () {
  if (!(CITY.shell || CITY.osm)) return;   // V6.0 Wave 2: an OpenStreetMap province keeps its stations and terminals
  const row = document.getElementById('provPoiRow');
  if (row) row.hidden = false;
  /* the markers */
  if (typeof map !== 'undefined' && typeof L !== 'undefined') {
    provPoiLayer = L.layerGroup();
    for (const p of provPoiList(CITY)) {
      const name = p.kind === 'airport' && p.code ? p.name + ' (' + p.code + ')' : p.name;
      const icon = L.divIcon({ className: 'prov-poi prov-poi-' + p.kind, html: '<span aria-hidden="true">' + PROV_POI_ICON[p.kind] + '</span>', iconSize: [26, 26], iconAnchor: [13, 13] });
      L.marker([p.lat, p.lng], { icon, title: name + ' · ' + t(PROV_POI_WORD[p.kind]), keyboard: true, riseOnHover: true })
        .bindPopup('<b>' + svgEsc(name) + '</b><br>' + svgEsc(t(PROV_POI_WORD[p.kind])))
        .addTo(provPoiLayer);
    }
    provPoiLayer.addTo(map);
  }
  const sw = document.getElementById('swProvPoi');
  if (sw) sw.addEventListener('click', () => {
    const on = !(provPoiLayer && map.hasLayer(provPoiLayer));
    if (provPoiLayer) { if (on) provPoiLayer.addTo(map); else map.removeLayer(provPoiLayer); }
    if (typeof setSwitch === 'function') setSwitch('swProvPoi', on);
  });
})();

/* the note, once a visit per province: shells (what is not here yet) and, since Wave 1b, the cities from feeds (whose data, how old;
   or that the times are estimates) */
(function () {
  const n = provNoteFor(CITY);
  let seen = false;
  try { seen = sessionStorage.getItem('irn_provnote_' + CITY_ID) === '1'; } catch (e) {}
  if (!n || seen) return;
  const box = document.createElement('div');
  box.className = 'prov-note glass'; box.id = 'provNote'; box.setAttribute('role', 'status');
  const W = {}; for (const k of ['provDataAsOf', 'provNoteEstimated', 'provNoBusMapped', 'provNoteOpenData', 'provNoteLater', 'provOsmBus1', 'provOsmBusN', 'provOsmTrolley1', 'provOsmTrolleyN', 'provOsmFerry1', 'provOsmFerryN', 'provOsmNoBus', 'provOsmEstimated', 'provMapOnly', 'provOdBusN', 'provOdPosition', 'provOdNamed', 'provOdEstimated', 'provRailTimed', 'provRailChecked', 'provRailAdaray', 'poiRailN', 'poiAirN', 'poiPierN', 'poiTermN', 'provNoteShowsList']) W[k] = t(k);
  const msg = provNoteLine(n, CITY.label, W, lang);
  box.innerHTML = '<p>' + svgEsc(msg) + (CITY.shell ? ' ' + svgEsc(provShowsLine(CITY, W, lang)) : '') + '</p>' +
    (n.kind === 'opendata' ? '<a href="' + n.osmUrl + '" target="_blank" rel="noopener">' + svgEsc(t('provImproveOsm')) + ' ↗</a>' : '') +
    '<a href="#feedback" class="prov-stale">' + svgEsc(t('staleData')) + '</a>' +   // V6.0 Wave 3
    '<button type="button" class="prov-note-x" aria-label="' + svgEsc(t('provClose')) + '">✕</button>';
  box.querySelector('.prov-stale').addEventListener('click', e => { e.preventDefault(); openFeedback(t('staleDataPrefill').replace('{p}', CITY.label)); });
  box.querySelector('.prov-note-x').addEventListener('click', () => {
    box.remove();
    try { sessionStorage.setItem('irn_provnote_' + CITY_ID, '1'); } catch (e) {}
  });
  document.body.appendChild(box);
})();
