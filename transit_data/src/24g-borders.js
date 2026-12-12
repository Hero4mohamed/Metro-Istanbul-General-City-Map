/* ===========================================================================
   V6.0.1: where Türkiye and the open province end (owner, 12 Dec 2026: "I don't know where Türkiye or Iran or Iraq starts and
   ends ... make the city borders obvious when we enter into it").
   Drawn from the picker's own simplified polygons (province-map.json, fetched and kept once by 24d's ppLoad, so offline too),
   as the owner asked, in a pane of its own between the base map and the lines:
   - the world outside Türkiye dimmed (one polygon: a world ring with every province as a hole, even-odd), strongest at country
     scale and gone by zoom 12, where the ~1 km simplification would show;
   - the open province's outline as a soft glow band;
   - the neighbouring provinces' names just across the shared edges, from zoom 8.
   Colours come from CSS variables (--bd-mask, --bd-line), so a theme switch restyles it with no code; markers stay upright on a
   turned map (07y-map-turn.js); the 3D Environment hides it (setTab) and brings it back.
   The base map's own border lines (08-basemap-vector.js, from OpenStreetMap) are the accurate ones; this overlay is the emphasis.
   =========================================================================== */
/* var, not let: setTab calls bordersShow while the page starts, before this file has run */
var bordersGroup = null, bordersMask = null, bordersWanted = true;
function bordersZoom() {
  if (bordersMask) bordersMask.setStyle({ fillOpacity: provMaskOpacity(map.getZoom()) });
  document.body.classList.toggle('bd-names', map.getZoom() >= 8);
}
function bordersShow(on) {
  bordersWanted = on;
  if (!bordersGroup) return;
  if (on) { if (!map.hasLayer(bordersGroup)) bordersGroup.addTo(map); }
  else if (map.hasLayer(bordersGroup)) map.removeLayer(bordersGroup);
}
(function () {
  if (typeof map === 'undefined' || typeof ppLoad !== 'function') return;
  const pane = map.createPane('bordersPane');
  pane.style.zIndex = 390; pane.style.pointerEvents = 'none';
  const rd = L.svg({ pane: 'bordersPane', padding: 0.5 });
  ppLoad().then(topo => {
    if (!topo || !topo.provinces) return;
    const toLL = ring => ring.map(provUnproject);
    const holes = [];
    for (const s of Object.keys(topo.provinces)) for (const r of provRings(topo, s)) holes.push(toLL(r));
    const world = [[85, -180], [85, 180], [-85, 180], [-85, -180]];
    bordersGroup = L.layerGroup();
    bordersMask = L.polygon([world].concat(holes), { pane: 'bordersPane', renderer: rd, className: 'tm-mask', fillRule: 'evenodd',
      stroke: false, fillOpacity: provMaskOpacity(map.getZoom()), interactive: false }).addTo(bordersGroup);
    if (topo.provinces[CITY_ID]) {
      const mine = provRings(topo, CITY_ID).map(toLL);
      L.polygon(mine, { pane: 'bordersPane', renderer: rd, className: 'tm-prov-glow', fill: false, weight: 9, opacity: 0.22, interactive: false }).addTo(bordersGroup);
      L.polygon(mine, { pane: 'bordersPane', renderer: rd, className: 'tm-prov', fill: false, weight: 2.2, opacity: 0.9, dashArray: '7 5', interactive: false }).addTo(bordersGroup);
      for (const nb of provNeighbours(topo, CITY_ID)) {
        const at = provNeighbourLabelAt(topo, CITY_ID, nb); if (!at) continue;
        L.marker(at, { pane: 'bordersPane', interactive: false, keyboard: false,
          icon: L.divIcon({ className: 'bd-name', html: '<span>' + svgEsc(ppName(nb)) + '</span>', iconSize: null }) }).addTo(bordersGroup);
      }
    }
    if (bordersWanted) bordersGroup.addTo(map);
    map.on('zoomend', bordersZoom);
    bordersZoom();
  }).catch(() => { /* no map file (offline, never opened): the base map's own border lines still show */ });
})();
