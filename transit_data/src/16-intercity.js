/* ===========================================================================
   INTERCITY RAIL (TCDD) — national YHT + Ana Hat services on their own tab.
   Separate scope from the İstanbul network: own station layer, own list card,
   own map framing. Fares/times are curated published figures (see the card
   footer for the tariff date) and every row links out to TCDD for live booking.
   =========================================================================== */
let icReturn = null, icListBuilt = false, icMode = 'all', icSelected = null;
const intercityStationGroup = L.layerGroup();
const intercityHi = L.layerGroup();                          // bold overlay for the selected route
intercityLines.forEach(line => line.stations.forEach(st => {
  const m = L.circleMarker([st.lat, st.lng], stationDot({ renderer:lineRenderer, radius:3.0 }))
    .bindTooltip(`${svgEsc(st.name)} · ${svgEsc(line.ref)}`, { className:'lt', direction:'top' })
    .on('click', ()=> openLine(line))
    .addTo(intercityStationGroup);
  m._icRef = line.ref;                                     // V6.0.1: which line the dot belongs to (icFocusProvince)
}));
/* V6.0.1: the national lines that pass through the open province (a station inside its own border) come first, bright; the rest
   are listed after a divider and drawn faint, so a province screen is not buried under the whole TCDD network.
   IC_PROV: province → refs of those lines, worked out by build.cjs from the picker's polygons (a box caught lines of neighbours). */
