/* ===========================================================================
   7. TRIP PLANNER  (+ refresh-safe history & favourites in localStorage)
   =========================================================================== */
const LS_HIST='irn_history', LS_FAV='irn_favourites';
function lsGet(k){ try{ return JSON.parse(localStorage.getItem(k)||'[]'); }catch(e){ return []; } }
function lsSet(k,v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }
let planHistory = lsGet(LS_HIST);
let planFavs = lsGet(LS_FAV);
const attrEsc = s => (s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');   // V4.3: < and > too, so no markup survives even inside a value

/* ---- door-to-door endpoints: any stop (searchable) or any pinned map point ---- */
let originPt=null, destPt=null, pickMode=null;
const endpointLayer = L.layerGroup().addTo(map);
function epIcon(role){
  const c = role==='O' ? '#3ee387' : '#ff5d6c';
  return L.divIcon({ className:'ep-icon',
    html:`<div style="width:17px;height:17px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${c};border:2px solid #06121b;box-shadow:0 3px 7px rgba(0,0,0,.6)"></div>`,
    iconSize:[17,17], iconAnchor:[8,17] });
}
function renderEndpoints(){
  endpointLayer.clearLayers();
  if(originPt) L.marker([originPt.lat,originPt.lng],{icon:epIcon('O'),zIndexOffset:1500,interactive:false}).addTo(endpointLayer);
  if(destPt)   L.marker([destPt.lat,destPt.lng],  {icon:epIcon('D'),zIndexOffset:1500,interactive:false}).addTo(endpointLayer);
}
function setPoint(which, pt){
  if(pt) openPlannerCard();                  // a folded planner would hide what was just put in it
  if(which && which[0]==='A'){ const i=+which.slice(1); if(!isNaN(i)){ setAdvStop(i, pt); return; } }  // adventure row pick
  if(which==='O') originPt=pt; else destPt=pt;
  document.getElementById(which==='O'?'selO':'selD').value = pt ? pt.name : '';
  renderEndpoints(); updateFavBtn();
  if(pt && originPt && destPt && typeof planAutoRun==='function') planAutoRun();   // phone, planner sheet open: both ends chosen = find the route
}
/* ===========================================================================
   GPS — locate the user and route from their real position. Live pulsing dot +
   accuracy ring; the planner can use "my location" as an endpoint. Browser
   Geolocation API; needs HTTPS (the live site) or localhost. Nothing is stored
   or sent anywhere — the position stays in the page.
   =========================================================================== */
const geoLayer = L.layerGroup().addTo(map);
let geoWatchId=null, geoActive=false, geoFirstFix=false, geoPos=null;
function geoSupported(){ return ('geolocation' in navigator) && window.isSecureContext; }
function renderGeo(){
  geoLayer.clearLayers(); if(!geoPos) return;
  if(geoPos.acc && geoPos.acc<4000)
    L.circle([geoPos.lat,geoPos.lng],{radius:geoPos.acc,color:'#2f8fff',weight:1,opacity:.5,fillColor:'#2f8fff',fillOpacity:.12,interactive:false}).addTo(geoLayer);
  L.marker([geoPos.lat,geoPos.lng],{icon:L.divIcon({className:'geo-ic',html:'<div class="geo-dot"></div>',iconSize:[16,16],iconAnchor:[8,8]}),interactive:false,zIndexOffset:2000}).addTo(geoLayer);
}
function geoErr(e){
  stopLocate();
  const c=e&&e.code;
  showToast(c===1 ? t('geoDenied') : t('geoUnavailable'), 'err');
}
function startLocate(){
  if(!geoSupported()){ showToast(t('geoUnsupported'),'err'); return; }
  geoActive=true; geoFirstFix=true;
  const b=document.getElementById('locateFab'); if(b) b.classList.add('on','busy');
  showToast(t('locating'));
  geoWatchId=navigator.geolocation.watchPosition(p=>{
    geoPos={lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy}; renderGeo();
    const b2=document.getElementById('locateFab'); if(b2) b2.classList.remove('busy');
    if(geoFirstFix){ geoFirstFix=false; map.setView([geoPos.lat,geoPos.lng], Math.max(map.getZoom(),15)); }
  }, geoErr, {enableHighAccuracy:true,timeout:12000,maximumAge:10000});
}
function stopLocate(){
  if(geoWatchId!=null){ try{ navigator.geolocation.clearWatch(geoWatchId); }catch(e){} geoWatchId=null; }
  geoActive=false; geoPos=null; geoLayer.clearLayers();
  const b=document.getElementById('locateFab'); if(b) b.classList.remove('on','busy');
}
function toggleLocate(){ geoActive ? stopLocate() : startLocate(); }
// fill a planner endpoint (O / D) with the user's current position, then route if the other end is set
function useMyLocation(which, btn){
  if(!geoSupported()){ showToast(t('geoUnsupported'),'err'); return; }
  if(btn) btn.classList.add('busy'); showToast(t('locating'));
  navigator.geolocation.getCurrentPosition(p=>{
    if(btn) btn.classList.remove('busy');
    geoPos={lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy}; renderGeo();
    setPoint(which, {name:t('myLocation'), lat:geoPos.lat, lng:geoPos.lng});
    if(which==='O' && destPt) runRoute();
    else if(which==='D' && originPt) runRoute();
    else map.setView([geoPos.lat,geoPos.lng], Math.max(map.getZoom(),14));
  }, e=>{ if(btn) btn.classList.remove('busy'); geoErr(e); }, {enableHighAccuracy:true,timeout:12000,maximumAge:15000});
}

// live search over every stop (rail + ferry + bus); diacritic-insensitive + typo-tolerant
// one dropdown row: rail/ferry stop (line-coloured dot), bus stop (amber), curated landmark
// (★), or a live-geocoded place/address (📍)
function acItemHTML(pl, id){
  // a place from the offline places file: its own icon, and what it is and where
  if(pl.gaz) return `<div class="ac-item" data-id="${id}"><span class="ac-ic">${pl.ic}</span><span class="ac-nm">${svgEsc(pl.name)}</span><small>${svgEsc(pl.type + (pl.ctx ? ' · ' + pl.ctx : ''))}</small></div>`;
  if(pl.geo) return `<div class="ac-item" data-id="${id}"><span class="ac-ic">📍</span><span class="ac-nm">${svgEsc(pl.name)}</span><small>${svgEsc(pl.ctx||t('placeWord'))}</small></div>`;
  if(pl.poi) return `<div class="ac-item" data-id="${id}"><span class="ac-ic">★</span><span class="ac-nm">${svgEsc(pl.name)}</span><small>${t('landmarkWord')}</small></div>`;
  const col = pl.bus ? BUS_COLOR : colorForLine(pl.ref);
  const kl  = pl.bus ? (t('busLabel')||'Bus') : (lineByRef[pl.ref] ? kindLabel(lineByRef[pl.ref].kind) : 'Rail');
  return `<div class="ac-item" data-id="${id}"><span class="ac-dot" style="background:${col}"></span><span class="ac-nm">${svgEsc(pl.name)}</span><small>${svgEsc(kl)}</small></div>`;
}
/* drop found places that just repeat a stop or landmark already listed: the same name, or the same name with a district
   after it ("Galata Tower, Bereketzade") within 200 m. It used to drop EVERYTHING within 200 m, which now would bin the
   pharmacy and the café next to every station. */
function dedupeGeo(geo, local){
  return geo.filter(g => !local.some(l => fold(l.name)===fold(g.name) ||
    (foldQ(g.name).startsWith(foldQ(l.name)) && metersBetween([g.lat,g.lng],[l.lat,l.lng])<200)));
}
// shared autocomplete: local stops+landmarks render instantly; a debounced geocoder then
// appends real places/addresses under a divider. `key` isolates each field's async token.
const _acTok = {}, _acDeb = {};
function acSearch(key, q, listEl, onPick){
  if(!foldQ(q)){ listEl.classList.remove('show'); listEl.innerHTML=''; return; }
  const local = searchPlaces(q);
  const draw = (geo, loading)=>{
    /* stations and landmarks first, then the places found (streets, areas, shops…), and the many bus stops that merely
       share a street's name LAST: someone going to "Bağdat Caddesi" means the street, not a stop called after it */
    let html = local.map((pl,i)=>pl.bus ? '' : acItemHTML(pl,'L'+i)).join('');
    if(geo && geo.length) html += `<div class="ac-sec">${t('placesAddr')}</div>` + geo.map((pl,i)=>acItemHTML(pl,'G'+i)).join('');
    const busRows = local.map((pl,i)=>pl.bus ? acItemHTML(pl,'L'+i) : '').join('');
    if(busRows) html += (html ? `<div class="ac-sec">${t('omniBus')}</div>` : '') + busRows;
    if(loading && !geo) html += `<div class="ac-hint ac-loading">${t('searchingPlace')}</div>`;
    if(!html) html = `<div class="ac-hint">${t('noPlaceMatch')}</div>`;
    listEl.innerHTML = html; listEl.classList.add('show');
    listEl.querySelectorAll('.ac-item[data-id]').forEach(el=>el.addEventListener('mousedown', ev=>{
      ev.preventDefault(); const id=el.dataset.id; const pl = id[0]==='G' ? (geo||[])[+id.slice(1)] : local[+id.slice(1)];
      if(pl){ onPick({ name:pl.name, lat:pl.lat, lng:pl.lng }); listEl.classList.remove('show'); }
    }));
  };
  const willGeo = foldQ(q).length>=3;
  const my = (_acTok[key]=(_acTok[key]||0)+1);
  /* the offline places file answers at once, from the second letter; if it has not finished loading (the first search
     after the page opened) the stop results show first and these join them the moment it has */
  const fromFile = () => dedupeGeo(gazFind(q, 8), local);
  let gz = fromFile();
  draw(gz.length ? gz : null, willGeo && !gz.length);     // instant results
  if(!GAZ.G && GAZ.state !== 'none') gazWhen(3000).then(g => {
    if(!g || my!==_acTok[key]) return;
    gz = fromFile(); draw(gz.length ? gz : null, false);
  });
  clearTimeout(_acDeb[key]);
  // the network only tops up a thin answer
  if(willGeo) _acDeb[key]=setTimeout(async ()=>{
    if(!gazThin(gz.length, q)) return;
    const on = dedupeGeo(await photonSearch(q), local.concat(gz));
    if(my!==_acTok[key]) return;                          // a newer keystroke superseded this one
    if(on.length || !gz.length) draw(gz.concat(on), false);
  }, 350);
}
function acRender(which, q){
  const listEl=document.getElementById(which==='O'?'acO':'acD');
  acSearch(which, q, listEl, pt=> setPoint(which, pt));
}
// arm/disarm "pick a point on the map" mode for a field
function armPick(which){
  pickMode = (pickMode===which) ? null : which;
  document.querySelectorAll('.ac-pin').forEach(b=>b.classList.toggle('armed', b.dataset.for===pickMode));
  map.getContainer().style.cursor = pickMode ? 'crosshair' : '';
}
// resolve a typed (but not clicked) field to its best matching place
function resolveTyped(which){
  const cur = which==='O'?originPt:destPt;
  const val = document.getElementById(which==='O'?'selO':'selD').value.trim();
  if(!val){ if(which==='O') originPt=null; else destPt=null; return null; }
  if(cur && cur.name===val) return cur;             // already a chosen stop / pinned point
  const f=foldQ(val);
  /* Anything past an exact hit goes through the ranked search. Scanning PLACES directly returns
     the alphabetically first prefix match, so the dropdown would offer "Atatürk Havalimanı"
     while pressing Enter silently resolved to "HAVALİMANI TAKSİ KOOPERATİFİ" — the list and
     the field disagreeing about what you picked. */
  const m = PLACES.find(p=>p._q===f) || searchPlaces(val)[0] || gazFind(val, 1)[0];
  if(m){ const pt={name:m.name,lat:m.lat,lng:m.lng}; if(which==='O') originPt=pt; else destPt=pt;
    document.getElementById(which==='O'?'selO':'selD').value=m.name; return pt; }
  return null;
}
function isFav(oN,dN){ return planFavs.some(p=>p.oN===oN && p.dN===dN); }
const epOf = p => ({ o:{name:p.oN,lat:p.oLat,lng:p.oLng}, d:{name:p.dN,lat:p.dLat,lng:p.dLng} });
const epRec = (o,d,sum)=>({ oN:o.name,oLat:o.lat,oLng:o.lng, dN:d.name,dLat:d.lat,dLng:d.lng,
                            eta:sum?sum.eta:null, stops:sum?sum.stops:null, transfers:sum?sum.transfers:null });
function recordPlan(o,d,sum){
  planHistory = planHistory.filter(p=>!(p.oN===o.name && p.dN===d.name));
  planHistory.unshift(epRec(o,d,sum));
  if(planHistory.length>12) planHistory.length=12;
  lsSet(LS_HIST, planHistory); renderPlanLists();
}
function toggleFav(o,d,sum){
  if(isFav(o.name,d.name)) planFavs = planFavs.filter(p=>!(p.oN===o.name && p.dN===d.name));
  else planFavs.unshift(epRec(o,d,sum));
  lsSet(LS_FAV, planFavs); renderPlanLists(); updateFavBtn();
}
function loadPlan(o,d){ setPoint('O',o); setPoint('D',d); runRoute(); }
function updateFavBtn(){
  const b=document.getElementById('favBtn'); if(!b) return;
  const f = originPt && destPt && isFav(originPt.name,destPt.name);
  b.textContent = f ? t('favourited') : t('saveFav');
  b.classList.toggle('isfav', !!f);
}
function planRow(p, on){
  return `<div class="plan-item" data-on="${attrEsc(p.oN)}" data-dn="${attrEsc(p.dN)}"
       data-ola="${p.oLat}" data-olo="${p.oLng}" data-dla="${p.dLat}" data-dlo="${p.dLng}">
    <button class="pi-star ${on?'on':''}" data-act="star" title="favourite">★</button>
    <div class="pi-route">
      <span class="pi-pt">${svgEsc(p.oN)}</span>
      <span class="pi-pt pi-to">${svgEsc(p.dN)}</span>
    </div>
    <span class="pi-meta">${p.eta!=null?`<span class="pi-eta">${p.eta}m</span>`:''}
      <button class="pi-del" data-act="del" title="remove">✕</button></span></div>`;
}
function renderPlanLists(){
  const fav=document.getElementById('favList'), hist=document.getElementById('histList');
  if(!fav||!hist) return;
  fav.innerHTML = planFavs.length ? planFavs.map(p=>planRow(p,true)).join('') : `<div class="plan-empty">${t('noFav')}</div>`;
  hist.innerHTML = planHistory.length ? planHistory.map(p=>planRow(p,isFav(p.oN,p.dN))).join('') : `<div class="plan-empty">${t('noRecent')}</div>`;
  bindPlanItems(fav,'fav'); bindPlanItems(hist,'hist');
}
function bindPlanItems(container, kind){
  container.querySelectorAll('.plan-item').forEach(it=>{
    const o={ name:it.dataset.on, lat:+it.dataset.ola, lng:+it.dataset.olo };
    const d={ name:it.dataset.dn, lat:+it.dataset.dla, lng:+it.dataset.dlo };
    it.addEventListener('click', e=>{
      const act = e.target.getAttribute && e.target.getAttribute('data-act');
      if(act==='star'){ toggleFav(o,d,null); return; }
      if(act==='del'){
        if(kind==='fav'){ planFavs=planFavs.filter(p=>!(p.oN===o.name&&p.dN===d.name)); lsSet(LS_FAV,planFavs); }
        else { planHistory=planHistory.filter(p=>!(p.oN===o.name&&p.dN===d.name)); lsSet(LS_HIST,planHistory); }
        renderPlanLists(); updateFavBtn(); return;
      }
      loadPlan(o,d);
    });
  });
}

/* The terminus a leg is heading for, from the direction of travel along the line's own station
   order. Rides on a bus or an unknown line return null, which the oracle reads as "no
   preference" rather than excluding everything. */
function legTerminus(ref, fromIdx, toIdx){
  const ln = lineByRef[ref]; if(!ln) return null;
  const sts = ln.stations || ln.stops; if(!sts || !sts.length) return null;
  const end = (toIdx >= fromIdx) ? sts[sts.length-1] : sts[0];
  return (end && end.name) || null;
}
/* lazy = true leaves a bus leg's siblings out (siblings: undefined). Finding them scans every bus line in the city, which was
   two thirds of the time behind one request (measured on trip G3: 200 of 303 ms for 8 searches), so the option search builds
   lazily and fills them in for the cards it keeps (fillSiblings). */
function buildItinerary(res, lazy){
  const p = res.path.map(k=>nodeMeta[k]);
  const steps=[], segs=[]; let i=0;
  while(i<p.length){
    const ref=p[i].ref, isBus=p[i].kind==='bus'; let j=i;
    while(j+1<p.length && p[j+1].ref===ref && (p[j+1].kind==='bus')===isBus) j++;
    if(j>i){
      if(isBus){
        const coords=[]; for(let k=i;k<=j;k++) coords.push([p[k].lat,p[k].lng]);
        segs.push({ ref, bus:true, coords });
      } else {
        segs.push({ ref, s0:p[i].s, s1:p[j].s });
      }
      const sibs = !isBus ? null : lazy ? undefined : siblingBuses([p[i].lat,p[i].lng],[p[j].lat,p[j].lng], ref);
      /* Boarding and alighting COORDINATES ride along with the leg. The transfer check needs a
         measured walk between the platform you step onto and the one you leave from, and the
         station name alone cannot give that — two lines sharing a name can be 200 m apart. */
      /* Which way along the line this leg runs, named by the terminus it heads for. The
         operator labels its timetables by direction ("Yenikapı->Hacıosman"), so without this
         the engine cannot tell a traveller's train from the one on the opposite platform. */
      steps.push({type:"ride", ref, bus:isBus, from:p[i].name, to:p[j].name, stops:Math.abs(p[j].idx-p[i].idx), siblings:sibs,
                  fromLat:p[i].lat, fromLng:p[i].lng, toLat:p[j].lat, toLng:p[j].lng,
                  fromIdx:p[i].idx, toIdx:p[j].idx, refId:p[i].refId,
                  towards:legTerminus(ref, p[i].idx, p[j].idx)});
    } else if(steps.length===0){
      steps.push({type:"ride", ref, bus:isBus, from:p[i].name, to:p[i].name, stops:0,
                  fromLat:p[i].lat, fromLng:p[i].lng, toLat:p[i].lat, toLng:p[i].lng, refId:p[i].refId});
    }
    if(j+1<p.length) steps.push({type:"transfer", at:p[j+1].name, ref:p[j+1].ref, bus:p[j+1].kind==='bus'});
    i=j+1;
  }
  // collapse consecutive transfers (pass-through stops): keep first location, final target line
  const cleaned=[];
  for(const s of steps){
    const prev=cleaned[cleaned.length-1];
    if(s.type==='transfer' && prev && prev.type==='transfer'){ prev.ref=s.ref; prev.bus=s.bus; }
    else cleaned.push(s);
  }
  // wrap the ride with access-walk legs (origin → first stop, last stop → destination)
  const out=[];
  /* The minutes to get between the street and the platform (res.accessMin, route planner B) are part of the journey, so they are
     part of the walk step at that end: mins = the street walk + the platform, and accessMin says how much of it is the platform
     (the card prints "incl. 3 min to the platform"). Without them the steps shown would not add up to the headline. */
  const oAcc = (res.accessMin && res.accessMin[0] > 0) ? res.accessMin[0] : 0, dAcc = (res.accessMin && res.accessMin[1] > 0) ? res.accessMin[1] : 0;
  if(res.oWalk!=null && res.oWalk + oAcc > 0.5 && p.length){ const w={type:'walk', mins:res.oWalk + oAcc, to:p[0].name}; if(oAcc) w.accessMin=oAcc; out.push(w); }
  for(const s of cleaned) out.push(s);
  if(res.dWalk!=null && res.dWalk + dAcc > 0.5 && p.length){ const w={type:'walk', mins:res.dWalk + dAcc, from:p[p.length-1].name, dest:true}; if(dAcc) w.accessMin=dAcc; out.push(w); }
  const rideSteps=cleaned.filter(s=>s.type==="ride");
  return { steps:out, segs, total:res.total,
           /* Every ride has 0 stops: you board and get off at the same stop, so this is a walk. */
           walkOnly: rideSteps.length>0 && rideSteps.every(s=>s.stops===0),
           /* What the door-to-door journey costs including waiting. `total` stays travel plus
              walking because that is what the headline has always meant; comparisons between
              options use this instead, since waiting is most of the difference between a route
              that runs now and one that does not. */
           waitTotal: res.waitTotal || 0,
           doorTotal: (res.doorTotal != null) ? res.doorTotal : res.total,
           transfers:cleaned.filter(s=>s.type==="transfer").length,
           stops:cleaned.filter(s=>s.type==="ride").reduce((a,s)=>a+s.stops,0) };
}
/* ---- on-demand REAL geometry: bus road shape (Overpass) + walking paths (OSRM foot) ----
   Nothing is embedded — each leg of a found route is fetched live and cached, so the
   straight placeholder lines get replaced by true road / footpath geometry.            */
const busIdByRef = (()=>{ const m={}; (typeof BUS_DIR!=='undefined'?BUS_DIR:[]).forEach(d=>{ if(d.ref && !(d.ref in m)) m[d.ref]=d.id; }); return m; })();
const busGeoCache={}, footCache={};
let routeToken=0;
function _stitchBus(ways){                               // member ways → one ordered polyline
  if(!ways.length) return [];
  const path = ways[0].geometry.map(g=>[g.lat,g.lon]);
  for(let i=1;i<ways.length;i++){
    let seg = ways[i].geometry.map(g=>[g.lat,g.lon]); if(seg.length<2) continue;
    const last=path[path.length-1];
    if(metersBetween(last,seg[seg.length-1]) < metersBetween(last,seg[0])) seg=seg.reverse();
    if(metersBetween(path[path.length-1],seg[0])<5) seg=seg.slice(1);
    for(const q of seg) path.push(q);
  }
  return path;
}
function _nearestIdx(poly,pt){ let bi=0,bd=Infinity; for(let i=0;i<poly.length;i++){ const dd=metersBetween(poly[i],pt); if(dd<bd){bd=dd;bi=i;} } return bi; }
function _minDist(poly,pt){ let bd=Infinity; for(let i=0;i<poly.length;i++){ const dd=metersBetween(poly[i],pt); if(dd<bd) bd=dd; } return bd; }
function _busPortion(full,a,b){                          // slice the road shape to boarding→alighting
  if(!full||!full.length) return null;
  // baked geometry is an ARRAY OF PATHS (a route split into disconnected chains is kept split so
  // nothing is bridged by a straight chord) — pick the chain that actually covers this leg
  if(Array.isArray(full[0]) && Array.isArray(full[0][0])){
    let best=null, bs=Infinity;
    for(const p of full){ if(p.length<2) continue; const sc=_minDist(p,a)+_minDist(p,b); if(sc<bs){ bs=sc; best=p; } }
    if(!best || bs>1200) return null;                    // leg isn't on this route's road shape
    full = best;
  }
  if(full.length<2) return null;
  const i=_nearestIdx(full,a), j=_nearestIdx(full,b); if(i===j) return null;
  let s=full.slice(Math.min(i,j),Math.max(i,j)+1); if(i>j) s=s.reverse(); return s;
}
async function fetchBusGeom(ref){
  if(ref in busGeoCache) return busGeoCache[ref];
  // baked road shape (from bus-data-<city>.json) — instant, offline, immune to Overpass outages.
  // Previously this always went to Overpass live, so whenever Overpass was busy the leg stayed
  // a straight placeholder line cutting across the city.
  await ensureBusGeom();
  if(BUS_GEOM && BUS_GEOM[ref]) return busGeoCache[ref]=BUS_GEOM[ref];
  const id=busIdByRef[ref]; if(!id) return busGeoCache[ref]=null;
  try{
    const q=`[out:json][timeout:60];relation(${id});out geom;`;
    const r=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',body:q});
    const j=await r.json(); const rel=(j.elements||[]).find(e=>e.type==='relation');
    const ways=(rel?rel.members:[]).filter(m=>m.type==='way'&&m.geometry);
    const full=_stitchBus(ways); return busGeoCache[ref]= full.length>1?full:null;
  }catch(e){ return busGeoCache[ref]=null; }
}
async function fetchFoot(a,b,asked){                     // FOSSGIS public OSRM foot profile
  /* V4.3: this sends the two ends of a walk to a public server, and an end can be the person's own position, so it waits for the
     person's yes (Settings > Online look-ups, or the privacy notice). Without it the walk keeps its straight-line estimate.
     V6.4: `asked` = they were just told what this one request sends and tapped yes (the tourist walk's way back, walk.js). */
  if(!asked && typeof onlineSearchPref !== 'undefined' && !onlineSearchPref) return null;
  const key=a[0].toFixed(4)+','+a[1].toFixed(4)+'|'+b[0].toFixed(4)+','+b[1].toFixed(4);
  if(key in footCache) return footCache[key];
  /* FOSSGIS allows one request a second: each call waits for the next free one */
  const now=Date.now(), at=Math.max(now, fetchFoot.next||0); fetchFoot.next=at+1100;
  if(at>now) await new Promise(ok=>setTimeout(ok, at-now));
  try{
    const u=`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`;
    const r=await fetch(u); const j=await r.json();
    if(j.code!=='Ok'||!j.routes||!j.routes[0]) return footCache[key]=null;
    return footCache[key]={ pts:j.routes[0].geometry.coordinates.map(c=>[c[1],c[0]]), dist:j.routes[0].distance };   // metres: the server's own clock is not used
  }catch(e){ return footCache[key]=null; }
}
function drawWalkPath(pts){ return L.polyline(pts,{color:'#9fb0c0',weight:3,opacity:.9,dashArray:'1,7',lineCap:'round'}).addTo(routeLayer); }
function drawWalkLeg(a,b){ return drawWalkPath([a,b]); }
function drawBusPath(pts,dashed){
  const w=L.polyline(pts,{color:'#fff',weight:7,opacity:.7,lineCap:'round',lineJoin:'round'}).addTo(routeLayer);
  const c=L.polyline(pts,{color:BUS_COLOR,weight:4,opacity:1,lineCap:'round',lineJoin:'round',dashArray:dashed?'2,8':null}).addTo(routeLayer);
  return [w,c];
}
/* The minutes a card quotes: the whole door-to-door journey, waiting and getting to the platform included. `total` is the moving
   time alone and is what the search and the share of each leg are built from; the card, the headline and the timeline all quote
   this one. A walk card has no waiting, so there it is the same number. */
function itDoor(it){ return (it && it.doorTotal != null) ? it.doorTotal : (it ? it.total : 0); }
/* The search's own door-to-door minutes, kept when exact departures replace them in doorTotal (retimeOption). */
function engineDoor(it){ return (it && it.engineDoor != null) ? it.engineDoor : itDoor(it); }
/* Where exact published departures are used, the timeline's span IS the option's door-to-door time: the chip, the order, the
   headline, share/Go/reminder/history all read it from doorTotal. Returns true when the number moved. */
function retimeOption(it, p){
  if(!p || !p.sources.some(x => x.exact || x.arrivalExact)) return false;
  if(it.engineDoor == null) it.engineDoor = itDoor(it);
  const span = p.end - p.start;
  if(Math.abs(span - itDoor(it)) <= 1e-6) return false;
  it.doorTotal = span; return true;
}
/* Rank the cards again on their (now timetable) door times; the card being looked at stays the one being looked at. */
function reRankOptions(){
  if(!currentOpts || !currentOpts.length) return;
  const sel = currentOpts[currentOptIdx];
  sortOptsByPref();
  const i = currentOpts.indexOf(sel); currentOptIdx = i >= 0 ? i : 0;
  renderOptChips();
}
let optsGen = 0;
/* Task 7f (C6): the search (optsGen) during which the rider last tapped a card (renderOptChips). Until they tap one, the open card
   is the app's choice, so after the re-rank below the new fastest card opens; a card they tapped stays open. */
let optTapGen = -1;
/* Final review: leaving a search ends it, as a newer search does. Clear, the clear-route button and switching planner tab call this,
   so a warm-up still loading for the left search gives up (gen !== optsGen) instead of redrawing a cleared trip, refitting the
   map or wiping the Adventure drawing when its timetables arrive. Only runRoute starts a search the warm-up follows again. */
function abandonSearch(){ ++optsGen; }
/* Clear and clear-route END the trip (a tab peek does not): the cards, the chips and the shown itinerary go, so nothing later
   (a language change, a Now/Depart/Arrive reflow) draws the cleared trip back. goCurrent is read null-safely by Go and the assistant. */
function dropTrip(){ document.getElementById('rOpts').innerHTML=''; currentOpts=[]; currentOptIdx=0; goCurrent=null; }
/* After the cards are drawn: read the timetables for EVERY card's rail stations once, time each card on them, and re-rank, so the
   order and the chips are on the same numbers for all cards, not only the open one. A newer search discards a late answer. */
async function warmAllOptions(gen){
  try{
    const opts = currentOpts.slice(), pts = [];
    for(const x of opts) for(const s of (x.it.steps||[])){
      if(s.type!=='ride' || s.bus || s.fromLat==null) continue;
      pts.push({ ref:s.ref, lat:s.fromLat, lng:s.fromLng, bus:false });
      if(s.toLat!=null) pts.push({ ref:s.ref, lat:s.toLat, lng:s.toLng, bus:false });
    }
    if(!pts.length) return;
    await warmTimetables(pts, 6000);
    if(gen !== optsGen || currentOpts.length !== opts.length) return;
    let changed = false;
    for(const x of opts) if(retimeOption(x.it, itinPlan(x.it, plannedStart(x.it)))) changed = true;
    if(!changed) return;
    reRankOptions();
    if(optTapGen !== gen && currentOptIdx !== 0) selectOption(0);   // nobody chose a card: open the one that is fastest now
    else { const cur = currentOpts[currentOptIdx], stepsEl = document.getElementById('rSteps');
      if(cur && stepsEl){ const note = document.getElementById('refineNote');
        stepsEl.innerHTML = timetableHTML(cur.it) + stepsHTML(cur.it);
        if(note && !document.getElementById('refineNote')) stepsEl.insertBefore(note, stepsEl.firstChild); } }
    updatePlanEta(Math.round(itDoor(currentOpts[0].it)));
  }catch(e){ /* the cards keep the search's own numbers */ }
}
// write the refined ETA back to the most-recent history row (and matching favourite)
function updatePlanEta(eta){
  if(planHistory[0]){ planHistory[0].eta=eta; lsSet(LS_HIST,planHistory); }
  if(originPt&&destPt){ const f=planFavs.find(p=>p.oN===originPt.name&&p.dN===destPt.name); if(f){ f.eta=eta; lsSet(LS_FAV,planFavs); } }
  renderPlanLists();
}
// progressively swap straight placeholders for real geometry + refine ETA with real walk times
/* A walk's minutes here are the router's DISTANCE at the rider's own pace (distance / WALK); the router's duration is never read, so
   the walking-pace setting and the card agree. onRefine(delta) lets the caller redraw what shows the minutes. */
async function upgradeRoute(legs, token, baseTotal, onRefine){
  const note=document.getElementById('refineNote');
  let total=baseTotal, refined=false;
  for(const leg of legs){
    if(token!==routeToken) return;
    let real=null, realWalkMin=null;
    if(leg.kind==='bus'){ const full=await fetchBusGeom(leg.ref); if(full) real=_busPortion(full,leg.a,leg.b); }
    else { const fr=await fetchFoot(leg.a,leg.b); if(fr&&fr.pts.length>1){ real=fr.pts; if(fr.dist>0) realWalkMin=fr.dist/WALK; } }
    if(token!==routeToken) return;
    if(real&&real.length>1){
      leg.placeholders.forEach(p=>routeLayer.removeLayer(p));
      leg.placeholders = leg.kind==='bus' ? drawBusPath(real,false) : [drawWalkPath(real)];
    }
    /* the walk it replaces is what its step shows NOW (street minutes only: the platform minutes stay), so opening the same card
       twice never counts the same refinement twice */
    const est = leg.step ? Math.max(0, leg.step.mins - (leg.step.accessMin || 0)) : leg.estWalkMin;
    if(realWalkMin!=null && est!=null){   // swap modelled walk-minutes for the router's real time
      const delta = realWalkMin - est;
      total += delta; refined=true;
      if(leg.step) leg.step.mins += delta;                                  // the step shows the refined walk
      if(onRefine && token===routeToken) onRefine(delta);
      if(!onRefine && baseTotal>0){ const el=document.getElementById('rEta'); if(el) el.textContent=Math.round(total); }   // with onRefine the timeline writes the headline
    }
  }
  if(note && token===routeToken) note.remove();
  if(refined && token===routeToken && (onRefine || baseTotal>0)){   // a caller with no base number (Go reroute, adventure) owns its own display: never write a sum of deltas as the trip's minutes
    let eta = Math.round(total);
    if(onRefine){ const el = document.getElementById('rEta'), v = el && parseInt(el.textContent, 10); if(isFinite(v) && v > 0) eta = v; }   // the history keeps what the card says
    updatePlanEta(eta);
  }
}
/* ==PLANOPTS-START== */
/* Route planner B, task 5: the rules that turn search results into the cards a rider is offered.
     - applyShortBusRule  a bus leg of 1-2 stops that walking beats (shortBusWalkWins, 07b) is walked instead, and the
                          itinerary is re-costed on the engine's real clock. Kept when Settings -> Prefer step-free is on.
     - mergeDuplicates    two cards on the same street or between the same piers (sameOption, 07b) are one card; the quicker
                          door-to-door one is kept and names the other ("46T or 46KT"). Task 7d: so are two single-bus cards
                          whose lines are each among the other's sibling buses (sameStreetBus: bays more than 120 m apart).
     - walkOption         a walk-only card, door to door: straight line x WALK_DETOUR at the rider's pace, with no station, no
                          wait, no access minutes and no fare. Offered when it takes <= 20 min and <= the fastest card + 5.
   Design: docs/superpowers/specs/2026-11-23-route-planner-b-design.md (stage 1, items 3, 10 and 11). */
const WALK_ONLY_MAX = 20, WALK_ONLY_SLACK = 5;
function planAcc(m){ return stationAccessMin(m.ref, m.kind, m.name); }
/* The shown minutes from one path node to the next: the graph edge (edgeMin) when there is one. A gap the short-bus rule left
   (a hop taken out between two other legs) is one change on foot between the two stops, timed like every other change. */
function planStepMin(a, b){
  const am = nodeMeta[a], bm = nodeMeta[b]; let w = Infinity;
  for(const e of (G[a]||[])) if(e.to === b){ const x = edgeMin(e, am, bm); if(x < w) w = x; }
  if(w < Infinity) return w;
  return changeMin(am.name, am.kind, am.ref, bm.name, bm.kind, bm.ref, metersBetween([am.lat,am.lng],[bm.lat,bm.lng]), WALK);
}
/* routeXY's own re-sum, for a path the short-bus rule cut: moving time (walks, access, rides, changes) and the waits, each
   wait read on the real clock when you reach that boarding stop. */
function planReclock(res, path, oWalk, oAcc, dWalk, dAcc){
  const t0 = res.startMin, first = nodeMeta[path[0]];
  let total = oWalk + oAcc;
  let wait = waitAt(first.ref, first.kind==='bus', t0 + total, first.refId);
  for(let i=1; i<path.length; i++){
    const am = nodeMeta[path[i-1]], bm = nodeMeta[path[i]];
    total += planStepMin(path[i-1], path[i]);
    if(bm.ref !== am.ref) wait += waitAt(bm.ref, bm.kind==='bus', t0 + total + wait, bm.refId);
  }
  total += dAcc + dWalk;
  return { path, total, waitTotal: wait, doorTotal: total + wait, startMin: t0,
           oWalk, dWalk, accessMin: [oAcc, dAcc], origin: res.origin, dest: res.dest };
}
/* The legs of a result (runs of one line, as buildItinerary groups them), each with the short-bus rule's inputs: the wait when
   you reach its stop, the ride minutes along the path, the stops ridden and the straight metres from boarding to alighting. */
function planLegs(res){
  const P = res.path, pm = P.map(k=>nodeMeta[k]), legs = [];
  for(let i=0; i<pm.length; ){
    const ref = pm[i].ref, bus = pm[i].kind==='bus'; let j = i;
    while(j+1<pm.length && pm[j+1].ref===ref && (pm[j+1].kind==='bus')===bus) j++;
    legs.push({ i, j, ref, bus }); i = j+1;
  }
  let clock = res.oWalk + (res.accessMin ? res.accessMin[0] : planAcc(pm[0]));
  legs.forEach((L, li) => {
    if(li) clock += planStepMin(P[legs[li-1].j], P[L.i]);
    L.waitMin = waitAt(pm[L.i].ref, L.bus, res.startMin + clock, pm[L.i].refId); clock += L.waitMin;
    L.rideMin = 0; for(let k=L.i; k<L.j; k++) L.rideMin += planStepMin(P[k], P[k+1]);
    clock += L.rideMin;
    L.stops = Math.abs(pm[L.j].idx - pm[L.i].idx);
    L.metres = metersBetween([pm[L.i].lat,pm[L.i].lng], [pm[L.j].lat,pm[L.j].lng]);
  });
  return legs;
}
/* The result an itinerary was built from rides along with it (not enumerable, so the itinerary still serialises as before):
   the map, Go mode and the benchmark draw and time THAT path, not the search's. */
function planAttach(it, res){ Object.defineProperty(it, 'res', { value: res, enumerable: false, configurable: true, writable: true }); return it; }
function applyShortBusRule(res, it){
  if(!res || !res.path || res.path.length < 2 || (it && it.walkOnly)) return it;
  let cur = res, changed = false;
  /* Replacing a leg moves the clock, and with it the waits of the legs after it, so the rule runs again on the re-costed
     route until nothing more changes (a route has a handful of legs; four passes is more than any needs). */
  for(let pass=0; pass<4; pass++){
    const legs = planLegs(cur), P = cur.path, pm = P.map(k=>nodeMeta[k]);
    const win = legs.map(L => L.bus && L.j > L.i &&
      shortBusWalkWins({ bus:true, stops:L.stops, metres:L.metres, waitMin:L.waitMin, rideMin:L.rideMin }, WALK, stepFreePref));
    /* Two kept legs of the SAME line either side of a walked hop would read as one ride with the wrong stops: keep the hop. */
    let kept = legs.filter((L, li) => !win[li]);
    for(let x=1; x<kept.length; x++) if(kept[x].ref===kept[x-1].ref && kept[x].bus===kept[x-1].bus)
      for(let li=legs.indexOf(kept[x-1])+1; li<legs.indexOf(kept[x]); li++) win[li] = false;
    if(!win.some(Boolean)) break;
    changed = true;
    kept = legs.filter((L, li) => !win[li]);
    // the last ride is gone: this route is a walk, door to door
    if(!kept.length) return walkOption(cur.origin, cur.dest, null, true, cur.startMin).it;
    const first = legs.indexOf(kept[0]), last = legs.indexOf(kept[kept.length-1]);
    const o = cur.origin, d = cur.dest, pt = m => [m.lat, m.lng], perM = WALK_DETOUR / WALK;
    let oWalk = cur.oWalk, oAcc = cur.accessMin ? cur.accessMin[0] : planAcc(pm[0]);
    let dWalk = cur.dWalk, dAcc = cur.accessMin ? cur.accessMin[1] : planAcc(pm[pm.length-1]);
    /* A first hop walked: from the door straight to where the hop would have ended, then along the street to the next line's
       stop (as a seeded start is costed: a street walk, no change floor), and that stop's own access minutes. */
    if(first > 0){ const end = pm[legs[first-1].j], b = pm[kept[0].i];
      oWalk = metersBetween([o.lat,o.lng], pt(end))*perM + metersBetween(pt(end), pt(b))*perM; oAcc = planAcc(b); }
    /* A last hop walked: from where the last kept line stops to where the hop would have started, then to the door. */
    if(last < legs.length-1){ const a = pm[kept[kept.length-1].j], start = pm[legs[last+1].i];
      dWalk = metersBetween(pt(a), pt(start))*perM + metersBetween(pt(start), [d.lat,d.lng])*perM; dAcc = planAcc(a); }
    // a middle hop walked leaves a gap in the path: planStepMin times it as one change on foot
    const path = []; kept.forEach(L => { for(let k=L.i; k<=L.j; k++) path.push(P[k]); });
    cur = planReclock(cur, path, oWalk, oAcc, dWalk, dAcc);
  }
  return changed ? planAttach(buildItinerary(cur, true), cur) : it;
}
/* The sibling buses of each bus leg (buildItinerary's lazy mode left them out), for a card that is kept. */
function fillSiblings(it){
  ((it && it.steps) || []).forEach(s => { if(s.type==='ride' && s.bus && s.siblings === undefined)
    s.siblings = siblingBuses([s.fromLat,s.fromLng], [s.toLat,s.toLng], s.ref); });
  return it;
}
/* An option's ride legs in the shape sameOption compares (mode: 'bus' or the line's kind). */
function optLegs(it){
  return ((it && it.steps) || []).filter(s=>s.type==='ride').map(s=>({ ref:s.ref,
    mode: s.bus ? 'bus' : ((lineByRef[s.ref] && lineByRef[s.ref].kind) || 'rail'),
    fromLat:s.fromLat, fromLng:s.fromLng, toLat:s.toLat, toLng:s.toLng }));
}
function optDoor(x){ return (x.it.doorTotal != null) ? x.it.doorTotal : x.it.total; }
/* Route planner B task 7d (C4): parallel buses on one street that stop at neighbouring bays more than 120 m apart (G2: 48N and
   46KT board 264 m apart and get off at the same stop). Two single-bus cards are one when EACH line is among the other's
   sibling buses (siblingBuses, 07: a stop within 300 m of both the boarding and the alighting stop). Both ways, so a line that
   merely passes both ends of a short ride, but whose own ride starts far away, stays a card of its own. The siblings are found
   only for single-bus cards that meet here, and kept on the step (fillSiblings then skips it). */
function singleBusLeg(it){
  const r = ((it && it.steps) || []).filter(s => s.type==='ride');
  return (r.length === 1 && r[0].bus) ? r[0] : null;
}
function legSiblings(s){
  if(s.siblings === undefined) s.siblings = siblingBuses([s.fromLat,s.fromLng], [s.toLat,s.toLng], s.ref);
  return s.siblings || [];
}
/* Fix round 1: and at least one end must be a neighbouring bay (boarding to boarding, or alighting to alighting, within the
   120 m of sameOption). Two avenues ~200 m apart name each other's buses at 300 m, but "P or Q" would hide Q's own bay and
   walk and suggest Q stops at P's bay. The bench's merges hold at the nearer end: G1 76 m, G2 0 m, G4 42 m. NaN never passes. */
const SAME_STREET_NEAR_END = 120;
function sameStreetBus(a, b){
  const x = singleBusLeg(a), y = singleBusLeg(b);
  if(!x || !y || x.ref === y.ref) return false;
  const near = Math.min(metersBetween([x.fromLat,x.fromLng], [y.fromLat,y.fromLng]), metersBetween([x.toLat,x.toLng], [y.toLat,y.toLng]));
  if(!(near <= SAME_STREET_NEAR_END)) return false;
  return legSiblings(x).includes(y.ref) && legSiblings(y).includes(x.ref);
}
function mergeDuplicates(opts){
  const out = [];
  for(const x of opts){
    const lx = optLegs(x.it);
    const j = out.findIndex(y => sameOption(optLegs(y.it), lx) || sameStreetBus(y.it, x.it));
    if(j < 0){ out.push(x); continue; }
    let keep = out[j], drop = x;
    if(optDoor(x) < optDoor(keep)){ keep = x; drop = out[j]; out[j] = keep; }
    // the dropped card is named by the lines where it differs ("46KT"; "34A › M2" when two legs differ)
    const kl = optLegs(keep.it), dl = optLegs(drop.it), own = new Set(kl.map(l=>l.ref));
    const name = dl.filter((l, i) => l.ref !== kl[i].ref).map(l=>l.ref).join(' › ');
    const also = [...(keep.it.also || []), ...(name ? [name] : []), ...(drop.it.also || [])];
    keep.it.also = [...new Set(also)].filter(n => !own.has(n));
  }
  return out;
}
function walkOption(o, d, fastest, always, startMin){
  if(!o || !d) return null;
  const mins = metersBetween([o.lat,o.lng], [d.lat,d.lng]) * WALK_DETOUR / WALK;
  if(!(mins >= 0)) return null;
  if(!always && (mins > WALK_ONLY_MAX || (fastest != null && mins > fastest + WALK_ONLY_SLACK))) return null;
  const res = { path:[], total:mins, waitTotal:0, doorTotal:mins, startMin: (startMin != null) ? startMin : searchStartMin(),
                oWalk:mins, dWalk:0, accessMin:[0,0], origin:o, dest:d, walkOnly:true };
  const it = { steps:[{ type:'walk', mins, from:(o.name || null), dest:true }], segs:[], total:mins, walkOnly:true,
               waitTotal:0, doorTotal:mins, transfers:0, stops:0 };
  return { res, it: planAttach(it, res), sig:'walk' };
}
/* ==PLANOPTS-END== */
let currentOpts=[], currentOptIdx=0;
// build up to N distinct itineraries by penalising lines used in earlier options
function routeOptions(o,d,maxOpts){
  let opts=[]; const sigs=new Set(), penalty=new Set();
  const near = new Map();   // the stops near each end, found once and shared by every search below (routeXY, task 7e)
  /* One clock for the whole set. Each alternative must be judged against the same departure
     moment or they are not comparable, and the wait cache is only sound within one anchor. */
  clearWaitCache();
  let t0 = searchStartMin();
  /* V5.2 (B5): one day for the whole set as well: the plan's (planDay). Every search below, the arrive-by probe included, runs on
     it, so the anchor moving one journey earlier (perhaps before now) never moves the day. */
  const day = planDay();
  /* "Arrive by 09:00" has to be SEARCHED near 09:00, not near now. Anchoring at the current
     clock meant a plan made at 02:00 was costed against a shut network and came back as a
     night-bus crawl, even though the traveller was asking about the morning.

     Two passes: probe from the target to learn roughly how long the journey takes, then anchor
     one journey-length earlier and search properly. The probe is one extra search and gets the
     anchor close enough that the waits it charges are the ones the traveller will meet. */
  if(planWhen && planWhen.mode === 'arrive' && planWhen.min != null){
    const probe = routeXY(o, d, null, planWhen.min, near, day);
    const span = probe ? (probe.doorTotal != null ? probe.doorTotal : probe.total) : 45;
    t0 = planWhen.min - Math.min(240, Math.max(5, span));
  }
  /* Alternatives are best-effort within a time budget. A daytime search costs about 15 ms, so
     all eight run and the budget is never felt. In the small hours the same search costs
     hundreds of milliseconds — waiting dominates every edge, so the distance heuristic cannot
     prune and the frontier spreads across the city — and eight of them made a request take
     three seconds to produce four variations on "wait until morning". The FIRST option is always
     computed however long it takes; only the extras are rationed. */
  const ALT_BUDGET_MS = 1200;   // measured: the pre-existing code spent ~1200 ms here anyway
  const started = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  const elapsed = () => ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - started;
  /* Route planner B: each result has the short-bus rule applied, and duplicates are merged BEFORE the list is capped, so the
     search keeps going until maxOpts DISTINCT cards exist (three 34-series buses on one street are one card, and the slots
     they freed go to genuinely different routes). At most maxOpts+4 searches that COUNT: a result absorbed into an existing
     card does not count (it found nothing new). Every search, counted or not, stays under the hard ceiling
     (3 x (maxOpts+4)) and the time budget above. */
  let walked = false, counted = 0;
  const SEARCH_CEILING = 3*(maxOpts+4);
  /* V5.2 (C4): one line at a time. The search below penalises EVERY line of every card found so far, so a line the trip cannot
     avoid (M3 from Metrokent, M4 from Sabiha Gökçen) carries +45 in every later search and the alternatives that share it
     (M3 › M1A beside card 1's M3 › Marmaray) were never found. So once card 1 exists, up to 3 searches run first that each
     penalise ONE of its lines, in route order, and nothing else; then the cumulative searches fill the slots left, as before.
     A one-line result goes through the same short-bus rule, duplicate check, 2.2x drop and merge, and every one-line search
     counts against SEARCH_CEILING (k) and the time budget like any other. It does not add its lines to `penalty` and does not
     count against maxOpts+4, so the cumulative searches after it run the same penalty sequence V5.0 ran. Blocking (avoided
     lines and modes, a notice's closed track or stations) is routeXY's own and applies to every search, these included.
     A card 1 of one line skips its one-line search: that search IS the cumulative loop's next one (same penalty, same answer). */
  let oneLine = null;   // the lines still to try one at a time (null until card 1 exists)
  let slowRun = 0;      // cumulative results dropped as too slow, in a row (fix round 2)
  /* V5.2 (C4 fix round 1, speed): a search whose answer cannot change is not run again. A line penalty only ever ADDS cost (+45
     when a route boards that line), so if an earlier search with penalty Q found route R, and a later penalty P holds all of Q
     plus only lines R never boards, R costs the same under P while every other route costs the same or more: R is the answer
     again. G10: the one-line search {M5} finds bus 522, and the cumulative {M5, Metrobüs} would only find 522 again. Same
     clock, day, ends and blocking for every search of one request, so nothing else can differ. */
  const answers = [];
  const search = pen => {
    for(const a of answers){
      let same = true;
      for(const x of a.pen) if(!pen || !pen.has(x)){ same = false; break; }
      if(same && pen) for(const x of pen) if(!a.pen.has(x) && a.refs.has(x)){ same = false; break; }
      if(same) return a.res;
    }
    const res = routeXY(o, d, pen, t0, near, day);
    if(res && res.path) answers.push({ pen: new Set(pen || []), refs: new Set(res.path.map(k => nodeMeta[k] && nodeMeta[k].ref)), res });
    return res;
  };
  for(let k=0; k<SEARCH_CEILING && counted<maxOpts+4 && opts.length<maxOpts; k++){
    /* the time budget applies once ANY candidate exists, the walk card included: at night every search can be slow */
    if((opts.length >= 1 || walked) && elapsed() > ALT_BUDGET_MS) break;
    const single = (oneLine && oneLine.length) ? oneLine.shift() : null;
    const res=search(single ? new Set([single]) : (penalty.size?penalty:null));
    if(!res){ if(single) continue; break; }
    const it0=buildItinerary(res, true), penBefore=penalty.size;
    if(!single) it0.steps.forEach(s=>{ if(s.type==='ride') penalty.add(s.ref); });   // steer the next search onto other lines
    /* The engine's 0-stop "ride" (a single-node path) is a walk: the door-to-door walk card below replaces it. When it is the
       engine's OWN answer (the first, unpenalised search) the card is ALWAYS offered, whatever its length, so an answer the
       engine finds is never lost. A walk a later search falls back to only because the good lines now carry +45 is no such
       answer: the card then follows the normal rule (<= 20 min and <= fastest + 5). The same holds for a route the short-bus
       rule collapsed into a walk. A one-line search's walk is such a fallback: it is passed over. */
    if(it0.walkOnly){ if(single) continue; if(penBefore === 0) walked = true; counted++; if(penalty.size === penBefore) break; continue; }
    const it=applyShortBusRule(res, it0);
    if(it.walkOnly){ if(single) continue; if(penBefore === 0) walked = true; counted++; if(penalty.size === penBefore) break; continue; }
    const sig=it.steps.filter(s=>s.type==='ride').map(s=>(s.bus?'b':'')+s.ref).join('>');
    /* A route seen before whose lines were all penalised already: the penalty did not change, so the next search would
       return it again. Nothing new can come, stop. (A one-line search that finds a card already offered just moves on.) */
    if(sigs.has(sig)){ if(single) continue; if(penalty.size === penBefore) break; counted++; continue; }
    if(!single) sigs.add(sig);
    /* V5.2 (B7): a card more than 2.2x the fastest door time found so far is no useful alternative. It is dropped HERE, before it
       counts or takes a slot, so a slow bus card cannot use up the room a later, better search needs. Its lines stay penalised
       (added above), so the next search looks elsewhere. The first card is never dropped. V5.2 (C4 fix round 1): the slot stays free
       but the search COUNTS against maxOpts+4, V5.0's search bound, so a run of slow results cannot keep the loop going.
       Fix round 2 (speed, G10 08:30): two slow results in a row end the refills. The penalties only grow, so once two searches
       in a row have come back too slow the rest are slower searches for little (no benchmark trip found a card after two). */
    if(opts.length && optDoor({ it }) > 2.2 * Math.min(...opts.map(optDoor))){ if(!single){ counted++; if(++slowRun >= 2) break; } continue; }
    if(!single) slowRun = 0;
    if(single) sigs.add(sig);   // a slow one-line result is not remembered: the cumulative search judges it as V5.0 did
    const before = opts.length;
    opts = mergeDuplicates(opts.concat([{ res: it.res || res, it, sig }]));
    if(!single && opts.length > before) counted++;
    if(oneLine === null && opts.length){
      const lines = [...new Set(opts[0].it.steps.filter(s=>s.type==='ride').map(s=>s.ref))].slice(0, 3);
      oneLine = lines.filter(r => !(penalty.size === 1 && penalty.has(r)));
    }
    /* Absorbed into a card on the same street: it found nothing new, so it does not count against maxOpts+4 (G1's street
       has seven parallel buses; counting them left no search for the U1 / 57UL card). The bundle's other buses are NOT
       penalised in advance: a sibling list (any line with a stop near both ends, even at 120 m) also names lines whose
       own best ride is a different card, and penalising them lost exactly that card (G1's U1, measured 23 Nov). A line is
       folded into a card only once its own search has found it (task 7d: sameStreetBus, both ways). */
  }
  /* Drop unreasonable detours (>2.2x the fastest card), measured door-to-door, or a route whose whole cost is an overnight wait
     survives the filter. V5.2 (B7): from the FASTEST card, not card 1 (the loop above applies it as results arrive; this pass
     catches a card kept before a faster one turned up). Card 1 is always kept. */
  if(opts.length>1){ const best=Math.min(...opts.map(optDoor));
    opts = opts.filter((o,i)=> i===0 || optDoor(o)<=best*2.2); }
  /* The walk card: when walking door to door takes <= 20 min and <= the fastest card + 5, or always when the engine's answer
     (or a route the short-bus rule collapsed) was a walk. It takes a slot of its own; over the cap, the slowest alternative
     (never the first) makes room. */
  const fastest = opts.length ? Math.min(...opts.map(optDoor)) : null;
  const walk = walkOption(o, d, fastest, walked, t0);
  if(walk){
    opts.push(walk);
    if(opts.length > maxOpts){ let worst = -1;
      opts.forEach((x,i)=>{ if(i>0 && x!==walk && (worst<0 || optDoor(x)>optDoor(opts[worst]))) worst=i; });
      if(worst > 0) opts.splice(worst, 1); }
  }
  /* V5.2 (B5, review round 1): each card keeps the day it was searched on. A redraw after the chosen minute has passed (Friday
     08:25 "depart 08:30", redrawn at 08:31) would otherwise read 08:30 < now as tomorrow and time the trip on Saturday. */
  /* V5.2 (final review): and the choice it was searched with (a copy: the time box edits planWhen in place), so itinPlan can tell a
     redraw of the same choice from a switch to another one. */
  const when = { mode: planWhen && planWhen.mode, min: planWhen && planWhen.min };
  opts.forEach(x => { fillSiblings(x.it); x.it.dayType = day; x.it.dayWhen = when; });
  return opts;
}
/* The card's line text: the walk card is "Walk"; a merged card names the other lines ("🚌46T or 46KT"). */
const optLines = it => {
  if(it.walkOnly) return t('optWalkOnly');
  const s = it.steps.filter(s=>s.type==='ride').map(s=> s.bus?('🚌'+s.ref):s.ref).join(' › ') || t('optWalkOnly');
  return (it.also && it.also.length) ? s + ' ' + t('optOr').replace('{l}', it.also.join(', ')) : s;
};
function renderOptChips(){
  const el=document.getElementById('rOpts');
  if(currentOpts.length<2){ el.innerHTML=''; return; }
  const sorts=[['pref',t('sortBest')],['time',t('sortTime')],['changes',t('sortChanges')],['walk',t('sortWalk')],['fare',t('sortFare')]].filter(sv=> sv[0]!=='fare' || fareKnown());
  el.innerHTML=`<div class="ropts-h">${t('alternatives')}</div>`
    +`<div class="ropts-sort">${sorts.map(sv=>`<button data-sort="${sv[0]}" class="${optSort===sv[0]?'on':''}">${sv[1]}</button>`).join('')}</div>`
    +currentOpts.map((o,i)=>`<div class="ropt${i===currentOptIdx?' sel':''}" data-i="${i}">
      <div class="ro-t">${i===0?(routePref==='easy'?t('easiest'):t('fastest')):t('option')+' '+(i+1)}</div>
      <div class="ro-m">${Math.round(itDoor(o.it))}<small> ${t('minUnit')}</small></div>
      <div class="ro-s">${optLines(o.it)}</div></div>`).join('');
  el.querySelectorAll('.ropt').forEach(c=> c.addEventListener('click', ()=>{ optTapGen = optsGen; selectOption(+c.dataset.i); }));   // the rider's own choice (warmAllOptions)
}
// the rail/bus refs an itinerary actually rides (walking legs contribute nothing)
function itinRefs(it){
  const s=new Set();
  ((it&&it.steps)||[]).forEach(st=>{ if(st.type==='ride' && st.ref) s.add(st.ref); });
  return s;
}
function selectOption(idx){
  if(!currentOpts[idx]) return;
  currentOptIdx=idx;
  setRouteFocus(itinRefs(currentOpts[idx].it));
  document.querySelectorAll('#rOpts .ropt').forEach(c=> c.classList.toggle('sel', +c.dataset.i===idx));
  showItinerary(currentOpts[idx].res, currentOpts[idx].it);
}
// draw + list a single itinerary (shared by the option chips)
// draw one itinerary's placeholders into routeLayer; collects geometry-upgrade legs + extent
function drawItin(res, it, allPts, legs){
  const o=res.origin, d=res.dest;
  const pm=res.path.map(k=>nodeMeta[k]);
  if(!pm.length){                     // the walk card: door to door, no station
    const a=[o.lat,o.lng], b=[d.lat,d.lng];
    legs.push({kind:'walk',a,b,estWalkMin:it.total,step:(it.steps||[])[0],placeholders:[drawWalkLeg(a,b)]}); allPts.push(a,b); return;
  }
  const wsteps=(it.steps||[]).filter(x=>x.type==='walk');
  const firstStop=[pm[0].lat,pm[0].lng], lastStop=[pm[pm.length-1].lat,pm[pm.length-1].lng];
  if(res.oWalk>0.5){ const a=[o.lat,o.lng]; legs.push({kind:'walk',a,b:firstStop,estWalkMin:res.oWalk,step:wsteps.find(x=>!x.dest),placeholders:[drawWalkLeg(a,firstStop)]}); allPts.push(a,firstStop); }
  if(res.dWalk>0.5){ const b=[d.lat,d.lng]; legs.push({kind:'walk',a:lastStop,b,estWalkMin:res.dWalk,step:wsteps.find(x=>x.dest),placeholders:[drawWalkLeg(lastStop,b)]}); allPts.push(lastStop,b); }
  // transfer walks: every boundary where the line/mode changes along the path
  { let i=0; while(i<pm.length){ const ref=pm[i].ref, bus=pm[i].kind==='bus'; let j=i;
      while(j+1<pm.length && pm[j+1].ref===ref && (pm[j+1].kind==='bus')===bus) j++;
      if(j+1<pm.length){ const a=[pm[j].lat,pm[j].lng], b=[pm[j+1].lat,pm[j+1].lng];
        if(metersBetween(a,b)>25){ legs.push({kind:'walk',a,b,placeholders:[drawWalkLeg(a,b)]});   /* a change keeps the engine's own minutes (hub time or street walk): only its path is drawn */ allPts.push(a,b); } }
      i=j+1; } }
  it.segs.forEach(seg=>{
    const pts = seg.bus ? seg.coords : subPath(lineByRef[seg.ref], seg.s0, seg.s1);
    if(!pts || pts.length<2) return;
    if(seg.bus){
      legs.push({kind:'bus', ref:seg.ref, a:pts[0], b:pts[pts.length-1], placeholders:drawBusPath(pts,true)});
    } else {
      const col=lineByRef[seg.ref].color;
      L.polyline(pts,{color:"#fff",weight:9,opacity:.85,lineCap:'round'}).addTo(routeLayer);
      L.polyline(pts,{color:col,weight:4.5,opacity:1,lineCap:'round'}).addTo(routeLayer);
    }
    pts.forEach(p=>allPts.push(p));
  });
}
/* ===== depart at / arrive by =============================================================
   The routing graph holds no timetable, so this does NOT re-route by time — it anchors the
   journey to a clock. Waiting comes from each line's published headway (you wait about half
   a headway on average); the per-leg split is proportional to the router's own total, so the
   headline ETA can never contradict the steps; and every ride is checked against its
   operating hours at the moment you would actually board it. It is labelled an estimate
   because it is one: the only exact times this app holds are bus first/last/headway. ===== */
let planWhen = { mode:'now', min:null };
/* The one way to change when a journey is planned for. The segmented control used to set
   planWhen directly, which meant anything else that wanted to plan for a different time — the
   assistant answering "how do I get there by nine" — would move the engine without moving the
   buttons, and the panel would then describe a journey the controls denied. */
function setPlanWhen(mode, min){
  planWhen.mode = mode;
  planWhen.min = (mode === 'now') ? null : min;
  const seg = document.getElementById('whenSeg'), inp = document.getElementById('whenTime');
  if(seg) [...seg.children].forEach(b =>
    b.classList.toggle('active', b.getAttribute && b.getAttribute('data-when') === mode));
  if(inp){
    inp.disabled = (mode === 'now');
    if(mode !== 'now' && min != null)
      inp.value = String(Math.floor((((min % 1440) + 1440) % 1440) / 60)).padStart(2,'0') + ':' +
                  String(((min % 60) + 60) % 60).padStart(2,'0');
  }
}
function fmtMinOfDay(m){
  m = Math.round(((m % 1440) + 1440) % 1440);
  const h = Math.floor(m / 60), mm = m % 60;
  if(clock24) return String(h).padStart(2,'0') + ':' + String(mm).padStart(2,'0');
  const ap = h < 12 ? 'AM' : 'PM', h12 = (h % 12) || 12;
  return h12 + ':' + String(mm).padStart(2,'0') + ' ' + ap;
}
/* Waiting now comes from the departure oracle rather than from half a headway everywhere.
   Where an exact timetable is held the wait is the real gap to the real next departure; where
   only a frequency is published it is still half a headway, but it SAYS so. */
function rideWait(step, atMin){
  const d = departureInfo(step.ref, { afterMin: atMin != null ? atMin : nowIstanbulMin(),
                                      bus: !!step.bus, lat: step.fromLat, lng: step.fromLng });
  return (d.waitMin != null) ? d.waitMin : expectedWaitFor(lineTiming(step.ref).hwMin || 10);
}
/* Route planner B task 7f (C6): how far before the caught departure the one before it left. A timetable gives it exactly (the
   latest listed time before it, yesterday's last when it is the first of the day); an operator headway or a published frequency
   gives one headway. Null when nothing says. */
function prevDepartureGap(dep){
  if(!dep) return null;
  if(dep.exact && dep.next != null && dep.times && dep.times.length){
    let prev = null;
    for(const v of dep.times) for(const x of [v - 1440, v]) if(x < dep.next - 1e-9 && (prev == null || x > prev)) prev = x;
    return prev != null ? dep.next - prev : null;
  }
  return dep.headwayMin > 0 ? dep.headwayMin : null;
}
/* How much earlier to start a plan that still arrives late, so it catches the departure before the one it caught. On a line
   every 30 minutes the shifts above move the start by the few minutes of overshoot, and each one catches the same train again.
   The leg stepped back is the LAST ride with an exact departure: that train is what sets the arrival. The new start reaches its
   stop just before the earlier departure (the latest start that catches it, not a whole interval earlier). With no exact
   departure anywhere the step is one headway of the first ride. */
function arriveStepBack(p){
  const rides = p.rows.filter(r => r.s.type === 'ride');
  if(!rides.length) return 0;
  const exact = rides.filter(r => r.dep && r.dep.exact && r.dep.next != null);
  const r = exact.length ? exact[exact.length - 1] : rides[0];
  const gap = prevDepartureGap(r.dep);
  if(!(gap > 0)) return 0;
  if(!exact.length) return gap;
  const ready = (r.xfer && r.xfer.readyMin != null) ? Math.max(r.board - r.wait, r.xfer.readyMin) : r.board - r.wait;   // on the platform
  return Math.max(0, ready - (r.board - gap)) + 0.01;
}
/* V5.2 (B5): the day type this plan runs on, honouring the Now / Depart / Arrive choice (planDayType: a chosen time earlier than
   now is tomorrow). routeOptions decides it once per search and stores it on each card (it.dayType), which the timeline and its
   re-time (itinPlan) reuse, so their waits agree however much later the card is redrawn. */
function planDay(){ return planDayType(planWhen, nowIstanbulMin(), istWeekday()); }
// minute-of-day this itinerary should start at, honouring the Now / Depart / Arrive choice
function plannedStart(it){
  if(planWhen.mode === 'now' || planWhen.min == null) return nowIstanbulMin();
  if(planWhen.mode === 'depart') return planWhen.min;
  /* arrive by: work back from the ENGINE's door-to-door minutes (stable: itDoor becomes the timetable span once exact departures
     are read, and an anchor that moved with it would move on every redraw), then, where exact departures make the trip longer,
     start earlier by the overshoot so it still arrives by the time asked (a few passes: each shift changes the gaps a little) */
  let s0 = planWhen.min - engineDoor(it);
  try{
    let late = null;
    for(let k=0; k<=4; k++){ const p = itinPlan(it, s0); late = (p.end > planWhen.min + 0.01) ? p : null; if(!late || k === 4) break; s0 -= (p.end - planWhen.min); }
    /* Task 7f (C6): still late after the shifts (a long-headway line). Step back to the departure before the one caught and plan
       once more; that start is kept only when it arrives earlier, so when nothing better exists the shifts' answer stands. */
    if(late){ const back = arriveStepBack(late); if(back > 0 && itinPlan(it, s0 - back).end < late.end) s0 -= back; }
  }catch(e){ /* the plain anchor stands */ }
  return s0;
}
/* Walk the journey forward through the clock, asking the oracle at each boarding rather than
   assuming half a headway. Each ride records WHERE its time came from, so the summary can say
   how much of the journey is actually known and how much is an expectation.

   Every change is checked for feasibility: arrival + measured walk + interchange buffer is
   compared against the real next departure, and when the connection cannot be made the plan
   rolls forward to the one that can instead of quietly quoting a time nobody could achieve. */
/* V5.2 (final review): the minutes a change between two rides is shown as, in the timeline AND in Go (one number everywhere):
   changeMin (the hub time or the street walk at the rider's pace), never under the interchange buffer of the station boarded. */
function changeWalkMin(nameA, kindA, refA, nameB, kindB, refB, metres){
  return Math.max(transferBuffer(nameB), changeMin(nameA, kindA, refA, nameB, kindB, refB, metres, WALK));
}
function itinPlan(it, startMin){
  const steps = it.steps || [];
  const kindOf = s => s.bus ? 'bus' : ((lineByRef[s.ref] && lineByRef[s.ref].kind) || 'rail');
  /* The minutes each change takes are the engine's own (route planner B): changeMin, the hub time inside a big interchange or the
     street walk at the rider's pace elsewhere, and never under the interchange buffer. The old reading (the straight walk plus the
     buffer, then a wait on top) counted the change twice, once in the router's total and once here. */
  const chg = steps.map((s, i) => {
    if(s.type !== 'transfer') return 0;
    let a = null, b = null;
    for(let k = i - 1; k >= 0; k--) if(steps[k].type === 'ride'){ a = steps[k]; break; }
    for(let k = i + 1; k < steps.length; k++) if(steps[k].type === 'ride'){ b = steps[k]; break; }
    if(!a || !b) return 0;
    const m = (a.toLat != null && b.fromLat != null) ? metersBetween([a.toLat, a.toLng], [b.fromLat, b.fromLng]) : 0;
    return changeWalkMin(a.to, kindOf(a), a.ref, b.from, kindOf(b), b.ref, m);
  });
  /* The rides share what is left of the router's moving total once the walks (platform minutes included) and the changes are taken
     out, by stops ridden; so the parts sum to the headline's moving time by construction. */
  const rideRaw = steps.map(s => s.type === 'ride' ? Math.max(1, (s.stops || 1) * 1.5) : 0);
  const rideRawSum = rideRaw.reduce((a, b) => a + b, 0);
  const fixed = steps.reduce((a, s, i) => a + (s.type === 'walk' ? (s.mins || 0) : chg[i]), 0);
  const rideTotal = (it.total != null) ? Math.max(0, it.total - fixed) : rideRawSum;
  const rows = []; let t = startMin, wait = 0;
  const sources = []; let prevRide = null, prevExact = false, prevOff = startMin, missed = 0;
  /* V5.2 (B5): the plan's day, for the departures asked for below and for the engine's waits (waitAt reads the search day): the
     day the card was searched on (routeOptions stores it), or planDay() for a trip that never came from routeOptions.
     V5.2 (final review): the searched day holds only while the Now / Depart / Arrive choice is still the one the card was searched
     with (it.dayWhen). A switch after the search (Friday 23:00 "Now", then "Depart 08:30") redraws the card without a new search,
     and that is the new choice's day (Saturday), not Friday's columns. The same choice redrawn later keeps its day (Task 4). */
  const dw = it.dayWhen, sameWhen = !!(dw && planWhen && dw.mode === planWhen.mode && (dw.mode === 'now' || dw.min === planWhen.min));
  const day = useRouteDay((it.dayType && sameWhen) ? it.dayType : planDay());

  steps.forEach((s, i) => {
    if(s.type === 'ride'){
      let xfer = null;
      if(prevRide){
        /* Whether a missed connection may be NAMED depends on whether the previous leg's
           arrival was read off a timetable or merely estimated — prevExact carries that
           forward, and the oracle refuses to name a train when it is false. */
        xfer = checkTransfer(prevOff, { lat:prevRide.toLat, lng:prevRide.toLng, name:prevRide.to },
                                { lat:s.fromLat, lng:s.fromLng, ref:s.ref, bus:!!s.bus,
                                  name:s.from, towards:s.towards,
                                  fromIdx:s.fromIdx, toIdx:s.toIdx, toLat:s.toLat, toLng:s.toLng },
                                { arrivalExact:prevExact, day });
        if(xfer.verdict === 'infeasible') missed++;
      }
      /* You cannot board before you can physically be on the platform: the change has already moved the clock on (its row), and
         where an exact departure is held the measured walk plus the buffer must fit too. */
      const ready = xfer ? Math.max(t, xfer.readyMin) : t;
      const d = departureInfo(s.ref, { afterMin: ready, bus: !!s.bus,
                                       lat: s.fromLat, lng: s.fromLng,
                                       towards: s.towards, fromIdx: s.fromIdx, toIdx: s.toIdx,
                                       toLat: s.toLat, toLng: s.toLng, day });
      /* Board at the real departure when one is known. Otherwise the wait is the ENGINE's (waitAt at the minute you arrive: the
         rush-hour headway, or the minutes until the line starts running), so the timeline cannot disagree with the card; only a
         step with no line id falls back to the oracle's own expectation. */
      const board = (d.exact && d.next != null)
                  ? Math.max(d.next, ready)
                  : t + ((s.refId != null) ? waitAt(s.ref, !!s.bus, t, s.refId)
                                           : (d.waitMin != null ? d.waitMin : expectedWaitFor(d.headwayMin || 10)));
      const w = Math.max(0, board - t); wait += w; t = board;

      /* How long the ride itself takes. The scaled share of the router's path cost is the
         physical estimate; where both ends publish a timetable, the operator's own sequences
         give the real run time and the estimate is demoted to picking which of the aliased
         offsets was meant. Null from legArrival is the ordinary case, not a failure. */
      let dur = rideRawSum ? rideRaw[i] / rideRawSum * rideTotal : 0, arrExact = false, run = null;
      if(!s.bus && s.toLat != null){
        const la = legArrival(s.ref, { lat:s.fromLat, lng:s.fromLng }, { lat:s.toLat, lng:s.toLng },
                              { towards:s.towards, fromIdx:s.fromIdx, toIdx:s.toIdx }, t, dur);
        if(la){ dur = la.runMin; arrExact = true; run = la; }
      }
      sources.push({ ref:s.ref, source:d.source, confidence:d.confidence,
                     exact:d.exact, arrivalExact:arrExact });
      rows.push({ s, wait:w, board:t, off:t + dur, dep:d, xfer, run, arrivalExact:arrExact });
      t += dur; prevOff = t;
      prevRide = s; prevExact = arrExact;
    } else {
      const dur = s.type === 'walk' ? (s.mins || 0) : chg[i];
      rows.push({ s, board:t, off:t + dur }); t += dur;
    }
  });
  /* travelMin is the journey without the waiting. While every leg is a share of the router's total it equals the router's own total
     by construction; once a leg is trip-matched it becomes the real figure. The headline quotes the whole span (end - start), the
     same door-to-door number the card quotes. */
  return { rows, start:startMin, end:t, wait, sources, travelMin: (t - startMin) - wait,
           conf: journeyConfidence(sources), missedConnections: missed,
           exactArrivals: sources.filter(x=>x.arrivalExact).length };
}
// the summary strip above the steps, plus any "that line is shut then" warnings
function timetableHTML(it){
  const p = itinPlan(it, plannedStart(it));
  /* The old strip said "estimated from published frequencies" on every journey, including ones
     built entirely from published timetables — understating what the app knows as badly as the
     arrivals board once overstated it. Say which it is. */
  /* keep the headline in step with the timeline it summarises: its whole span, waiting included (the card's door-to-door number;
     the two differ only where exact published departures replace the engine's expected waits) */
  if(p.end - p.start > 0){
    const eta = document.getElementById('rEta');
    if(eta) eta.textContent = Math.round(p.end - p.start);
    /* Exact published departures make this the option's door time everywhere (retimeOption), and the cards are ranked again. */
    if(retimeOption(it, p) && typeof currentOpts !== 'undefined' && currentOpts.some(o => o.it === it)) reRankOptions();
  }
  const c = p.conf || { level:'low', exactLegs:0, legs:0, allExact:false };
  const basis = c.allExact ? t('ttConfHigh')
              : c.exactLegs ? t('ttConfMixed').replace('{n}', c.exactLegs).replace('{m}', c.legs)
              : t(HAS.lineTiming && !(CITY.rail && c.level === 'low') ? 'ttEst' : 'ttEstNone');   // V6.0.1: "published frequencies" only where there are some; V6.0.2c: in a province whose rail has a timetable and whose buses have none, only when every leg rides a timetabled line
  /* An overnight gap is not "waiting". Once exact timetables arrived, a plan made at 01:42
     could read "Depart 01:42 → Arrive 06:41 incl. ~274 min waiting" — truthful arithmetic that
     buries the only fact that matters, which is that nothing runs for another four hours. Say
     that first, and quote the departure the traveller would actually catch. */
  const firstRide = p.rows.find(r => r.s.type === 'ride');
  const longWait = firstRide && firstRide.wait >= 60;
  /* The gap is not always at the start. Planning at 23:30 can produce a journey that boards
     immediately and then waits all night for a line that shuts before you reach it — the total
     said "~365 min waiting" without ever saying which leg, or why. Name it. */
  let stuckRide = null;
  if(!longWait) for(const r of p.rows)
    if(r.s.type === 'ride' && r.wait >= 60 && (!stuckRide || r.wait > stuckRide.wait)) stuckRide = r;

  let html = '<div class="tt-row">' +
    '<span>' + svgEsc(t('ttDepart')) + ' <b>' + fmtMinOfDay(longWait ? firstRide.board : p.start) + '</b></span>' +
    '<span>→</span>' +
    '<span>' + svgEsc(t('ttArrive')) + ' <b>' + fmtMinOfDay(p.end) + '</b></span>' +
    (!longWait && p.wait >= 1 ? '<span class="tt-est">' + svgEsc(t('ttWait').replace('{n}', Math.round(p.wait))) + '</span>' : '') +
    '<span class="tt-est tt-conf-' + svgEsc(c.level) + '">' + svgEsc(basis) + '</span></div>';
  if(longWait) html += '<div class="tt-row tt-warn">⚠ ' +
    svgEsc(t('ttFirstService').replace('{t}', fmtMinOfDay(firstRide.board))) + '</div>';
  else if(stuckRide) html += '<div class="tt-row tt-warn">⚠ ' +
    svgEsc(t('ttWaitsFor').replace('{l}', stuckRide.s.ref).replace('{t}', fmtMinOfDay(stuckRide.board))) + '</div>';
  if(p.missedConnections) html += '<div class="tt-row tt-warn">⚠ ' + svgEsc(t('ttMissed')) + '</div>';
  const shut = [];
  p.rows.forEach(r => {
    if(r.s.type !== 'ride' || r.s.bus) return;
    const c = lineClosedAt(r.s.ref, r.board);
    if(c && c.why === 'hours') shut.push(r.s.ref + ' (' + c.hours + ')');
  });
  if(shut.length) html += '<div class="tt-row tt-warn">⚠ ' +
    svgEsc(t('ttShut').replace('{l}', shut.join(', '))) + '</div>';
  return html;
}

/* Warm the exact timetables for an itinerary's boarding stations, then re-render its timing if
   anything new arrived and the user has not moved on. Silent by design: nothing is promised
   before it lands, so there is nothing to apologise for if it never does. */
async function warmItineraryTimetables(it, token, stepsEl){
  try{
    /* BOTH ends of every rail leg. The boarding station gives the departure; the alighting
       station is what makes the arrival real — the run time is the offset that aligns the two
       stations' published sequences, so one end alone can only ever produce an estimate. */
    const pts = [];
    for(const s of (it.steps||[])){
      if(s.type!=='ride' || s.bus || s.fromLat==null) continue;
      pts.push({ ref:s.ref, lat:s.fromLat, lng:s.fromLng, bus:false });
      if(s.toLat!=null) pts.push({ ref:s.ref, lat:s.toLat, lng:s.toLng, bus:false });
    }
    if(!pts.length) return;
    const added = await warmTimetables(pts, 6000);
    if(!added) return;
    if(token !== routeToken) return;                       // a newer route replaced this one
    if(!stepsEl || !stepsEl.isConnected) return;
    const note = document.getElementById('refineNote');    // keep the geometry notice if present
    stepsEl.innerHTML = timetableHTML(it) + stepsHTML(it);
    if(note && !document.getElementById('refineNote')) stepsEl.insertBefore(note, stepsEl.firstChild);
  }catch(e){ /* timing stays at the tier it already had */ }
}
function showItinerary(res, it){
  const stepsEl=document.getElementById('rSteps');
  routeLayer.clearLayers();
  const token=++routeToken;     // invalidate any geometry fetches still in flight
  document.getElementById('rEta').textContent=Math.round(itDoor(it));
  document.getElementById('rStops').textContent=it.stops;
  document.getElementById('rTr').textContent=it.transfers;
  { const fe=estimateFare(it), fEl=document.getElementById('rFare');
    if(fEl) fEl.innerHTML = fe.taps ? fareRowHTML(fe, compareCards(()=>estimateFare(it))) : '';
    renderRouteWarnings(it); }
  const allPts=[], legs=[];
  drawItin(res, it, allPts, legs);
  /* on a phone the route is fitted into the part of the map the top bar and the planner sheet leave in view (V4.4.1) */
  const fitPad = typeof mapFitPad==='function' ? mapFitPad() : null;
  if(allPts.length) map.fitBounds(L.latLngBounds(allPts).pad(fitPad ? 0.04 : 0.25), fitPad || {});
  const jm=document.getElementById('rJourney'); if(jm) jm.innerHTML = journeyHTML(it, res);
  stepsEl.innerHTML = timetableHTML(it) + stepsHTML(it);
  if(legs.length){
    const note=document.createElement('div'); note.className='none'; note.id='refineNote';
    note.textContent='⏳ Loading real road & footpath geometry…';
    stepsEl.insertBefore(note, stepsEl.firstChild);
    upgradeRoute(legs, token, itDoor(it), delta => {
      /* an online walk replaced the modelled one: the card, the chip and the timeline move with it, so they still agree */
      it.total += delta; if(it.doorTotal != null) it.doorTotal += delta; if(it.engineDoor != null) it.engineDoor += delta;
      if(token !== routeToken || !stepsEl.isConnected) return;
      const note2 = document.getElementById('refineNote');
      stepsEl.innerHTML = timetableHTML(it) + stepsHTML(it);
      if(note2) stepsEl.insertBefore(note2, stepsEl.firstChild);
      if(currentOpts.some(o => o.it === it)) reRankOptions();      // the chips and the order move with the refined walk
    });
  }
  /* Fetch the operator's exact timetables for the stations this journey actually boards at,
     then redraw. The plan above is already correct and already labelled — this upgrades it
     from "about every 4–9 minutes" to "the 19:58, and you have 3 minutes to change". Deliberately
     after first paint: the answer must never wait on a network call, and if the API is down the
     user keeps the frequency-based plan instead of a spinner. */
  warmItineraryTimetables(it, token, stepsEl);

  goCurrent = { res, it };                                  // remember the shown itinerary for "Go" mode
  const gs=document.getElementById('goStart'); if(gs) gs.style.display='';
}

/* ===========================================================================
   LIVE "GO" JOURNEY MODE — an in-trip companion. After planning, tap ▶ Start and
   the app tracks you with GPS along the route: current step, "get off in N stops",
   transfer prompts, a buzz when your stop is next, and live progress. Manual ◀ ▶
   for tunnels where GPS drops. Uses only the plan + GPS already in the app.
   =========================================================================== */
let goCurrent=null;    // {res,it} currently shown
let goState=null;      // active run: {plan, si, stopIdx, watchId, lastBuzz}
function buildGoPlan(res, it){
  const pm=res.path.map(k=>nodeMeta[k]);
  const oName=(res.origin&&res.origin.name)||t('from'), dName=(res.dest&&res.dest.name)||t('to');
  const steps=[];
  /* Task 7f (C6): the walks are the CARD's own walk steps (buildItinerary): the street walk plus the platform minutes
     (res.accessMin), and an online walking path's refinement once the card has one, so Go says what the card says. */
  const cardWalks=(it.steps||[]).filter(s=>s.type==='walk'), wIn=cardWalks.find(s=>s.dest);
  /* the walk out is the card's walk BEFORE its first ride (a middle walk, with no walk out, must not be taken for it) */
  const firstRide=(it.steps||[]).findIndex(s=>s.type==='ride'), wOut=(it.steps||[]).slice(0, firstRide<0?undefined:firstRide).find(s=>s.type==='walk' && !s.dest);
  if(wOut && pm.length) steps.push({type:'walk', to:pm[0].name, toLat:pm[0].lat, toLng:pm[0].lng, mins:wOut.mins});
  let i=0, a=null;   // a: the node the previous ride got off at
  while(i<pm.length){
    const ref=pm[i].ref, bus=pm[i].kind==='bus'; let j=i;
    while(j+1<pm.length && pm[j+1].ref===ref && (pm[j+1].kind==='bus')===bus) j++;
    /* V5.2 (final review): a ONE-node run between two other runs is a station the path only passes through between two change edges
       (D3's station-side links: bus 22 -> the T1 Kabataş stop -> the pier). The card (buildItinerary) drops it and shows one change;
       Go does the same, so it never says "take T1" for a ride from Kabataş to Kabataş. `a` stays the previous ride's last node, so
       the change below is measured and timed from there straight to the next boarding stop. */
    if(j===i && a && j+1<pm.length){ i=j+1; continue; }
    const ls=pm.slice(i,j+1);
    if(a){
      /* Task 3b (B4): two rides more than 150 m apart (a bus hop the short-bus rule walked, or a long hub change) are joined by
         the WALK, with its real metres and minutes: the card's own middle walk step when it has one, else the card timeline's
         change minutes (changeWalkMin: street walk x detour / pace with the hub floor, never under the interchange buffer).
         It carries the next line (ref, bus) so the prompt still says what to take. A same-platform change keeps its transfer. */
      const gap=metersBetween([a.lat,a.lng],[pm[i].lat,pm[i].lng]);
      if(gap>150){
        const cw=cardWalks.find(w=>w!==wOut && w!==wIn && w.to===pm[i].name);
        steps.push({type:'walk', to:pm[i].name, toLat:pm[i].lat, toLng:pm[i].lng, metres:(cw&&cw.metres!=null)?cw.metres:gap,
                    mins:(cw&&cw.mins!=null)?cw.mins:changeWalkMin(a.name,a.kind,a.ref,pm[i].name,pm[i].kind,pm[i].ref,gap), ref, bus});
      } else steps.push({type:'transfer', at:pm[i].name, toLat:pm[i].lat, toLng:pm[i].lng, ref, bus});
    }
    steps.push({type:'ride', ref, bus, from:ls[0].name, to:ls[ls.length-1].name, stops:ls.map(s=>({name:s.name,lat:s.lat,lng:s.lng}))});
    a=ls[ls.length-1]; i=j+1;
  }
  if(wIn) steps.push({type:'walk', dest:true, to:dName, toLat:res.dest.lat, toLng:res.dest.lng, mins:wIn.mins});   // the walk card's one walk too (no waiting)
  else if(!pm.length) steps.push({type:'walk', dest:true, to:dName, toLat:res.dest.lat, toLng:res.dest.lng, mins:it.total});
  return { steps, oName, dName, total:itDoor(it), startedAt:Date.now() };
}
function startGo(){
  if(!goCurrent) return;
  const plan=buildGoPlan(goCurrent.res, goCurrent.it); if(!plan.steps.length) return;
  /* Task 7f: starting Go is choosing this card, as a tap is (optTapGen, warmAllOptions). Otherwise the timetables arriving could
     open another card under the guidance: clear the Go route and its breadcrumb and replace goCurrent. */
  optTapGen = optsGen;   // Go guides this card
  goState={ plan, si:0, stopIdx:0, watchId:null, lastBuzz:-1,
            dest:{ name:plan.dName, lat:goCurrent.res.dest.lat, lng:goCurrent.res.dest.lng },
            off:0, reroutes:0, rerouting:false, follow:true };
  goTrail = L.polyline([], { color:'#7CF0BE', weight:5, opacity:.9, lineCap:'round',
            dashArray:'1,9', renderer:lineRenderer }).addTo(routeLayer);   // breadcrumb of where you have been
  document.getElementById('goPanel').classList.add('open');
  document.getElementById('goOverlay').classList.add('on');
  document.body.classList.add('go-active');
  if(geoSupported()){ try{ goState.watchId=navigator.geolocation.watchPosition(goTick, ()=>{}, {enableHighAccuracy:true,maximumAge:5000,timeout:15000}); }catch(e){} }
  renderGo();
}
function goRecentre(){
  if(!goState) return;
  goState.follow=true; goState.off=0;
  if(geoPos){ goFollowing=true; map.setView([geoPos.lat,geoPos.lng], Math.max(map.getZoom(),15), {animate:true}); goFollowing=false; }
  const b=document.getElementById('goFollowBtn'); if(b) b.classList.add('on');
}
function exitGo(){
  if(goState && goState.watchId!=null){ try{ navigator.geolocation.clearWatch(goState.watchId); }catch(e){} }
  if(goTrail){ try{ routeLayer.removeLayer(goTrail); }catch(e){} goTrail=null; }
  goState=null;
  document.getElementById('goPanel').classList.remove('open');
  document.getElementById('goOverlay').classList.remove('on');
  document.body.classList.remove('go-active');
}
function goStep(delta){ if(!goState) return; goState.si=Math.max(0,Math.min(goState.plan.steps.length-1, goState.si+delta)); goState.stopIdx=0;
  if(goState.si===goState.plan.steps.length-1 && !goState.recorded){ goState.recorded=true; recordJourney(goState.plan); }  // completed → passport
  renderGo(); }
function goTick(p){
  if(!goState || goState.rerouting) return;
  const here=[p.coords.latitude, p.coords.longitude];
  geoPos={lat:here[0], lng:here[1], acc:p.coords.accuracy}; renderGeo();
  // keep the map on the traveller (unless they panned away themselves)
  if(goState.follow){ goFollowing=true; map.panTo(here, { animate:true, duration:.7 }); goFollowing=false; }
  if(goTrail) goTrail.addLatLng(here);
  // OFF-ROUTE WATCH: if the fix is far from the planned corridor for several updates in a row
  // (missed the stop, took the wrong line, walked the wrong way) → replan from where you are.
  { const d=goDistToPlan(here);
    if(d!=null && d>ROUTE_OFF_M && (p.coords.accuracy||0)<120){
      if(++goState.off>=3){ goReroute(here); return; }
    } else if(d!=null && d<ROUTE_OFF_M*0.6) goState.off=0; }
  const st=goState.plan.steps[goState.si];
  if(st){
    if(st.type==='ride'){
      let bi=goState.stopIdx, bd=Infinity;
      st.stops.forEach((s,k)=>{ const d=metersBetween(here,[s.lat,s.lng]); if(d<bd){bd=d; bi=k;} });
      if(bd<700 && bi>=goState.stopIdx) goState.stopIdx=bi;                 // forward-only, trust GPS within 700 m
      const remaining=(st.stops.length-1)-goState.stopIdx;
      if(remaining===1 && goState.lastBuzz!==goState.si){ goState.lastBuzz=goState.si; if(navigator.vibrate) try{navigator.vibrate([120,60,120]);}catch(e){} }
      if(remaining<=0 && bd<250 && goState.si<goState.plan.steps.length-1){ goStep(1); return; }
    } else if(st.toLat!=null && metersBetween(here,[st.toLat,st.toLng])<45 && goState.si<goState.plan.steps.length-1){ goStep(1); return; }
  }
  renderGo();
}
const ROUTE_OFF_M = 450;      // metres off the planned corridor before we consider you off-route
let goTrail=null, goFollowing=false;
// shortest distance from a position to the REMAINING part of the plan (current step onward), so
// walking away from an already-completed leg never counts as off-route
function goDistToPlan(here){
  if(!goState) return null;
  let best=Infinity;
  for(let i=goState.si;i<goState.plan.steps.length;i++){
    const st=goState.plan.steps[i];
    if(st.type==='ride' && st.stops) st.stops.forEach(sp=>{ const d=metersBetween(here,[sp.lat,sp.lng]); if(d<best) best=d; });
    else if(st.toLat!=null){ const d=metersBetween(here,[st.toLat,st.toLng]); if(d<best) best=d; }
  }
  return best===Infinity ? null : best;
}
// replan from the traveller's real position to the same destination, then resume guidance
function goReroute(here){
  if(!goState || goState.rerouting) return;
  if(goState.reroutes>=6){ showToast(t('goOffRoute'),'err'); goState.off=0; return; }
  goState.rerouting=true; goState.reroutes++;
  showToast(t('goRerouting'));
  const from={ name:t('myLocation'), lat:here[0], lng:here[1] }, to=goState.dest;
  setTimeout(function(){
    /* V5.2 (final review): a reroute is a search from where the rider is NOW, so it runs on today's service (depDayType), never on
       the plan's day: with "Depart 08:30" still chosen, a reroute at 09:00 is not tomorrow's. The card keeps that day (dayType, and
       the choice it was made under, dayWhen) so its timeline agrees. */
    const day=depDayType();
    let res=null; try{ res=routeXY(from,to,null,undefined,undefined,day); }catch(e){}
    if(!res){ goState.rerouting=false; goState.off=0; showToast(t('goOffRoute'),'err'); return; }
    const it=buildItinerary(res);
    it.dayType=day; it.dayWhen={ mode:planWhen.mode, min:planWhen.min };
    goCurrent={res,it};
    routeLayer.clearLayers();
    const allPts=[], legs=[]; drawItin(res,it,allPts,legs);
    goTrail = L.polyline([here], { color:'#7CF0BE', weight:5, opacity:.9, lineCap:'round',
              dashArray:'1,9', renderer:lineRenderer }).addTo(routeLayer);
    const plan=buildGoPlan(res,it);
    goState.plan=plan; goState.si=0; goState.stopIdx=0; goState.lastBuzz=-1;
    goState.off=0; goState.rerouting=false;
    if(legs.length) upgradeRoute(legs, ++routeToken, 0);
    renderGo();
    showToast(t('goRerouted')+' · '+Math.round(itDoor(it))+' '+t('minUnit'));
  }, 30);
}
function renderGo(){
  if(!goState) return;
  const st=goState.plan.steps[goState.si];
  let icon='🚶', big='', sub='', col='var(--muted)', badge='';
  if(st.type==='ride'){
    col = st.bus?BUS_COLOR:colorForLine(st.ref);
    icon = st.bus?'🚌':mGlyph(lineByRef[st.ref]&&lineByRef[st.ref].kind, false);
    const remaining=Math.max(0,(st.stops.length-1)-goState.stopIdx);
    big = remaining>0 ? `${t('getOffIn')} ${fmtNum(remaining)} ${tn('stop', remaining)}` : `${t('getOffNow')} · ${st.to}`;
    sub = `→ ${st.to}`; badge=st.ref;
  } else if(st.type==='transfer'){ icon='⇄'; col='var(--gold)'; big=`${t('transferAt')} ${st.at}`; sub=`${t('take')} ${st.ref}`; badge=st.ref; }
  else {
    icon='🚶'; big = st.dest ? t('walkToDest') : `${t('walkToShort')} ${st.to}`; sub=`~${Math.max(1,Math.round(st.mins||1))} ${t('minUnit')}`;
    /* a walk that replaced a change (buildGoPlan, > 150 m apart) still says which line to take */
    if(!st.dest && st.ref){ col = st.bus?BUS_COLOR:colorForLine(st.ref); badge=st.ref; sub+=` · ${t('take')} ${st.ref}`; }
  }
  document.getElementById('goNow').innerHTML =
    `<div class="go-ic" style="background:${st.type==='ride'?col:'var(--surface-2)'};color:${st.type==='ride'?inkOn(col):'var(--text)'}">${icon}</div>`
    +`<div class="go-txt"><div class="go-big">${svgEsc(big)}</div><div class="go-sub">${badge?`<span class="badge" style="background:${col};color:${inkOn(col)}">${svgEsc(badge)}</span> `:''}${svgEsc(sub)}</div></div>`;
  document.getElementById('goProgress').innerHTML = goState.plan.steps.map((s,ix)=>{
    const cls=(ix<goState.si?'done ':'')+(ix===goState.si?'cur':'');
    let lb; if(s.type==='ride'){ const c=s.bus?BUS_COLOR:colorForLine(s.ref); lb=`<span class="gp-badge" style="background:${c};color:${inkOn(c)}">${svgEsc(s.ref)}</span> ${svgEsc(s.from)} → ${svgEsc(s.to)}`; }
    else if(s.type==='transfer') lb=`⇄ ${svgEsc(s.at)}`;
    else lb=`🚶 ${s.dest?t('toYourDest'):svgEsc(s.to)}`;
    return `<div class="gp-row ${cls}"><span class="gp-dot"></span><span class="gp-lb">${lb}</span></div>`;
  }).join('');
  const arr=new Date(goState.plan.startedAt + goState.plan.total*60000);
  document.getElementById('goArrive').textContent = t('arrive')+' '+new Intl.DateTimeFormat(LOCALE[lang]||'en-GB', timeOpts({hour:'2-digit',minute:'2-digit'})).format(arr);
}

/* ---- share a planned trip: deep link (#go=…) that re-opens the exact trip + Web Share ---- */
function tripDeepLink(){
  const base=location.origin+location.pathname;
  if(!originPt||!destPt) return base;
  const enc=p=>encodeURIComponent(p.name)+'@'+(+p.lat).toFixed(5)+','+(+p.lng).toFixed(5);
  return base+'#go='+enc(originPt)+'|'+enc(destPt);
}
async function shareTrip(){
  if(!originPt||!destPt){ showToast(t('pickOD'),'err'); return; }
  const it=(currentOpts[currentOptIdx]||{}).it;
  const text=`${originPt.name} → ${destPt.name}`+(it?` · ${Math.round(itDoor(it))} ${t('minUnit')} · ${optLines(it)}`:'');
  const url=tripDeepLink();
  try{ if(navigator.share){ await navigator.share({title:'İSTANBUL · TURKMAPS', text, url}); return; } }catch(e){ if(e && e.name==='AbortError') return; }
  try{ await navigator.clipboard.writeText(text+'\n'+url); showToast(t('linkCopied')); }catch(e){ showToast(url); }
}
function applyTripHash(){
  const m=(location.hash||'').match(/go=([^|]+)\|(.+)$/); if(!m) return false;
  const dec=s=>{ let at; try{ at=decodeURIComponent(s); }catch(e){ return null; } const i=at.lastIndexOf('@'); if(i<0) return null;
    const c=at.slice(i+1).split(','); const la=+c[0], ln=+c[1]; if(isNaN(la)||isNaN(ln)) return null; return {name:at.slice(0,i), lat:la, lng:ln}; };
  const o=dec(m[1]), d=dec(m[2]); if(!o||!d) return false;
  try{ setTab('active'); setPlannerTab('trip'); setPoint('O',o); setPoint('D',d); runRoute(); }catch(e){ return false; }
  return true;
}

/* ---- passport / light gamification: lines ridden, trips & km, saved on this device ---- */
let rideRidden = new Set((function(){ const a=lsJSON('irn_ridden'); return Array.isArray(a)?a:[]; })());
let rideTrips = +lsStr('irn_trips','0')||0;
let rideKm = +lsStr('irn_km','0')||0;
function recordJourney(plan){
  if(!plan) return; let km=0; const refs=new Set();
  for(const s of plan.steps){ if(s.type==='ride'){ if(!s.bus) refs.add(s.ref);
    for(let i=1;i<s.stops.length;i++) km+=metersBetween([s.stops[i-1].lat,s.stops[i-1].lng],[s.stops[i].lat,s.stops[i].lng])/1000; } }
  if(!refs.size && km<0.2) return;
  refs.forEach(r=>rideRidden.add(r)); rideTrips++; rideKm+=km;
  try{ localStorage.setItem('irn_ridden', JSON.stringify([...rideRidden])); localStorage.setItem('irn_trips', ''+rideTrips); localStorage.setItem('irn_km', rideKm.toFixed(1)); }catch(e){}
}
function openPassport(){ renderPassport(); document.getElementById('passPanel').classList.add('open'); document.getElementById('passOverlay').classList.add('on'); }
function closePassport(){ document.getElementById('passPanel').classList.remove('open'); document.getElementById('passOverlay').classList.remove('on'); }
function renderPassport(){
  const lines=liveLines.filter(l=>!l.partOf);
  const grid=lines.map(l=>{ const on=rideRidden.has(l.ref); return `<span class="pp-badge ${on?'on':''}" style="${on?`background:${l.color};color:${inkOn(l.color)}`:''}">${svgEsc(l.ref)}</span>`; }).join('');
  document.getElementById('passBody').innerHTML =
    `<div class="pp-stats"><div class="pp-stat"><b>${rideRidden.size}</b><span>/ ${lines.length} ${t('linesRidden')}</span></div>`
    +`<div class="pp-stat"><b>${fmtNum(rideTrips)}</b><span>${tn('trip', rideTrips)}</span></div>`
    +`<div class="pp-stat"><b>${Math.round(rideKm)}</b><span>km</span></div></div>`
    +`<div class="pp-grid">${grid}</div><div class="pp-note">${t('passportNote')}</div>`;
}
