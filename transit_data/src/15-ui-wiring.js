/* ===========================================================================
   8. UI WIRING
   =========================================================================== */
let showTrains=true, showStations=true, simSpeed=3, currentTab='active';
function tabLines(){ return currentTab==='active' ? liveLines
                          : currentTab==='intercity' ? intercityLines : visionLines; }

// switch between Active Network, Vision & Expansion, and Bus Directory scopes
let busListBuilt = false;
if(!HAS.bus){ const bt=document.querySelector('#tabs button[data-tab="bus"]'); if(bt) bt.style.display='none'; }
// hide Vision for a city with no projects mapped (Bursa/Antalya) rather than show an empty tab
if(!visionLines.length){ const vt=document.querySelector('#tabs button[data-tab="vision"]'); if(vt) vt.style.display='none'; }
/* V6.0.1: no ferry line, no Boats tab (Eskişehir is landlocked) */
if(!(CITY.lines || []).some(l => l.kind === 'ferry')){ const bt=document.querySelector('#tabs button[data-tab="boat"]'); if(bt) bt.style.display='none'; }
function setTab(t){
  twOff(true);                // a tourist walk belongs to the map it was opened on (22i-walk.js)
  const prevTab = currentTab;
  currentTab = t;
  if(typeof navScope === 'function') navScope(prevTab, t);   // the back button treats a scope change as a step (21-history.js)
  focusStateOff();            // changing scope ends route focus; setTab itself rebuilds below
  if(prevTab === 'active' && t !== 'active' && typeof leaveTrip === 'function') leaveTrip();   // V6.0.1: leaving the trip view leaves no pins or route behind
  unpinDisr();                // an open warning bubble belongs to the scope it was opened on
  document.querySelectorAll('#tabs button').forEach(b=>{
    const on = b.dataset.tab===t;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');   // keep AT in sync with the visual state
  });
  closeAllPanels();
  NETWORK.forEach(l => map.removeLayer(lineLayers[l.ref].group));
  map.removeLayer(ghostGroup); map.removeLayer(stationGroup); map.removeLayer(plannedStationGroup);
  busLayer.clearLayers(); map.removeLayer(weatherLayer); map.removeLayer(boatLayer);
  if(typeof liveBusStop === 'function') liveBusStop();        // live buses belong to the open bus line only
  map.removeLayer(disruptionLayer);                          // hazard overlays belong to Active only
  if(prevTab==='env' && t!=='env' && typeof envClose==='function') envClose();
  if(typeof bordersShow === 'function') bordersShow(t !== 'env');   // V6.0.1: the borders overlay is a flat-map thing (24g)   // V4.9: leaving the 3D view frees it and brings the basemap back
  const hideCore = (t==='bus' || t==='boat' || t==='weather' || t==='intercity' || t==='airport' || t==='env');
  const ce = document.getElementById('cardEnv'); if(ce) ce.style.display = (t==='env') ? '' : 'none';
  document.getElementById('cardLines').style.display   = hideCore ? 'none' : '';
  document.getElementById('cardPlanner').style.display = hideCore ? 'none' : '';
  /* The weather card is tall (a scene, a day, a week, every district) and the right column is one scroll. Showing the
     map-layers card above it as well pushed the weather below the fold; the base-map choice is a tab away. On a phone the
     weather lives in the Layers sheet (V4.2), under the same tabs, so the same rule applies there. */
  document.getElementById('cardLayers').style.display = (t==='weather' || t==='airport') ? 'none' : '';   // the airports list is short, and on a phone it would sit below the map-layers card
  document.getElementById('cardBus').style.display     = (t==='bus') ? '' : 'none';
  document.getElementById('cardBoats').style.display   = (t==='boat') ? '' : 'none';
  document.getElementById('cardAirports').style.display = (t==='airport') ? '' : 'none';
  if(typeof syncModeSeg === 'function') syncModeSeg(t);       // the phone's Rail / Buses / Boats switch (18-mobile-shell.js)
  document.getElementById('cardWeather').style.display = (t==='weather') ? '' : 'none';
  document.getElementById('cardIntercity').style.display = (t==='intercity') ? '' : 'none';
  if(t!=='intercity'){                                       // leaving: drop the highlight, restore İstanbul view
    if(map.hasLayer(intercityHi)) map.removeLayer(intercityHi);
    dimIntercityBase(false); map.removeLayer(intercityStationGroup);
    if(prevTab==='intercity' && typeof icFocusProvince==='function') icFocusProvince(false);   // V6.0.1: lines bright again, markers back
    if(icReturn){ map.setView(icReturn.c, icReturn.z, {animate:false}); icReturn=null; }
  }
  if(t==='active'){
    liveLines.forEach(l => { if(lineLayers[l.ref].on) lineLayers[l.ref].group.addTo(map); });
    if(showStations) stationGroup.addTo(map);
    disruptionLayer.addTo(map);
    buildLegend();
  } else if(t==='vision'){
    ghostGroup.addTo(map);                                   // dim live network for context
    visionLines.forEach(l => { if(lineLayers[l.ref].on) lineLayers[l.ref].group.addTo(map); });
    if(showStations) plannedStationGroup.addTo(map);
    buildLegend();
  } else if(t==='intercity'){
    // national scale: remember the İstanbul view, then frame the whole TCDD network
    if(!icReturn) icReturn = { c:map.getCenter(), z:map.getZoom() };
    intercityLines.forEach(l => { if(lineLayers[l.ref].on) lineLayers[l.ref].group.addTo(map); });
    intercityStationGroup.addTo(map);
    if(typeof icFocusProvince==='function') icFocusProvince(true);   // V6.0.1: the province's own lines bright, the rest faint
    if(!icListBuilt){ renderIntercityList(); icListBuilt = true; }
    if(icSelected && lineByRef[icSelected]) selectIntercity(lineByRef[icSelected], false);   // re-apply highlight
    else fitIntercity();
    buildLegend();
  } else if(t==='weather'){
    ghostGroup.addTo(map);                                   // faint network for orientation
    weatherLayer.addTo(map);
    ensureWeather();                                         // fetch (or refresh stale) data
  } else if(t==='airport'){
    ghostGroup.addTo(map);                                   // the network stays faintly in view; the airports are a list, not a layer
    if(typeof renderAirports === 'function') renderAirports();
  } else if(t==='boat'){
    /* only the boats, each line on its own lane in its own colour (14b-boats.js); the railways stay as a faint ghost for orientation */
    ghostGroup.addTo(map);
    boatLayer.addTo(map); renderBoats(); renderBoatList();
    if(prevTab !== 'boat') fitBoats();
  } else if(t==='env'){
    /* the 3D view of its own (16e-environment.js) opens over the map, where the map is looking */
    if(typeof envOpen === 'function') envOpen();
  } else { // bus directory
    ghostGroup.addTo(map);                                   // rail/ferry context behind buses
    if(!busListBuilt){ renderBusList(''); busListBuilt = true; }
  }
  tmSync();
}