const IC_PROV = __IC_PROV_JSON__;
function icThrough(l, refs){
  return !!refs && refs.includes(l.ref);
}
function intercityOrder(lines, refs){
  const here = [], other = [];
  for(const l of lines) (icThrough(l, refs) ? here : other).push(l);
  return { here, other };
}
function icFocusProvince(on){
  const here = new Set(intercityOrder(intercityLines, IC_PROV[CITY.id]).here.map(l => l.ref));
  const faint = ref => on && here.size > 0 && !here.has(ref);
  intercityLines.forEach(l => {
    const g = lineLayers[l.ref] && lineLayers[l.ref].group; if(!g) return;
    g.eachLayer(pl => { if(!pl.setStyle) return;
      if(pl._icFull == null) pl._icFull = pl._baseOp != null ? pl._baseOp : pl.options.opacity;
      pl._baseOp = faint(l.ref) ? pl._icFull * 0.25 : pl._icFull;
      pl.setStyle({ opacity: pl._baseOp }); });
  });
  intercityStationGroup.eachLayer(m => { if(!m.setStyle) return; m._baseOp = faint(m._icRef) ? 0.25 : 1; m.setStyle({ opacity: m._baseOp, fillOpacity: m._baseOp }); });
  /* the province's station and terminal markers step aside while the national view is open, and come back after (24e) */
  if(typeof provPoiLayer !== 'undefined' && provPoiLayer){
    if(on){ if(map.hasLayer(provPoiLayer)){ map.removeLayer(provPoiLayer); provPoiLayer._icHid = true; } }
    else if(provPoiLayer._icHid){ provPoiLayer.addTo(map); provPoiLayer._icHid = false; }
  }
}
function fitIntercity(lines){
  const mine = intercityOrder(intercityLines, IC_PROV[CITY.id]).here;
  const src = (lines && lines.length) ? lines : (mine.length ? mine : intercityLines);
  const pts = [];
  src.forEach(l => l.paths.forEach(p => { for(let i=0;i<p.length;i+=Math.max(1,(p.length/12|0))) pts.push(p[i]); pts.push(p[p.length-1]); }));
  if(pts.length) map.fitBounds(L.latLngBounds(pts).pad(src===intercityLines?0.05:0.14), { animate:false });
}
function icDur(m){
  if(m==null) return '—';
  const h=Math.floor(m/60), mm=m%60;
  return h ? (h+'h'+(mm?' '+mm+'m':'')) : mm+'m';
}
// dim (or restore) all base intercity lines + station dots so the selected route stands out —
// the same clarity the metro tab gets. Opacity only (weight stays owned by applyZoomStyling).
function dimIntercityBase(dim){
  intercityLines.forEach(l => {
    const g = lineLayers[l.ref] && lineLayers[l.ref].group; if(!g) return;
    g.eachLayer(pl => { if(!pl.setStyle) return;
      if(pl._baseOp==null) pl._baseOp = pl.options.opacity;
      pl.setStyle({ opacity: dim ? Math.min(pl._baseOp, 0.1) : pl._baseOp }); });
  });
  intercityStationGroup.eachLayer(m => { if(m.setStyle){ const b = m._baseOp != null ? m._baseOp : 1; m.setStyle({ opacity: dim?0.1:b, fillOpacity: dim?0.1:b }); } });
}
// the two termini = farthest-apart station pair (member order can start mid-route on sleepers)
function routeTermini(l){
  const s = l.stations; if(s.length < 2) return s.slice();
  let a=0, b=1, best=-1;
  for(let i=0;i<s.length;i++) for(let j=i+1;j<s.length;j++){
    const d=(s[i].lat-s[j].lat)**2+(s[i].lng-s[j].lng)**2; if(d>best){ best=d; a=i; b=j; } }
  return [s[a], s[b]];
}
// terminus CITY names come from the route's official title ("… · İstanbul – Bükreş"), positioned
// at the geographic extremes — so labels read the advertised termini, not an intermediate stop
function routeEndpoints(l){
  const parts = (l.official.split('·').pop()||'').split(/[–—-]/).map(s=>s.trim()).filter(Boolean);
  const term = routeTermini(l);
  const cityA = parts[0] || (term[0]&&term[0].name) || '';
  const cityB = parts[1] || (term[1]&&term[1].name) || '';
  const hit = (city,st) => { const f=fold(city), n=st?fold(st.name):''; return f&&n&&(n.includes(f)||f.includes(n)); };
  let pA = term.find(s=>hit(cityA,s)), pB = term.find(s=>hit(cityB,s));
  const H=[41.0184,28.7663], dist=s=>metersBetween([s.lat,s.lng],H);
  if(!pA && !pB){ const near = dist(term[0])<=dist(term[1])?term[0]:term[1];   // cityA is usually the origin
    pA = near; pB = near===term[0]?term[1]:term[0]; }
  else { if(!pA) pA = term.find(s=>s!==pB)||term[0]; if(!pB) pB = term.find(s=>s!==pA)||term[1]; }
  return [{city:cityA, st:pA}, {city:cityB, st:pB}];
}
// select a route → highlight it boldly on the map (glow+core), label its two termini,
// dim the rest, frame it, and open its detail panel. Passing null shows all routes again.
function selectIntercity(l, openPanel){
  intercityHi.clearLayers();
  if(!l){ icSelected=null; dimIntercityBase(false); if(map.hasLayer(intercityHi)) map.removeLayer(intercityHi);
    renderIntercityList(); fitIntercity(); return; }
  icSelected = l.ref;
  dimIntercityBase(true);
  l.paths.forEach(p => {
    L.polyline(p, { renderer:lineRenderer, color:l.color, weight:11, opacity:0.22, lineCap:'round', lineJoin:'round', interactive:false }).addTo(intercityHi);
    L.polyline(p, { renderer:lineRenderer, color:l.color, weight:4.5, opacity:1, lineCap:'round', lineJoin:'round' })
      .bindTooltip(l.official, { sticky:true, className:'lt' }).on('click', ()=> openLine(l)).addTo(intercityHi);
  });
  l.stations.forEach(st => L.circleMarker([st.lat, st.lng], stationDot({ renderer:lineRenderer, radius:3.4 }))
      .bindTooltip(svgEsc(st.name), { direction:'top', className:'lt' }).addTo(intercityHi));
  // labelled terminus markers: the route's advertised city names at the two geographic extremes.
  // Label pushed outward (west→left, east→right); flag on the end farther from İstanbul (the
  // foreign destination on int'l routes) so it never sits over the line.
  const ends = routeEndpoints(l), HALK = [41.0184, 28.7663];
  ends.forEach((e, idx) => { const st = e.st, other = (ends[1-idx]||e).st; if(!st||!other) return;
    const dir = st.lng <= other.lng ? 'left' : 'right';
    const foreign = l.intl && metersBetween([st.lat,st.lng],HALK) > metersBetween([other.lat,other.lng],HALK);
    const flag = (foreign && l.flag) ? l.flag+' ' : '';
    L.circleMarker([st.lat, st.lng], stationDot({ renderer:lineRenderer, radius:4.4 }))
      .bindTooltip(`${flag}${svgEsc(e.city)}`, { permanent:true, direction:dir, className:'ic-lbl' }).addTo(intercityHi); });
  intercityHi.addTo(map);
  fitIntercity([l]);
  renderIntercityList();
  if(openPanel!==false) openLine(l);
}
function icRows(){
  return intercityLines.filter(l => icMode==='all' ? true
        : icMode==='yht'  ? l.mode==='yht'
        : icMode==='intl' ? l.mode==='intl'
        : (l.mode==='mainline' || l.mode==='regional'));   // 'anahat' = domestic long-distance + regional
}
function modeBadge(l){
  if(l.mode==='yht') return `<span class="ic-mode yht">YHT</span>`;
  if(l.mode==='intl') return `<span class="ic-mode intl">${t('icIntl')}</span>`;
  if(l.mode==='regional') return `<span class="ic-mode">${t('icRegional')}</span>`;
  return `<span class="ic-mode">Ana Hat</span>`;
}
function renderIntercityList(){
  const el = document.getElementById('icList'); if(!el) return;
  const ord = intercityOrder(icRows(), IC_PROV[CITY.id]), rows = ord.here.concat(ord.other);
  const showAll = icSelected
    ? `<button class="ic-all" id="icShowAll">↺ ${t('icShowAll')}</button>` : '';
  const sep = i => (ord.here.length && i === 0) ? `<div class="ic-sep">${svgEsc(t('icHere').replace('{p}', CITY.label))}</div>`
              : (ord.here.length && i === ord.here.length) ? `<div class="ic-sep">${svgEsc(t('icOtherLines'))}</div>` : '';
  el.innerHTML = showAll + (rows.map((l,i)=>{
    const ends = l.official.split('·').pop().trim();
    const bits = [];
    if(l.mins)  bits.push(`<span class="ic-b">⏱ ${icDur(l.mins)}</span>`);
    if(l.fare)  bits.push(`<span class="ic-b ic-fare">🎫 ${l.fare} ₺</span>`);
    if(l.daily) bits.push(`<span class="ic-b">${l.daily}×/${t('icPerDay')}</span>`);
    if(l.km)    bits.push(`<span class="ic-b">${distNum(l.km).toFixed(0)} ${distUnit()}</span>`);
    if(l.sleeper) bits.push(`<span class="ic-b">🌙 ${t('icSleeper')}</span>`);
    if(l.border) bits.push(`<span class="ic-b ic-border">🛂 ${svgEsc(l.border)}</span>`);
    const when = (l.first) ? `<div class="ic-when">🕑 ${l.first}${l.last?' – '+l.last:' '+t('icDep')}</div>` : '';
    const appx = l.approx ? `<div class="ic-appx">⚠ ${t('icApprox')}</div>` : '';
    return sep(i) + `<div class="ic-row${icSelected===l.ref?' sel':''}" data-i="${i}">
      <div class="ic-head"><span class="ic-dot" style="background:${l.color}"></span>
        <span class="ic-nm">${l.flag?l.flag+' ':''}${svgEsc(ends)}</span>${modeBadge(l)}</div>
      <div class="ic-bits">${bits.join('')}</div>${when}${appx}
      <div class="ic-stops">${l.stations.length} ${t('stationsLower')} · ${svgEsc(l.operator)}</div></div>`;
  }).join('') || `<div class="none">${t('noLines')}</div>`);
  const sa = document.getElementById('icShowAll'); if(sa) sa.addEventListener('click', ()=> selectIntercity(null));
  el.querySelectorAll('.ic-row').forEach(r => r.addEventListener('click', ()=>{
    const l = rows[+r.dataset.i]; if(l) selectIntercity(l);
  }));
}
document.getElementById('icModeSeg').addEventListener('click', e=>{
  const b = e.target.closest('button[data-icm]'); if(!b) return;
  icMode = b.dataset.icm;
  document.querySelectorAll('#icModeSeg button').forEach(x=>x.classList.toggle('active', x===b));
  renderIntercityList();
});

/* The Weather tab lives in 16a-weather.js. */

/* ---- Bus directory (855 İETT lines; geometry fetched from OSM on click) ---- */
/* what the bus list says about where its lines come from: OpenStreetMap's community note while the city still has OSM lines,
   and (V6.0.2b) a note for lines from the province's own open data, with its source, date and how the stops were placed */
function busSourceNotes(city, t, lang) {
  const out = [];
  if (city.busSource === 'osm') out.push(t(city.osm ? 'busOsmNoteProv' : 'busOsmNote'));
  const od = city.openData;
  if (od) out.push(t('busOdNote').replace('{n}', od.lines).replace('{src}', od.label).replace('{d}', provFmtDate(od.asOf, lang)) + ' ' +
    t(od.how === 'position' ? 'busOdPosition' : 'busOdNamed'));
  return out;
}
function renderBusList(q){
  q = fold(q||'');
  let res = BUS_DIR;
  if(q){
    // build the searchable text once per route, not once per route per keystroke
    if(!BUS_DIR._indexed){
      BUS_DIR.forEach(d => { d._s = fold((d.ref||'')+' '+(d.from||'')+' '+(d.to||'')); });
      Object.defineProperty(BUS_DIR, "_indexed", { value:true });
    }
    res = BUS_DIR.filter(d => d._s.includes(q));
  }
  const shown = res.slice(0, 150);
  document.getElementById('busCount').innerHTML =
    svgEsc(res.length + ' ' + (res.length!==1?t('busLinesMany'):t('busLines')) +
           (res.length>shown.length ? ' · '+t('showingFirst')+' '+shown.length : '')) +
    /* Ankara and İzmir routes are community-mapped in OpenStreetMap, not an operator feed.
       Say so, rather than let a partial directory read as the whole network. */
    busSourceNotes(CITY, t, lang).map(s => '<div class="sp-note" style="margin-top:5px">' + svgEsc(s) + '</div>').join('');
  // each line's notices, for the coloured pill on its row (12b-line-notices.js)
  const noticesBy = {};
  activeDisruptions().forEach(x => { if(x.mode === 'bus') (noticesBy[x.ref] = noticesBy[x.ref] || []).push(x); });
  document.getElementById('busList').innerHTML = shown.length
    ? shown.map(d => `<div class="bus-row" data-id="${d.id}" data-ref="${(d.ref||'').replace(/"/g,'&quot;')}">
        <span class="bn">${d.ref}</span><span class="br">${d.from} <small>↔</small> ${d.to}${d.op?` <small>· ${d.op}</small>`:''}</span>${noticePillHTML(noticesBy[d.ref], 'bn-warn')}</div>`).join('')
    : `<div class="none">${t('noLines')}</div>`;
  document.querySelectorAll('#busList .bus-row').forEach(row =>
    row.addEventListener('click', () => selectBus(row.dataset.id, row)));
}
// real OSM route geometry (per direction, road-following) for a line ref — cached; null if Overpass can't answer
let busSelToken = 0;
const busShapeCache = {};
async function busOsmShapes(ref){
  if(ref in busShapeCache) return busShapeCache[ref];
  await ensureBusGeom();
  if(BUS_GEOM && BUS_GEOM[ref]) return busShapeCache[ref]=[BUS_GEOM[ref]];   // baked road shape
  try{
    const q = `[out:json][timeout:60];relation[route="bus"]["ref"="${(ref||'').replace(/["\\]/g,'')}"];out geom;`;
    const resp = await fetch('https://overpass-api.de/api/interpreter', { method:'POST', body:q });
    if(!resp.ok) throw 0;
    const data = await resp.json();
    const shapes = (data.elements||[]).filter(e=>e.type==='relation')
      .map(rel => (rel.members||[]).filter(m=>m.type==='way'&&m.geometry).map(m=>m.geometry.map(g=>[g.lat,g.lon])))
      .filter(ways => ways.length);
    return busShapeCache[ref] = shapes.length ? shapes : null;
  }catch(e){ return busShapeCache[ref] = null; }
}
// draw a bus line: real OSM road geometry when available, else straight GTFS stop-lines; always the GTFS stop dots
const BUS_DIR_COLOR = ['#E8A33D', '#5BA8E8'];      // outbound amber, return blue — so the two are told apart
// Build ONE direction's road-following path: walk its GTFS stop list and, for each consecutive
// pair, slice the matching baked road chain. A pair with no covering chain falls back to a short
// straight hop between just those two stops — never a city-crossing chord, and never a gap.
// nearest point on a polyline → {i:segment, t:0..1 along it, d:metres away}
function _snapToPath(poly, pt){
  let best={i:0,t:0,d:Infinity};
  for(let i=0;i<poly.length-1;i++){
    const a=poly[i], b=poly[i+1];
    const dy=b[0]-a[0], dx=b[1]-a[1], L2=dy*dy+dx*dx;
    let t = L2 ? ((pt[0]-a[0])*dy + (pt[1]-a[1])*dx)/L2 : 0;
    t = t<0?0:(t>1?1:t);
    const d = metersBetween(pt, [a[0]+dy*t, a[1]+dx*t]);
    if(d<best.d) best={i,t,d};
  }
  return best;
}
const _posOf = sn => sn.i + sn.t;                 // monotone position along the polyline
function _sliceBetween(poly, p0, p1){             // fractional positions, p0 < p1
  const i0=Math.floor(p0), i1=Math.floor(p1);
  const at=(i,t)=>{ const a=poly[i], b=poly[Math.min(i+1,poly.length-1)];
                    return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t]; };
  const out=[at(i0,p0-i0)];
  for(let i=i0+1;i<=i1 && i<poly.length;i++) out.push(poly[i]);
  out.push(at(i1,p1-i1));
  return out;
}
const _pathLen = p => { let L=0; for(let i=1;i<p.length;i++) L+=metersBetween(p[i-1],p[i]); return L; };
const SNAP_MAX_M = 260;     // a stop further than this from a shape is not on it
const DETOUR_MAX = 3.0;     // a hop drawn >3x its straight distance went the wrong way round
/* Build one direction along the road.

   Chains stay per-hop: a route's baked geometry is legitimately split into disconnected
   pieces, and forcing the whole direction onto a single chain just pushes the uncovered
   hops into straight links, which makes MORE visual noise, not less. What the old builder
   actually lacked were two guards, and those are what is added here:
     • forward-only progress within a chain, so a route that doubles back can no longer snap
       the next stop BEHIND the current one and draw the slice as a backwards spike;
     • a detour ceiling, so a hop that snapped to the wrong side of a loop is dropped instead
       of being drawn as a kilometre-long excursion.
   Endpoints are also projected onto the nearest point of a SEGMENT rather than snapped to the
   nearest vertex, which removes the small hooks where stops sit between two shape points. */
function busDirPath(d, chains){
  const stops=d.stops.map(s=>[s[0],s[1]]);
  if(!chains || !chains.length || stops.length<2) return stops;
  const paths = (Array.isArray(chains[0]) && Array.isArray(chains[0][0])) ? chains : [chains];
  const usable = paths.filter(p=>p && p.length>1);
  if(!usable.length) return stops;
  const out=[]; let lastPoly=-1, cursor=-1;
  const pushPt=p=>{ if(!out.length || metersBetween(out[out.length-1],p)>1) out.push(p); };
  for(let i=0;i<stops.length-1;i++){
    const A=stops[i], B=stops[i+1];
    const straight=metersBetween(A,B);
    // the chain that covers THIS hop most tightly
    let pi=-1, sa=null, sb=null, best=Infinity;
    for(let k=0;k<usable.length;k++){
      const ka=_snapToPath(usable[k],A), kb=_snapToPath(usable[k],B);
      const sc=ka.d+kb.d;
      if(sc<best){ best=sc; pi=k; sa=ka; sb=kb; }
    }
    let seg=null;
    if(pi>=0 && sa.d<=SNAP_MAX_M && sb.d<=SNAP_MAX_M){
      const poly=usable[pi];
      let pa=_posOf(sa), pb=_posOf(sb);
      let rev=false;
      if(pb<pa){ rev=true; const t=pa; pa=pb; pb=t; }        // shape stored the other way round
      if(pi===lastPoly && !rev && cursor>=0 && pa<cursor) pa=cursor;   // no backwards travel
      if(pb>pa){
        seg=_sliceBetween(poly, pa, pb);
        if(rev) seg=seg.reverse();
        if(_pathLen(seg) > Math.max(straight*DETOUR_MAX, straight+400)) seg=null;
      }
      if(seg){ lastPoly=pi; cursor=rev?-1:pb; }              // a reversed hop cannot seed a cursor
    }
    // the slice already begins and ends at the projections of A and B, so pushing the raw
    // stops around it just adds a small out-and-back at every single stop
    if(seg && seg.length>1){ for(const p of seg) pushPt(p); }
    else { pushPt(A); pushPt(B); lastPoly=-1; cursor=-1; }   // honest short link
  }
  pushPt(stops[stops.length-1]);
  return out.length>1 ? out : stops;
}
// drawBusDirs(), the drawing of a route's two directions, is in 16b-bus-routes.js
/* The detours that were VERIFIED against this route's stop list (see 14a-surface-notices.js), drawn on the road
   between the stop buses leave it at and the stop they rejoin it at. Dashed amber over the route: dashed is this
   map's word for "not in normal service". Only a verified detour has a `detour` to draw; the rest are text. */
function drawBusNotices(ref, dirs, chains){
  activeDisruptions().filter(d => d.mode === 'bus' && d.ref === ref && d.detour).forEach(d => {
    const dir = dirs.find(x => x.dir === d.detour.dir); if(!dir) return;
    const stops = dir.stops.slice(d.detour.ia, d.detour.ib + 1);
    const pts = busDirPath({ stops }, chains); if(pts.length < 2) return;
    const col = SEV_COLOR.partial;
    L.polyline(pts, { color:col, weight:9, opacity:.22, lineCap:'round', lineJoin:'round', interactive:false }).addTo(busLayer);
    const det = L.polyline(pts, { color:col, weight:3.4, opacity:1, dashArray:'2,7', lineCap:'round', lineJoin:'round' });
    if(CAN_HOVER) det.bindTooltip(disrTip(d), { sticky:true, className:'lt' });
    det.on('click', e => { det.closeTooltip(); pinDisr(d, e.latlng, 8); });      // the bubble stays until the next press (17-boot.js)
    det.addTo(busLayer);
    [stops[0], stops[stops.length - 1]].forEach(s => L.circleMarker([s[0], s[1]], { radius:4.6, color:col, weight:2, fillColor:'#12161f', fillOpacity:1 })
      .bindTooltip(svgEsc(s[2] || ''), { className:'lt', direction:'top' }).addTo(busLayer));
  });
}
/* ===========================================================================
   A BUS LINE'S PANEL, IN TWO VIEWS (V4.6)
   Asked for as: the panel shows too much at once. So the first view is what a person checks before getting on: the live buses,
   the line's notices, the fare, and its stops as one compact list (a direction at a time). Everything else (which direction the
   map shows, the departures by day, every stop of both directions as a numbered list, who runs it) is one press away, behind
   Info, laid out as sections; Back returns. Choosing another line starts on the first view again.
   ========================================================================== */
/* a direction's stops as names, one per stop: a stop served from both sides of the road is listed twice in a row in the feed */
function busStopNames(d){
  const out = [];
  (d.stops || []).forEach(s => { const n = s[2] || ''; if(n && n !== out[out.length - 1]) out.push(n); });
  return out;
}
function busCompactStopsHTML(dirs){
  if(!dirs || !dirs.length) return '';
  const sw = dirs.length > 1
    ? '<div class="bd-cs-sw" role="group" aria-label="' + attrEsc(t('busDirections')) + '">' + dirs.map((d, i) =>
        '<button type="button" data-csdir="' + i + '"' + (i ? '' : ' class="active"') + ' aria-pressed="' + (i ? 'false' : 'true') + '">'
        + '<span class="bd-sw" style="background:' + BUS_DIR_COLOR[i % BUS_DIR_COLOR.length] + '"></span>→ ' + svgEsc(d.head || (i ? t('busReturn') : t('busOutbound'))) + '</button>').join('') + '</div>'
    : '';
  const one = (d, i) => {
    const ns = busStopNames(d);
    return '<div class="bd-cs" data-dir="' + i + '"' + (i ? ' hidden' : '') + '>'
      + '<div class="bd-cs-n">' + ns.length + ' ' + svgEsc(t('stopsWord')) + '</div>'
      + '<ol class="bd-cs-l">' + ns.map((n, k) => '<li' + (k === 0 || k === ns.length - 1 ? ' class="end"' : '') + '>' + svgEsc(n) + '</li>').join('') + '</ol></div>';
  };
  return '<div class="bd-h">' + svgEsc(t('busStopsTitle')) + '</div>' + sw + dirs.map(one).join('');
}
function busMainHTML(ref, dirs){
  return '<div class="bd-main">' + liveBusHTML(ref) + lineNoticesHTML(lineNotices(ref, 'bus')) + busFareHTML(ref) + busCompactStopsHTML(dirs)
    + '<button type="button" class="bd-remind" data-remind="' + attrEsc(ref) + '"><span aria-hidden="true">⏰</span> ' + svgEsc(t('remBtn')) + '</button>'
    + '<button type="button" class="bd-info-btn" data-bd="info"><span aria-hidden="true">ⓘ</span> ' + svgEsc(t('busInfo')) + '</button></div>';
}
function busInfoHTML(ref, dirs){
  const sec = html => html ? '<div class="bd-sec">' + html + '</div>' : '';
  const toggle = busDirToggleHTML(dirs);
  return '<div class="bd-info" hidden>'
    + '<div class="bd-info-head"><button type="button" class="bd-back" data-bd="back"><span aria-hidden="true">‹</span> ' + svgEsc(t('busBack')) + '</button>'
    + '<b>' + svgEsc(ref) + ' · ' + svgEsc(t('busInfo')) + '</b></div>'
    + sec(toggle ? '<div class="bd-h">' + svgEsc(t('busDirections')) + '</div>' + toggle : '')
    + lineNoticesHTML(lineNotices(ref, 'bus'))
    + sec(busScheduleHTML(ref))
    + sec('<div class="bd-h">' + svgEsc(t('busStopsTitle')) + '</div>' + busStopsHTML(dirs))
    + '</div>';
}
function busShowInfo(box, on){
  const main = box.querySelector('.bd-main'), info = box.querySelector('.bd-info'); if(!main || !info) return;
  main.hidden = on; info.hidden = !on;
  const f = on ? info.querySelector('.bd-back') : main.querySelector('.bd-info-btn');
  try{ (box.closest('.msheet') || box.closest('.card') || box).scrollTop = 0; box.scrollIntoView({ block:'nearest' }); if(f) f.focus({ preventScroll:true }); }catch(e){}
}
(function(){
  const box = document.getElementById('busDetail'); if(!box) return;
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-bd]'), cs = e.target.closest('[data-csdir]'), rm = e.target.closest('[data-remind]');
    if(b){ busShowInfo(box, b.dataset.bd === 'info'); return; }
    if(rm){ if(typeof openReminder === 'function') openReminder('bus', rm.dataset.remind); return; }   // V4.6.2 (22b-reminders.js)
    if(cs){
      const i = cs.dataset.csdir;
      box.querySelectorAll('[data-csdir]').forEach(x => { const on = x.dataset.csdir === i; x.classList.toggle('active', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      box.querySelectorAll('.bd-cs').forEach(x => { x.hidden = x.dataset.dir !== i; });
    }
  });
})();
/* Open one bus line on the Bus tab, the way picking it from the list does, so the route and its notices draw. */
function openBusRoute(ref){
  setTab('bus');
  const box = document.getElementById('busSearch'); if(box) box.value = ref;
  renderBusList(ref);
  const row = [...document.querySelectorAll('#busList .bus-row')].find(r => r.dataset.ref === ref);
  if(row) selectBus(row.dataset.id, row);
}
// the stop list for each direction, so a route's own stations are readable in the catalogue
function busStopsHTML(dirs){
  if(!dirs || !dirs.length) return '';
  return dirs.map((d,di)=>{
    const col=BUS_DIR_COLOR[di % BUS_DIR_COLOR.length];
    return '<details class="bd-stops"'+(di===0?' open':'')+'>'+
      '<summary><span class="bd-sw" style="background:'+col+'"></span>'+
        (di===0?t('busOutbound'):t('busReturn'))+' → '+svgEsc(d.head||'')+
        '<b>'+d.stops.length+' '+t('stopsWord')+'</b></summary>'+
      '<ol class="bd-ol">'+d.stops.map(function(s){
        return '<li>'+svgEsc(s[2]||'')+'</li>'; }).join('')+'</ol></details>';
  }).join('');
}
const fmtSchedBucket = b => (!b||!b.first) ? '—' : (b.first+'–'+b.last + (b.hw?` · ~${b.hw} ${t('minUnit')}`:'') + (b.n?` · ${b.n}/${t('perDay')}`:''));
// One boarding on this line, priced on the card you hold. Routed through the same fare engine
// as a trip, so a city with its own bus tariff or no transfer right stays correct, and the
// card comparison behaves here exactly as it does in the trip results.
function busFareHTML(ref){
  if(!FARE || !FARE.cards) return '';
  const one = { steps:[{ type:'ride', ref, bus:true, stops:[{},{}] }] };
  let fe; try{ fe=estimateFare(one); }catch(e){ return ''; }
  if(!fe || !fe.taps) return '';
  return `<div class="bd-h">${t('fareApprox')}</div>` + fareRowHTML(fe, compareCards(()=>estimateFare(one)));
}
function busScheduleHTML(ref){
  const s = BUS_SCHED[ref]; if(!s || !s.length) return '';
  // credit whoever actually runs THIS route: Kocaeli mixes UlaşımPark, ÖHO and KBB on one
  // network, and İstanbul's directory carries no per-route operator, so fall back to the city's
  const op = (BUS_DIR.find(x => x.ref === ref) || {}).op || BUS_OPERATOR;
  let h = `<div class="bd-h">${t('departures')}${op ? ' · ' + svgEsc(op) : ''}</div>`;
  for(const d of s){
    h += `<div class="bd-dir"><span class="bd-arr">→</span>${svgEsc(d.head||'')}</div><div class="bd-rows">`
       + `<div class="bd-r"><span>${t('dayWd')}</span><b>${fmtSchedBucket(d.wd)}</b></div>`
       + `<div class="bd-r"><span>${t('daySat')}</span><b>${fmtSchedBucket(d.sat)}</b></div>`
       + `<div class="bd-r"><span>${t('daySun')}</span><b>${fmtSchedBucket(d.sun)}</b></div></div>`;
  }
  return h + `<div class="bd-src">${t('accSource')} İETT GTFS · ${t('schedNote')}</div>`;
}
async function selectBus(id, row){
  document.querySelectorAll('#busList .bus-row').forEach(r=>r.classList.remove('sel'));
  if(row) row.classList.add('sel');
  busLayer.clearLayers(); BUS_VIEW.v = 'both';
  if(typeof liveBusStop === 'function') liveBusStop();             // the buses of the line that was open (16c-live-buses.js)
  const countEl=document.getElementById('busCount'), detail=document.getElementById('busDetail');
  const ref = row ? row.dataset.ref : null;
  const tok = ++busSelToken;
  if(ref && !busReady){                         // clicked before the lazy GTFS data landed:
    countEl.textContent = t('loadingGeom');     // wait briefly for it (usually <2s on first load)
    await Promise.race([busDataPromise, new Promise(res=>setTimeout(res, 5000))]);
    if(tok!==busSelToken) return;               // another line selected while waiting
  }
  const dirs = ref ? busDirs(ref) : [];
  if(dirs.length){
    const dl = dirs.length+' '+(dirs.length===1?t('direction1'):t('directionN'));
    // baked road chains are already in memory → draw the real shape immediately, no "loading"
    await ensureBusGeom();
    const chains = (BUS_GEOM && BUS_GEOM[ref]) ? BUS_GEOM[ref] : null;
    let all = drawBusDirs(dirs, chains);
    drawBusNotices(ref, dirs, chains);
    detail.innerHTML = busMainHTML(ref, dirs) + busInfoHTML(ref, dirs);   // the first view, and Info behind it (V4.6)
    wireBusDirToggle(detail);
    liveBusStart(ref);                           // where this line's buses really are, in the cities that publish it (V4.5)
    countEl.textContent = ref+' · '+dl;
    if(all.length) map.fitBounds(L.latLngBounds(all).pad(0.2));
    if(!chains){                                 // no baked shape (2 of 855) → try Overpass once
      countEl.textContent = ref+' · '+dl+' · '+t('loadingGeom');
      const shapes = await busOsmShapes(ref);
      if(tok!==busSelToken) return;
      if(shapes && shapes[0]){ all = drawBusDirs(dirs, shapes[0]); drawBusNotices(ref, dirs, shapes[0]);
        if(all.length) map.fitBounds(L.latLngBounds(all).pad(0.2)); }
      countEl.textContent = ref+' · '+dl;
    }
    // bring the selection and its details into view inside the catalogue
    try{ if(row) row.scrollIntoView({block:'nearest', behavior:'smooth'});
         detail.scrollIntoView({block:'nearest', behavior:'smooth'}); }catch(e){}
    return;
  }
  /* V6.0 Wave 2: a route OpenStreetMap maps with no stops (its directory row says lineOnly): its saved road shape, said plainly */
  await ensureBusGeom();
  const baked = ref && BUS_DIR.some(d => d.ref === ref && d.lineOnly) && BUS_GEOM && BUS_GEOM[ref];
  if(baked && baked.length){
    let pts = [];
    for(const seg of baked){
      L.polyline(seg, { color:'#E8A33D', weight:9, opacity:0.18, lineCap:'round' }).addTo(busLayer);
      L.polyline(seg, { color:'#E8A33D', weight:3.5, opacity:0.95, lineCap:'round', dashArray:'6 6' }).addTo(busLayer);
      pts = pts.concat(seg);
    }
    if(pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.2));
    countEl.textContent = ref+' · '+t('routeLineOnly');
    detail.innerHTML = '<div class="sp-note">'+svgEsc(t('routeLineOnly'))+'</div>';
    return;
  }
  detail.innerHTML='';                          // fallback: OSM road geometry for lines not in the GTFS feed
  countEl.textContent = t('loadingGeom');
  try{
    const q = `[out:json][timeout:60];relation(${id});out geom;`;
    const resp = await fetch('https://overpass-api.de/api/interpreter', { method:'POST', body:q });
    const data = await resp.json();
    const rel = (data.elements||[]).find(e=>e.type==='relation');
    let pts = [];
    (rel ? rel.members : []).filter(m=>m.type==='way'&&m.geometry).forEach(m=>{
      const seg = m.geometry.map(g=>[g.lat,g.lon]);
      L.polyline(seg, { color:'#E8A33D', weight:9, opacity:0.18, lineCap:'round' }).addTo(busLayer);
      L.polyline(seg, { color:'#E8A33D', weight:3.5, opacity:0.95, lineCap:'round' }).addTo(busLayer);
      pts = pts.concat(seg);
    });
    if(pts.length){ map.fitBounds(L.latLngBounds(pts).pad(0.2)); countEl.textContent = (row?row.dataset.ref:'')+' · '+t('routeDrawn')+' ('+pts.length+' pts)'; }
    else countEl.textContent = t('noGeom');
  }catch(e){ countEl.textContent = t('needNet'); }
}

// legend grouped by kind, scoped to the active tab
function buildLegend(){
  const el = document.getElementById('legend');
  const set = tabLines();
  el.classList.toggle('vision', currentTab==='vision');
  let html="";
  /* Vision groups by STAGE, not by mode: "what is being built, what is only planned" is the
     question that tab answers. Every stage is its own chip — a stage of a line is a different
     project with its own status, so folding it into a parent would hide exactly what is shown. */
  if(currentTab==='vision') html = visionLegendHTML(set);
  else GROUP_ORDER.forEach(kind=>{
    const lines = set.filter(l=>l.kind===kind && !l.partOf);   // partOf lines fold into their parent
    if(!lines.length) return;
    html += `<div class="grp"><div class="grp-h" data-kind="${kind}">${kindLabel(kind)}<span>${svgEsc(t("toggleGroup"))}</span></div><div class="lines-wrap">`;
    lines.forEach(l=>{
      html += `<div class="lchip${lineLayers[l.ref].on?'':' off'}" data-ref="${l.ref}" title="${attrEsc(t('openLineMap'))}"><span class="sw" style="background:${l.color}" title="${attrEsc(t('showHide'))}"></span>${l.ref}</div>`;
    });
    html += `</div></div>`;
  });
  el.innerHTML = html;
  el.querySelectorAll('.lchip').forEach(ch=>{
    const ref=ch.dataset.ref, ln=lineByRef[ref];
    // chip body → open the line's strip-map panel (turning the line on if it was hidden)
    ch.addEventListener('click', ()=>{ if(!ln) return; if(!lineLayers[ref].on) setLine(ref,true);
      if(typeof IS_MOBILE!=='undefined' && IS_MOBILE && typeof openSheet==='function') openSheet(null);  // close the Layers sheet so the panel shows
      openLine(ln); });
    // the colored dot keeps the show/hide toggle
    const sw=ch.querySelector('.sw');
    if(sw) sw.addEventListener('click', e=>{ e.stopPropagation(); toggleLine(ref); });
  });
  el.querySelectorAll('.grp-h').forEach(h=>{
    h.addEventListener('click', ()=>{
      const refs = set.filter(l=> h.dataset.phase ? phaseOf(l)===h.dataset.phase : (l.kind===h.dataset.kind && !l.partOf)).map(l=>l.ref);
      const anyOn = refs.some(r=>lineLayers[r].on);
      refs.forEach(r=>setLine(r, !anyOn));
    });
  });
}
function setLine(ref, on){
  const L_=lineLayers[ref]; if(!L_ || L_.on===on) return;
  L_.on=on;
  if(on) L_.group.addTo(map); else map.removeLayer(L_.group);
  const chip=document.querySelector(`.lchip[data-ref="${CSS.escape(ref)}"]`);
  if(chip) chip.classList.toggle('off', !on);
  // keep integrated sub-lines (M2S→M2, M11X→M11) in sync with their parent
  /* only siblings of the same kind: a planned extension of a live line (M2 -> its Sefaköy stage)
     is its own layer on another tab, and hiding the live M2 must not silently hide it too */
  NETWORK.forEach(l => { if(l.partOf===ref && isLive(l)===isLive(lineByRef[ref])) setLine(l.ref, on); });
}
function toggleLine(ref){ setLine(ref, !lineLayers[ref].on); }

function populateSelects(){
  // searchable autocomplete over every stop (PLACES) + 📍 map-pick buttons
  ['O','D'].forEach(which=>{
    const inp=document.getElementById(which==='O'?'selO':'selD');
    const listEl=document.getElementById(which==='O'?'acO':'acD');
    inp.addEventListener('input', ()=>{ if(which==='O') originPt=null; else destPt=null; acRender(which, inp.value); });
    inp.addEventListener('focus', ()=>{ if(inp.value.trim()) acRender(which, inp.value); });
    inp.addEventListener('blur',  ()=> setTimeout(()=>listEl.classList.remove('show'), 150));
    inp.addEventListener('keydown', e=>{ if(e.key==='Enter'){ listEl.classList.remove('show'); runRoute(); } });
  });
  document.querySelectorAll('.ac-pin').forEach(b=> b.addEventListener('click', ()=> armPick(b.dataset.for)));
  document.querySelectorAll('.ac-geo').forEach(b=> b.addEventListener('click', ()=> useMyLocation(b.dataset.for, b)));
}

document.getElementById('baseSeg').addEventListener('click', e=>{
  const b=e.target.dataset.b; if(!b) return;
  setBase(b);
});
// settings panel wiring
document.getElementById('settingsBtn').addEventListener('click', openSettings);
document.getElementById('settingsX').addEventListener('click', closeSettings);
document.getElementById('settingsOverlay').addEventListener('click', closeSettings);
document.getElementById('themeSeg').addEventListener('click', e=>{ const b=e.target.closest('button'); if(b&&b.dataset.theme) applyTheme(b.dataset.theme, true, true); });
document.getElementById('prefSeg').addEventListener('click', e=>{ const b=e.target.closest('button'); if(b&&b.dataset.pref) setRoutePref(b.dataset.pref, true); });
document.getElementById('textSeg').addEventListener('click', e=>{ const b=e.target.closest('button'); if(b&&b.dataset.ts) setTextSize(b.dataset.ts); });
document.getElementById('styleSeg').addEventListener('click', e=>{ const b=e.target.closest('button'); if(b&&b.dataset.uis) setUiStyle(b.dataset.uis, true); });
document.getElementById('cardSel').addEventListener('change', e=> setFareCard(e.target.value, true));
// switch card straight from the comparison in the results
['rFare','aFare','busDetail'].forEach(id=>{ const el=document.getElementById(id); if(!el) return;
  el.addEventListener('click', e=>{ const b=e.target.closest('.fc-row[data-card]');
    if(b){ e.preventDefault(); setFareCard(b.dataset.card, true); } }); });
document.getElementById('paceSeg').addEventListener('click', e=>{ const b=e.target.closest('button'); if(b&&b.dataset.pace) setWalkPace(b.dataset.pace, true); });
document.getElementById('unitSeg').addEventListener('click', e=>{ const b=e.target.closest('button'); if(b&&b.dataset.u) setUnits(b.dataset.u); });
document.getElementById('clockSeg').addEventListener('click', e=>{ const b=e.target.closest('button'); if(b&&b.dataset.ck) setClock(b.dataset.ck); });
document.getElementById('swMotion').addEventListener('click', ()=> setReduceMotion(!reduceMotionPref));
document.getElementById('swContrast').addEventListener('click', ()=> setHighContrast(!highContrastPref));
document.getElementById('swAvoidFerry').addEventListener('click', ()=> setAvoid('ferry', !avoidModes.has('ferry'), true));
document.getElementById('swAvoidBus').addEventListener('click', ()=> setAvoid('bus', !avoidModes.has('bus'), true));
document.getElementById('swStepFree').addEventListener('click', ()=> setStepFree(!stepFreePref, true));
document.getElementById('swOnline').addEventListener('click', ()=> setOnlineSearch(!onlineSearchPref));
document.getElementById('swTurn').addEventListener('click', ()=> setMapTurn(!mapTurnPref));
document.getElementById('placesGroup').addEventListener('click', e=>{ const b=e.target.closest('button[data-place]'); if(!b) return;
  if(b.dataset.act==='set') setPlaceFromOrigin(b.dataset.place); else clearPlace(b.dataset.place); });
document.getElementById('placeChips').addEventListener('click', e=>{ const b=e.target.closest('.pchip'); if(b) useSavedPlace(b.dataset.place); });
document.getElementById('modeChips').addEventListener('click', e=>{ const b=e.target.closest('.mchip'); if(b) toggleTripMode(b.dataset.mode); });
document.getElementById('avoidRow').addEventListener('click', e=>{ const b=e.target.closest('.achip'); if(b) unavoidLine(b.dataset.unavoid); });
document.getElementById('rOpts').addEventListener('click', e=>{ const b=e.target.closest('button[data-sort]'); if(b){ e.stopPropagation(); setOptSort(b.dataset.sort); } });
{ const cb=document.getElementById('clearRouteBtn');
  if(cb) cb.addEventListener('click', ()=>{
    clearRouteFocus();
    routeLayer.clearLayers(); ++routeToken; abandonSearch();
    if(goState) exitGo();
    document.getElementById('rout').classList.remove('show');
    dropTrip();
  }); }
// "avoid this line" from a step in the results → replan without it
document.getElementById('rSteps').addEventListener('click', e=>{ const b=e.target.closest('.st-avoid'); if(b){ e.stopPropagation(); avoidLine(b.dataset.ref); } });
// airport quick actions: the single most common visitor trip, one tap to destination
const AIRPORTS = {};
(function(){                                   // only the airports this city actually has rail to
  const wrap = document.getElementById('airportChips');
  const list = CITY.airports || [];
  if(!wrap) return;
  if(!list.length){ wrap.style.display='none'; return; }
  list.forEach(a=>{ AIRPORTS[a.code]=a;
    const b=document.createElement('button'); b.className='pchip'; b.dataset.ap=a.code;
    b.setAttribute('data-i18n-title','toAirport'); b.title='Route to this airport';
    b.textContent='✈ '+a.label; wrap.appendChild(b); });
})();
document.getElementById('airportChips').addEventListener('click', e=>{
  const b=e.target.closest('.pchip'); if(!b) return;
  const a=AIRPORTS[b.dataset.ap]; if(!a) return;
  setPlannerTab('trip');
  setPoint('D', { name:a.name, lat:a.lat, lng:a.lng });
  if(originPt) runRoute();
  else { showToast(t('needOrigin'),'err'); const so=document.getElementById('selO'); if(so) so.focus(); }
});
document.getElementById('nearBtn').addEventListener('click', showNearby);
document.getElementById('nearX').addEventListener('click', closeNearby);
document.getElementById('goStart').addEventListener('click', startGo);
document.getElementById('goExit').addEventListener('click', exitGo);
document.getElementById('goFollowBtn').addEventListener('click', goRecentre);
// dragging the map yourself turns following off, so the view stops fighting you
map.on('dragstart', function(){ if(goState && !goFollowing){ goState.follow=false;
  const b=document.getElementById('goFollowBtn'); if(b) b.classList.remove('on'); } });
document.getElementById('goPrev').addEventListener('click', ()=>goStep(-1));
document.getElementById('goNext').addEventListener('click', ()=>goStep(1));
document.getElementById('swExplore').addEventListener('click', ()=>toggleAttractions(!attractionsOn));
document.getElementById('shareBtn').addEventListener('click', shareTrip);
document.getElementById('printBtn').addEventListener('click', function(){ printTrip('trip'); });
document.getElementById('advPrintBtn').addEventListener('click', function(){ printTrip('adv'); });
document.getElementById('advShareBtn').addEventListener('click', shareAdventure);
document.getElementById('advFavBtn').addEventListener('click', toggleAdvFav);
document.getElementById('advFavClear').addEventListener('click', function(){ advFavs=[];
  try{ localStorage.setItem('irn_advfavs','[]'); }catch(e){} renderAdvFavs(); updateAdvFavBtn(); });
document.getElementById('openPassport').addEventListener('click', ()=>{ closeSettings(); openPassport(); });
document.getElementById('passX').addEventListener('click', closePassport);
document.getElementById('passOverlay').addEventListener('click', closePassport);
document.getElementById('lpFollow').addEventListener('click', toggleFollow);
document.getElementById('leaveRemind').addEventListener('click', e=>{ const b=e.target.closest('button[data-min]'); if(b) remindLeave(+b.dataset.min); });
document.getElementById('resetTrips').addEventListener('click', resetTrips);
// Escape is handled in one place, 23-a11y.js: it closes the newest thing and nothing else (it used to close Settings, the nearby list, the
// passport AND end a live journey in one press, whichever was open)
document.getElementById('speedSeg').addEventListener('click', e=>{
  const s=e.target.dataset.s; if(!s) return;
  [...e.currentTarget.children].forEach(x=>x.classList.toggle('active', x.dataset.s===s));
  simSpeed=parseInt(s,10);
});
/* "Show on map" lives in Settings > Map since V4.6 (it was in the Layers card): switches now, the same effects */
function setSwitch(id, on){ const b=document.getElementById(id); if(b){ b.classList.toggle('on', !!on); b.setAttribute('aria-checked', on?'true':'false'); } }
document.getElementById('swTrains').addEventListener('click', ()=>{ showTrains=!showTrains; setSwitch('swTrains', showTrains); renderBoard(); });
document.getElementById('swStations').addEventListener('click', ()=>{
  showStations=!showStations; setSwitch('swStations', showStations);
  // the stations of the view on screen: the running network, or Vision's planned stations; the other views draw none
  const g = currentTab==='active' ? stationGroup : (currentTab==='vision' ? plannedStationGroup : null);
  if(g){ if(showStations) g.addTo(map); else map.removeLayer(g); }
});
document.getElementById('allOn').addEventListener('click', ()=>tabLines().forEach(l=>setLine(l.ref,true)));
document.getElementById('allOff').addEventListener('click', ()=>tabLines().forEach(l=>setLine(l.ref,false)));
document.getElementById('tabs').addEventListener('click', e=>{ const t=e.target.dataset.tab; if(t) setTab(t); });
document.getElementById('langSeg').addEventListener('click', e=>{ const l=e.target.dataset.lang; if(l) setLang(l, true); });
document.getElementById('plannerTabs').addEventListener('click', e=>{ const m=e.target.dataset.pt; if(m) setPlannerTab(m); });
document.getElementById('advAdd').addEventListener('click', ()=>{
  if(advStops.length>=8) return;                       // sane cap
  advStops.splice(advStops.length-1, 0, null);         // insert before the destination
  rebuildAdvRows();
});
document.getElementById('advPlan').addEventListener('click', planAdventure);
document.getElementById('advClear').addEventListener('click', ()=>{
  advStops=[null,null]; rebuildAdvRows();
  routeLayer.clearLayers(); endpointLayer.clearLayers(); ++routeToken;
  document.getElementById('advOut').classList.remove('show');
});
document.getElementById('busSearch').addEventListener('input', e=> renderBusList(e.target.value));
document.getElementById('route').addEventListener('click', runRoute);
/* V6.0.1: a trip that is done leaves nothing on the map: its route, its A/B pins, the route focus and the search still being
   warmed up. The Clear button, closing the planner (card or sheet) and leaving the trip view all come here. */
function clearTrip(){
  if(goState) exitGo();   // V6.0.1 (final review): Clear during a journey ends the guidance too, or its GPS watch would redraw a route
  routeLayer.clearLayers(); endpointLayer.clearLayers(); ++routeToken;
  abandonSearch(); dropTrip();   // the warm-up of the cleared search must not draw it back
  clearRouteFocus();
  const out = document.getElementById('rout'); if(out) out.classList.remove('show');
  const adv = document.getElementById('advOut'); if(adv) adv.classList.remove('show');
  setPoint('O',null); setPoint('D',null);
  advStops=[null,null]; lastAdv=null; rebuildAdvRows();   // V6.0.1 (final review): the adventure planner's rows and result go too
  /* a shared trip link (#go=…) in the address bar would plan the cleared trip again on reload */
  try{ if(/go=/.test(location.hash)) history.replaceState(history.state, '', location.pathname + location.search); }catch(e){}
}
document.getElementById('clear').addEventListener('click', clearTrip);
/* V6.0.1 (final review): the view moved away from the trip (another tab, the planner folded or closed): clear it, unless Go guidance
   is running, so a rider glancing at another tab mid-journey keeps the route and the guidance */
function leaveTrip(){
  if(goState) return;
  clearTrip();
}
document.getElementById('favBtn').addEventListener('click', ()=>{
  if(originPt && destPt) toggleFav(originPt, destPt, { eta:+document.getElementById('rEta').textContent||null,
                               stops:+document.getElementById('rStops').textContent||null,
                               transfers:+document.getElementById('rTr').textContent||null });
});
document.getElementById('histClear').addEventListener('click', ()=>{ planHistory=[]; lsSet(LS_HIST,planHistory); renderPlanLists(); });
document.getElementById('swap').addEventListener('click', ()=>{
  const t=originPt; originPt=destPt; destPt=t;
  document.getElementById('selO').value = originPt?originPt.name:'';
  document.getElementById('selD').value = destPt?destPt.name:'';
  renderEndpoints(); updateFavBtn();
});
document.getElementById('stnX').addEventListener('click', ()=>{ selected=null; document.getElementById('stn').classList.remove('show'); });
document.getElementById('linpX').addEventListener('click', ()=>document.getElementById('linp').classList.remove('show'));
map.on('click', e=>{
  if(pickMode){ const ll=e.latlng;
    // 3 dp ≈ 100 m — enough to tell two pins apart without filling the row with digits
    setPoint(pickMode, { name:`📍 ${ll.lat.toFixed(3)}, ${ll.lng.toFixed(3)}`, lat:ll.lat, lng:ll.lng });
    armPick(pickMode);   // disarm + restore cursor
    return;
  }
  closeAllPanels();
});
document.getElementById('setO').addEventListener('click', ()=>{ if(selected) setPoint('O',{name:selected.name,lat:selected.lat,lng:selected.lng}); });
document.getElementById('setD').addEventListener('click', ()=>{ if(selected) setPoint('D',{name:selected.name,lat:selected.lat,lng:selected.lng}); });

map.on('zoomstart', ()=>hideTrainsZoom=true);
map.on('zoomend', ()=>hideTrainsZoom=false);
map.on('resize', sizeCanvas);

