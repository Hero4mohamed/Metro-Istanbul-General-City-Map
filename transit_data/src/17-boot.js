/* ===========================================================================
   9. BOOT + MAIN LOOP
   =========================================================================== */
let last=performance.now(), boardAcc=0, animOn=true, animRaf=0;
function frame(now){
  let dt=(now-last)/1000; last=now; if(dt>0.1) dt=0.1;
  updateTrains(dt);
  const target = map.getZoom()>=13 ? 1 : 0;          // fade labels in past z13
  labelAlpha += (target-labelAlpha)*Math.min(1, dt*5);
  renderOverlay(now);
  boardAcc+=dt; if(boardAcc>0.25){ if(selected) renderBoard(); boardAcc=0; }
  if(animOn) animRaf=requestAnimationFrame(frame);   // pausable so the page can reach idle for capture
}
/* ---- capture mode: freeze the animation + settle tiles so headless screenshots are stable.
   Inert until called. Usage (e.g. from automation): await captureReady({w,h,center,zoom}); then screenshot; captureEnd(); ---- */
function captureReady(opts){
  opts = opts || {};
  const w = opts.w||1200, h = opts.h||820;
  document.documentElement.style.width = document.body.style.width = w+'px';
  document.documentElement.style.height = document.body.style.height = h+'px';
  const mc = document.getElementById('map');
  mc.style.cssText = 'position:absolute;top:0;left:0;width:'+w+'px;height:'+h+'px';
  map.invalidateSize(true);
  if(opts.center && opts.zoom!=null) map.setView(opts.center, opts.zoom, {animate:false});
  else if(opts.zoom!=null) map.setZoom(opts.zoom, {animate:false});
  animOn = false; if(animRaf) cancelAnimationFrame(animRaf);   // stop the perpetual rAF loop → page can go idle
  renderOverlay(performance.now());                           // paint one last static frame
  return new Promise(res=>{
    let settled=false; const done=v=>{ if(!settled){ settled=true; res({ok:true, via:v, size:[map.getSize().x, map.getSize().y]}); } };
    if(curBase && curBase.once) curBase.once('load', ()=>setTimeout(()=>done('tileload'),120));   // fires when fresh tiles finish
    setTimeout(()=>done('idle'),   opts.settle||650);          // cached tiles paint fast
    setTimeout(()=>done('timeout'),opts.timeout||7000);        // hard cap
  });
}
function captureEnd(){ if(!animOn){ animOn=true; last=performance.now(); animRaf=requestAnimationFrame(frame); } return true; }
/* ---- Announcements: live disruptions (faults / closures) + map warning markers ---- */
const SEV_COLOR = { major:'#E5484D', partial:'#F5A623', minor:'#FFD400' };
/* px, the same at every zoom: the sign, and the ring round a sign pinned to one station. V4.6 made them fixed (22 and 34); V4.6.2
   makes them smaller (asked for: "too big on the screen"), the ring now a thin line just outside the sign rather than a disc round it */
const WARN_SIZE = 20, WARN_RING = 27;
const SEV_LABEL = { major:'Major', partial:'Partial', minor:'Minor' };
const disruptionLayer = L.layerGroup().addTo(map);   // shown on the Active tab only (setTab manages it)
const hazardRenderer = L.svg({ padding:0.5 });       // SVG so the dash animation (CSS) works
// affected coord path(s) to grey-out: a segment between two stations, or the whole line
function disruptionPaths(d){
  if(d.mode === 'bus') return [];                 // a bus notice is drawn on the bus route (16-intercity.js), never on a rail line that shares its code
  const line = lineByRef[d.ref]; if(!line) return [];
  if(d.scope==='segment' && d.from && d.to){
    const a = line.stations.find(s=>fold(s.name)===fold(d.from));
    const b = line.stations.find(s=>fold(s.name)===fold(d.to));
    if(a && b && a._s!=null && b._s!=null) return [ subPath(line, a._s, b._s) ];
  }
  /* V4.8.1: a notice can name its stretches only in its words. Metro İstanbul tagged the M7 fault of 18 Nov 2026 with ONE station
     (Mecidiyeköy) while its text said "normal between Nurtepe and Mahmutbey, a shuttle between Nurtepe and Kağıthane": the affected
     section, Nurtepe to Yıldız, was in the words and nowhere else, so the map showed a ring at one station and no section. */
  if(d.scope!=='segment' && d.messageTr){
    const secs = noticeSections(line.stations, d.messageTr);
    if(secs.length) return secs.map(p => subPath(line, line.stations[p[0]]._s, line.stations[p[1]]._s));
  }
  if(d.scope==='line' && line.coords) return [ line.coords ];
  return [];
}
/* the index of a station named in a notice: its exact name, or the first word(s) of a longer one ("Oruç Reis" for "Oruç Reis - Yüzyıl") */
function noticeStationIndex(stations, word){
  const w = fold(word || '').replace(/[.,;:]+$/, '');
  if(!w) return -1;
  let i = stations.findIndex(st => fold(st.name) === w);
  if(i < 0) i = stations.findIndex(st => { const n = fold(st.name); return n.startsWith(w) && /^[\s-]/.test(n.slice(w.length)); });
  return i;
}
/* The sections a Turkish notice names in words, as [from, to] station indexes along the line:
   - "A-B arasında normal işletme" (normal between A and B): everything OUTSIDE A..B is affected, one section per side;
   - "C-D arasında (ise) mekik" (a shuttle between C and D): C..D is affected;
   - "E-F arasında seferler yapılamamaktadır" (no trains between E and F; V4.9): E..F is affected.
   Nothing is guessed: an unknown station name, or no such words, gives no section. */
function noticeSections(stations, text){
  /* V4.9: the same reading the planner uses (07b-notice-routing.js), merged: the map's band covers every affected stretch, of
     whatever kind; the planner tells the kinds apart. */
  const iv = noticeTextStretches(stations, text).map(s => [s.a, s.b]).sort((x, y) => x[0] - y[0] || x[1] - y[1]), out = [];
  for(const p of iv){
    const top = out[out.length - 1];
    if(top && p[0] <= top[1]) top[1] = Math.max(top[1], p[1]);
    else out.push([p[0], p[1]]);
  }
  return out;
}
function disruptionPoints(d){
  if(d.mode === 'bus') return [];
  const line = lineByRef[d.ref]; const pts = [];
  if(d.scope==='stations' && d.stations && line){
    d.stations.forEach(nm=>{ const st=line.stations.find(s=>fold(s.name)===fold(nm))||stationList.find(c=>fold(c.name)===fold(nm)); if(st) pts.push([st.lat,st.lng]); });
  } else if(d.scope==='segment' && d.from && d.to && line &&
            fold(d.from)===fold(d.to)){
    // Only ONE station could be identified, so there is no section to band. Mark that
    // station — the old code fell through and dropped the ⚠ at the line's midpoint, which
    // pointed at a stretch of track that was never affected.
    const st = line.stations.find(s=>fold(s.name)===fold(d.from)) ||
               stationList.find(c=>fold(c.name)===fold(d.from));
    if(st) pts.push([st.lat,st.lng]);
  } else {
    const paths = disruptionPaths(d);
    if(paths.length && paths[0].length) { const c=paths[0]; pts.push(c[Math.floor(c.length/2)]); }
    else if(line && line.coords && line.coords.length) pts.push(line.coords[Math.floor(line.coords.length/2)]);
  }
  return pts;
}
function disrTip(d){
  /* The notice text comes from outside (metro.istanbul's page, İETT's feed): it is TEXT, never markup, so every piece of it is
     escaped here (V4.3). disTrTag is our own markup. */
  return `<b>⚠ ${d.ref?svgEsc(d.ref)+' · ':''}${svgEsc(disTitle(d))}</b><br>${disTrTag(d)}${svgEsc(disMsg(d))}${d.until?'<br>⏱ '+svgEsc(untilText(d)):''}`;
}
/* The bubble of a warning sign stays until the next PRESS (V4.2). A hover tooltip is the wrong tool on a screen with no hover: it
   opened on the tap, then the map flew to the sign, the warnings were redrawn at the new zoom, and the bubble went with the old
   marker, so there was no time to read it. This one belongs to nobody but itself: it is not part of the redrawn layer, it sits at
   a fixed place on the map (so it follows the sign through the fly), and it goes only when a press lands anywhere - a tap or a
   click. A click is not fired for a drag, so panning, turning and zooming the map with the bubble open leave it alone. The
   listener is on the capture phase so that a control which swallows its own clicks (the zoom buttons) still closes it. */
let pinnedDisr = null;
function unpinDisr(){ if(pinnedDisr){ try{ map.removeLayer(pinnedDisr); }catch(e){} pinnedDisr = null; } }
function pinDisr(d, latlng, lift){
  unpinDisr();
  pinnedDisr = L.tooltip({ permanent:true, direction:'top', offset:[0, -(lift || 8)], className:'lt disr-pin', interactive:false, opacity:1 })
    .setLatLng(latlng).setContent(disrTip(d) + '<div class="pin-hint">' + svgEsc(t('disrPinHint')) + '</div>');
  pinnedDisr.addTo(map);
}
document.addEventListener('click', unpinDisr, true);
document.addEventListener('keydown', e=>{ if(e.key==='Escape') unpinDisr(); });
/* a hover tooltip is only for a mouse: on a touch screen it is the thing that vanished */
const CAN_HOVER = matchMedia('(hover:hover)').matches;
function openDisruption(d){
  if(d.mode === 'bus'){ openBusRoute(d.ref); return; }
  const pts = disruptionPoints(d);
  if(pts.length) map.flyTo(pts[0], Math.max(map.getZoom(),13), { duration:0.6 });
}
function renderDisruptionMarkers(){
  disruptionLayer.clearLayers();
  const z = map.getZoom();
  /* The warning sign and its ring are ONE fixed size at every zoom (V4.6). The ring used to be a circle drawn on the map's own
     overlay: it was scaled with the map while a zoom was animating (growing or shrinking around a sign that did not) and was
     redrawn smaller when zoomed out. Both now live in the sign's own element, which a zoom moves but never scales. */
  const isz = WARN_SIZE;
  activeDisruptions().forEach(d=>{
    if(tmShown() && !tourist.refs.has(d.ref)) return;         // Tourist mode: warnings only on the lines it shows
    const col = SEV_COLOR[d.severity] || SEV_COLOR.major;
    const line = lineByRef[d.ref];
    /* V4.8.1: the red-and-yellow CAUTION BAND is back on an affected section, at the owner's request ("a kind of yellow and red
       construction glow to show this section is closed"). It was replaced in September because, fully opaque and 2.3x the line's
       width, it hid WHICH line was disrupted (a blue B2 read as an orange line). So it comes back keeping what that lesson was
       about: the line's OWN colour runs down the middle of the band, at least half the line's width, so the band still says whose
       line it is. Drawn as: a soft red glow, the red casing, the yellow band, the line's colour, and an invisible wide line on top
       that carries the tooltip (thin lines are hard to hit). */
    /* A line suspended end to end is already dashed end to end (applyServiceStyling). Running a
       stripe down the whole of it as well would double the ink and answer a question nobody
       asked: "where" is the entire line. The stripe is for SECTIONS, where the extent is the
       information; the dash is for whether the line is running at all. */
    const suspended = d.scope === 'line' && d.severity === 'major';
    const bands = suspended ? [] : disruptionPaths(d).filter(c=>c && c.length>=2);
    bands.forEach(coords=>{
      const ls   = lineScale(z);
      const base = (line && KIND[line.kind] && KIND[line.kind].weight) || 4;
      const core = Math.max(1.2, base * ls);                    // the line's own drawn width here
      const yelW = core + 2.4;                                  // the yellow band, a little wider than the line
      const redW = yelW + 3;                                    // its red casing
      const seamW= Math.max(1.2, core * 0.6);                   // the line's own colour down the middle: which line this is
      const s0   = line ? sharedSOnPath(line, 0, coords[0]) : 0;   // where this stretch starts along the line, so a shared track's band sits on its own side
      const aura  = sharedPolyline(line, 0, coords, { renderer:hazardRenderer, color:'#D42A2A', weight:redW+7,
                              opacity:0.18, lineCap:'round', lineJoin:'round', interactive:false }, s0);    // the glow
      const red   = sharedPolyline(line, 0, coords, { renderer:hazardRenderer, color:'#D42A2A', weight:redW,
                              opacity:0.95, lineCap:'round', lineJoin:'round', interactive:false }, s0);
      const yellow= sharedPolyline(line, 0, coords, { renderer:hazardRenderer, color:'#F5C518', weight:yelW,
                              opacity:1, lineCap:'round', lineJoin:'round', interactive:false }, s0);
      const seam  = sharedPolyline(line, 0, coords, { renderer:hazardRenderer, color:line.color, weight:seamW,
                              opacity:1, lineCap:'round', lineJoin:'round', interactive:false }, s0);
      const hit   = sharedPolyline(line, 0, coords, { renderer:hazardRenderer, color:col,
                              weight:Math.max(10, redW+4), opacity:0, lineCap:'round' }, s0);
      if(CAN_HOVER) hit.bindTooltip(disrTip(d), { sticky:true, className:'lt' });
      hit.on('click', e=>{ hit.closeTooltip(); pinDisr(d, e.latlng, 8); openDisruption(d); });
      aura.addTo(disruptionLayer); red.addTo(disruptionLayer); yellow.addTo(disruptionLayer); seam.addTo(disruptionLayer); hit.addTo(disruptionLayer);
    });
    // warning marker(s): one fixed screen size
    disruptionPoints(d).forEach(p=>{
      // A line-wide or sectional fault is marked along its stripe. A fault we can only pin to
      // a single station has no stripe, so it would sit there as a flat signpost with nothing
      // around it. Give it a ring instead — visible, without inventing a length.
      const ring = !bands.length, box = ring ? WARN_RING : isz;
      const icon = L.divIcon({ className:'warn-icon' + (ring ? ' warn-ringed' : ''),
        html:(ring ? `<i class="warn-ring" style="--wc:${col};width:${WARN_RING}px;height:${WARN_RING}px"></i>` : '')
          + `<span style="--wc:${col};width:${isz}px;height:${isz}px;font-size:${Math.round(isz*0.55)}px">⚠</span>`,
        iconSize:[box,box], iconAnchor:[box/2,box/2] });
      const mk = L.marker(p, { icon, zIndexOffset:2000 });
      if(CAN_HOVER) mk.bindTooltip(disrTip(d), { className:'lt', direction:'top', offset:[0,-8] });
      mk.on('click', ()=>{ mk.closeTooltip(); pinDisr(d, p, isz/2 + 4); openDisruption(d); });
      mk.addTo(disruptionLayer);
    });
  });
  applyServiceStyling();     // same refresh puts a suspended line's own styling back
}
/* The stripe says WHERE a line is affected. This says WHETHER it is running at all: a line the
   operator has suspended outright goes dashed — the map's own existing word for "not in normal
   service", which is how it already draws lines that have not opened yet. Nothing is added to
   the map and nothing is hidden, so it stays thin.

   The original dash is remembered per polyline and put back verbatim, so when `until` passes or
   the entry drops out of the feed the line returns to normal on the next refresh with no
   residue. dashArray is the one style property nothing else writes: weight belongs to
   applyZoomStyling, core opacity to the intercity dim and glow opacity to the experience
   preference, and taking any of those would have started a fight over the same value.

   Out-of-hours closures are deliberately NOT included. Service ending at midnight is the
   timetable working, not a fault, and dashing the whole network every night would spend the
   signal on nothing. */
const SUSP_DASH = '3,6';
function applyServiceStyling(){
  if(typeof linePolys === 'undefined') return;
  const susp = new Set();
  activeDisruptions().forEach(d=>{
    if(d.scope === 'line' && d.severity === 'major' && d.ref) susp.add(d.ref);
  });
  linePolys.forEach(o=>{
    if(o.glow) return;                                        // the halo keeps its own styling
    if(o._normDash === undefined) o._normDash = o.pl.options.dashArray || null;
    const want = susp.has(o.ref) ? SUSP_DASH : o._normDash;
    if((o.pl.options.dashArray || null) === (want || null)) return;
    o.pl.setStyle({ dashArray: want });
    o.pl.redraw();          // canvas only repaints on its own when the weight changes
  });
}
map.on('zoomend', renderDisruptionMarkers);   // re-size overlays + warnings on zoom
function untilText(d){
  if(!d.until) return '';
  const days = Math.ceil((Date.parse(d.until+'T23:59:59') - Date.now())/86400000);
  const rel = days>0 ? ` · ${days} ${t('daysLeft')}` : (days===0?' · '+t('endsToday'):' · '+t('ended'));
  return t('until') + ' ' + fmtLaunch(d.until) + rel;
}
// upcoming line openings: keep visible until ~3 days past the projected date, soonest first
function openIso(o){ return o.open.length===7 ? o.open+'-01' : o.open; }
function upcomingOpenings(){
  const now = Date.now();
  return OPENINGS.filter(o => Date.parse(openIso(o)+'T00:00:00') > now - 3*86400000)
                 .sort((a,b) => openIso(a) < openIso(b) ? -1 : 1);
}
function opensRel(o){
  const days = Math.ceil((Date.parse(openIso(o)+'T00:00:00') - Date.now())/86400000);
  if(days<=0) return '';
  if(days>=60) return t('inMonths').replace('{n}', Math.round(days/30));
  if(days>=14) return t('inWeeks').replace('{n}', Math.round(days/7));
  return t('inDays').replace('{n}', Math.max(1,days));
}
function openOpening(o){
  setTab('vision');                                   // upcoming lines live on the Vision map
  const line = lineByRef[o.ref];
  if(line) openLine(line);                             // focus it if we already draw it (M12/M10…)
}
/* One announcement row. Rail and ferry notices are one row each; bus notices arrive in their dozens and
   most of them are the same sentence on several lines, so those are grouped (see busGroups). */
function annRowHTML(d){
  const col = SEV_COLOR[d.severity] || SEV_COLOR.major;
  const chipCol = d.mode === 'bus' ? BUS_COLOR : (d.mode === 'ferry' ? '#4AB8E8' : colorForLine(d.ref));
  const glyph = d.mode === 'bus' ? '🚌 ' : (d.mode === 'ferry' ? '⛴ ' : '');
  return `<div class="ann-item" data-id="${attrEsc(d.id)}" style="border-left-color:${col};cursor:pointer">
      <div class="ann-row1">
        <span class="ann-line" style="background:${chipCol};color:${inkOn(chipCol)}">${d.ref ? glyph + svgEsc(d.ref) : '📣'}</span>
        <span class="ann-sev" style="background:${col};color:${inkOn(col)}">${sevLabel(d.severity)}</span>${annIsNew(d) ? `<span class="ann-new">${t('annNew')}</span>` : ''}
        <span class="ann-ttl">${svgEsc(disTitle(d))}</span>
      </div>
      <div class="ann-msg">${disTrTag(d)}${svgEsc(disMsg(d))}</div>
      ${d.until?`<div class="ann-until">⏱ ${svgEsc(untilText(d))}</div>`:''}</div>`;
}
/* Bus notices, grouped. The same sentence on twelve lines is one announcement with twelve line chips, not
   twelve announcements; and a day's cancelled departures (a line each, forty-odd of them) collapse to a
   single row of chips, each opening its own line. */
function busGroups(list){
  const groups = [], byKey = {};
  list.forEach(d => {
    const k = d.kind === 'trips' ? 'trips' : d.kind + '|' + (d.tpl ? JSON.stringify(d.tpl) : (d.messageTr || ''));
    let g = byKey[k];
    if(!g){ g = byKey[k] = { key:k, d, items:[] }; groups.push(g); }
    g.items.push(d);
  });
  // what could be checked against the route comes first, then what could not, then the rest
  const rank = g => g.d.kind === 'detour' ? (g.d.tpl ? 0 : 1) : { shortturn:2, delay:3, info:4, trips:5 }[g.d.kind];
  return groups.sort((x, y) => (rank(x) - rank(y)) || String(x.d.ref).localeCompare(String(y.d.ref), 'tr', { numeric:true }));
}
function annBusGroupHTML(g){
  const d = g.d, col = SEV_COLOR[d.severity] || SEV_COLOR.minor, SHOW = 8;
  const chips = g.items.slice(0, SHOW).map(x =>
    `<button class="ann-chip" data-ref="${attrEsc(x.ref)}" title="${attrEsc(x.route || '')}">${svgEsc(x.ref)}${x.kind==='trips'?`<small>×${x.tpl.n}</small>`:''}</button>`).join('');
  const more = g.items.length - SHOW;
  const msg = d.kind === 'trips'
    ? svgEsc(t('nTripsSummary').replace('{n}', g.items.reduce((n, x) => n + x.tpl.n, 0)).replace('{k}', g.items.length))
    : disTrTag(d) + svgEsc(disMsg(d));
  return `<div class="ann-item ann-bus" data-key="${attrEsc(g.key)}" style="border-left-color:${col}">
      <div class="ann-row1"><span class="ann-sev" style="background:${col};color:${inkOn(col)}">${sevLabel(d.severity)}</span>${g.items.some(annIsNew) ? `<span class="ann-new">${t('annNew')}</span>` : ''}<span class="ann-ttl">${svgEsc(disTitle(d))}</span></div>
      <div class="ann-chips">${chips}${more>0?`<span class="ann-more-n">+${more}</span>`:''}</div>
      <div class="ann-msg">${msg}</div></div>`;
}
/* How old are the rail and ferry notices? They come from a job that reads the operator's status page; when it cannot (a laptop
   asleep, a source that refuses it) the notices simply stop changing, and an outage that has long ended can sit on the map as if
   it were current. So the panel says when the page was last read, and after ANN_STALE_MIN says plainly that the notices may be
   out of date and greys them. Bus notices are read live by this device and are not part of it. */
const ANN_STALE_MIN = 8 * 60;
function noticeAge(checkedMs, nowMs){
  if(typeof checkedMs !== 'number' || !isFinite(checkedMs)) return null;
  const mins = Math.max(0, Math.round((nowMs - checkedMs) / 60000));
  return { mins: mins, stale: mins >= ANN_STALE_MIN };
}
function ageWords(mins){
  if(mins < 60) return t('ageMin').replace('{n}', Math.max(1, mins));
  if(mins < 48 * 60) return t('ageHour').replace('{n}', Math.round(mins / 60));
  return t('ageDay').replace('{n}', Math.round(mins / 1440));
}
function annAgeText(age){ return '🕒 ' + t('annAge').replace('{age}', ageWords(age.mins)); }
// once a minute: keep the "checked … ago" line true, and redraw the panel only when it crosses into (or out of) "stale"
/* Rail and ferry notices are read from different pages and, since V4.5.2, not always at the same time: GitHub's job can read
   the ferry page (through the relay) but not the rail page, so with the laptop off the ferry notices stay fresh while the rail
   ones age. Each kind has its own age; a status file that carries one time means both were read then. */
function annAges(nowMs){
  return { rail: noticeAge(DISR_CHECKED, nowMs), ferry: noticeAge(DISR_FERRY_CHECKED != null ? DISR_FERRY_CHECKED : DISR_CHECKED, nowMs) };
}
/* What the panel says about them. A kind is warned about only when it is stale AND has a notice on show; the bar names the kind
   that is stale and not the other; `apart` says the two ages differ enough (one stale and one not, or half an hour) that one
   "checked … ago" line cannot speak for both. */
function annStaleness(ages, railRows, ferryRows){
  const rail = !!(ages.rail && ages.rail.stale && railRows), ferry = !!(ages.ferry && ages.ferry.stale && ferryRows);
  const apart = !!(ages.rail && ages.ferry && (ages.rail.stale !== ages.ferry.stale || Math.abs(ages.rail.mins - ages.ferry.mins) > 30));
  return { rail: rail, ferry: ferry, bar: rail && ferry ? 'annStale' : rail ? 'annStaleRail' : ferry ? 'annStaleFerry' : '', apart: apart };
}
const annAgeLine = (age, key) => '🕒 ' + t(key).replace('{age}', ageWords(age.mins));
function annAgeHTML(ages, st){
  const cls = age => 'ann-age' + (age.stale ? ' stale' : '');
  if(st.apart) return (ages.rail ? `<div class="${cls(ages.rail)}" id="annAge">${annAgeLine(ages.rail, 'annAgeRail')}</div>` : '')
                    + (ages.ferry ? `<div class="${cls(ages.ferry)}" id="annAgeFerry">${annAgeLine(ages.ferry, 'annAgeFerry')}</div>` : '');
  const one = ages.rail || ages.ferry;
  return one ? `<div class="${cls(one)}" id="annAge">${annAgeLine(one, 'annAge')}</div>` : '';
}
const annStaleSig = ages => [ages.rail, ages.ferry].map(a => a ? (a.stale ? 's' : 'f') : '-').join('') + (annStaleness(ages, 1, 1).apart ? 'a' : '');
let _annStaleSig = '';
function refreshAnnAge(){
  const ages = annAges(Date.now());
  if(!ages.rail && !ages.ferry) return;
  if(annStaleSig(ages) !== _annStaleSig || !document.getElementById('annAge')){ renderAnnouncements(); return; }
  const set = (id, age, key) => { const el = document.getElementById(id); if(el && age) el.textContent = annAgeLine(age, key); };
  if(document.getElementById('annAgeFerry')){ set('annAge', ages.rail, 'annAgeRail'); set('annAgeFerry', ages.ferry, 'annAgeFerry'); }
  else set('annAge', ages.rail || ages.ferry, 'annAge');
}
let _annBusOpen = false, _annBusAll = false;
const ANN_BUS_SHOWN = 6;       // bus groups shown before "show more": a bad day has fifty
function renderAnnouncements(){
  const ops = upcomingOpenings();
  // the same list the map marks: a fault whose `until` has passed is over, and a badge counting
  // it kept sending people to an entry that read "ended" and to a line that was running fine
  const live = activeDisruptions();
  const rail = live.filter(d => !d.mode), ferry = live.filter(d => d.mode === 'ferry'), bus = live.filter(d => d.mode === 'bus');
  const groups = busGroups(bus);
  // the badge counts what the card SHOWS: a notice per rail fault and ferry notice, a row per bus group
  document.getElementById('annCount').textContent = rail.length + ferry.length + groups.length + ops.length;
  /* the bottom bar's Alerts button (V4.6.2) counts only what you have not seen yet (V4.8.3, 14b-ann-seen.js): every single
     notice, so a new cancelled departure on a bus line you have already seen counts again; opening the card marks them seen */
  const annOpen = annCardOpen(), step = annSeenStep(rail.concat(ferry, bus), annSeenLoad(), annOpen);
  if(step.seen) annSeenSave(step.seen);
  if(annOpen) step.fresh.forEach(f => annVisitNew.add(f)); else annVisitNew.clear();
  { const mb=document.getElementById('mnavBadge');
    if(mb){ mb.hidden = !step.badge; mb.textContent = step.badge > 99 ? '99+' : String(step.badge); } }
  const busNew = groups.filter(g => g.items.some(annIsNew)).length;   // the header beside it counts groups, so "N new" does too
  const opRows = ops.map((o,i)=>{
    const col = o.color || colorForLine(o.ref);
    const rel = opensRel(o), due = !rel && Date.parse(openIso(o)+'T23:59:59') < Date.now();
    return `<div class="ann-item ann-open" data-open="${i}">
      <div class="ann-row1">
        <span class="ann-line" style="background:${col};color:${inkOn(col)}">${o.ref}</span>
        <span class="ann-sev ann-soon">${due ? t('vNotConfirmed') : t('openSoon')}</span>
        <span class="ann-ttl">🚈 ${t('openTtl')}</span>
      </div>
      <div class="ann-msg">${[o.name, o.km ? fmtNum(o.km)+' '+t('kmU') : '', o.stations ? fmtNum(o.stations)+' '+tn('stnU', o.stations) : ''].filter(Boolean).join(' · ')}</div>
      <div class="ann-until">🗓 ${due ? t('vWasDue') : t('opensOn')} ${o.disp}${rel?' · '+rel:''}</div></div>`;
  }).join('');
  const nothing = !rail.length && !ferry.length && !groups.length;
  const body = document.getElementById('annBody');
  const ages = annAges(Date.now()), stale = annStaleness(ages, rail.length, ferry.length);
  _annStaleSig = annStaleSig(ages);
  body.classList.toggle('ann-stale', stale.rail);        // greys the rail rows; each ferry row says for itself whether it is old
  const ferryRow = d => annRowHTML(d).replace('class="ann-item"', 'class="ann-item ' + (stale.ferry ? 'ann-old' : 'ann-fresh') + '"');
  /* V6.0 Wave 1a: TurkMaps reads no live notices for a shell province, so it cannot say the network runs normally: it says it has none */
  if(CITY.shell || CITY.fromFeed){ body.innerHTML = `<div class="ann-none">${svgEsc(t('provNoAlerts').replace('{p}', CITY.label))}</div><div class="ann-note">${t('provNoAlertsWhy')}</div><div class="ann-foot"><a href="#feedback" data-fb-open>🐞 ${t('reportProblem')}</a></div>`; body.querySelectorAll('[data-fb-open]').forEach(el => el.addEventListener('click', e => { e.preventDefault(); openFeedback(); })); return; }
  body.innerHTML = (stale.bar ? `<div class="ann-stalebar" role="status">⚠ ${t(stale.bar)}</div>` : '')
    + (nothing ? `<div class="ann-none">${t('annNone')}</div>` : rail.map(annRowHTML).join(''))
    + (ferry.length ? `<div class="ann-sub">⛴ ${t('annFerrySub')} · ${ferry.length}</div>${ferry.map(ferryRow).join('')}` : '')
    + (groups.length ? `<button class="ann-sec" id="annBusSec" aria-expanded="${_annBusOpen}">🚌 ${t('annBusSub')} · ${groups.length}${busNew ? ` · <span class="ann-new-n">${t('annNNew').replace('{n}', busNew)}</span>` : ''}<span class="ann-caret"></span></button>
         <div class="ann-busbox" id="annBusBox"${_annBusOpen?'':' hidden'}>${(_annBusAll ? groups : groups.slice(0, ANN_BUS_SHOWN)).map(annBusGroupHTML).join('')}
           ${groups.length > ANN_BUS_SHOWN ? `<button class="ann-moreb" id="annBusMore">${_annBusAll ? t('annLess') : t('annMore').replace('{n}', groups.length - ANN_BUS_SHOWN)}</button>` : ''}</div>` : '')
    + (opRows ? `<div class="ann-sub">🚈 ${t('openHdr')}</div>${opRows}<div class="ann-note">${t('openFoot')}</div>` : '')
    + `<div class="ann-foot">${annAgeHTML(ages, stale)}${t('annFoot')} <a href="https://www.metro.istanbul/SeferDurumlari/SeferDetaylari" target="_blank" rel="noopener">metro.istanbul ↗</a>
       · <a href="#feedback" data-fb-open>🐞 ${t('reportProblem')}</a>
       ${(ferry.length || groups.length || (CITY_ID === 'istanbul' && HAS.bus)) ? `<div>${t('annFootExtra')}</div>` : ''}</div>`;
  body.querySelectorAll('[data-fb-open]').forEach(el => el.addEventListener('click', e => { e.preventDefault(); openFeedback(); }));   // V4.8.2: the feedback form, not a public GitHub page
  body.querySelectorAll('.ann-item[data-id]').forEach(el => el.addEventListener('click', ()=>{
    const d = live.find(x=>x.id===el.dataset.id); if(d) openDisruption(d);
  }));
  body.querySelectorAll('.ann-open').forEach(el => el.addEventListener('click', ()=>{
    const o = ops[+el.dataset.open]; if(o) openOpening(o);
  }));
  const sec = document.getElementById('annBusSec');
  if(sec) sec.addEventListener('click', ()=>{
    _annBusOpen = !_annBusOpen;
    sec.setAttribute('aria-expanded', String(_annBusOpen));
    document.getElementById('annBusBox').hidden = !_annBusOpen;
  });
  const moreB = document.getElementById('annBusMore');
  if(moreB) moreB.addEventListener('click', ()=>{ _annBusAll = !_annBusAll; renderAnnouncements(); });
  body.querySelectorAll('.ann-chip').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); openBusRoute(b.dataset.ref); }));
}
document.getElementById('annHead').addEventListener('click', ()=>{
  document.getElementById('announce').classList.toggle('collapsed');
  renderAnnouncements();          // V4.8.3: an expanded card is a card being read, so what is in it is now seen
});

/* ---- Putting the network back online -------------------------------------------------------
   Faults end in two ways, and neither of them was reaching the map.

   The feed is fetched once, at boot. An `until` date that passes while the page is open changed
   nothing: the stripe, the dashed line and the announcement all outlived the fault, and a page
   left open overnight kept showing a closure that had lifted hours earlier.

   And lineHours() memoises whether a line is suspended. Its own comment says the memo is
   "invalidated by clearTimingMemo() when the disruption feed refreshes" — but nothing ever
   called clearTimingMemo, in either direction. The router, the arrivals board and the carriage
   sim answered from the boot-time feed for the life of the tab: a new suspension was routed
   straight through, and a lifted one stayed unroutable.

   So derive the whole thing from one signature of the active set, on the cadence the closure
   cache already runs at. No fetch, no clock arithmetic scattered around — when the set changes,
   for whatever reason, everything that depends on it is rebuilt. */
function disrSignature(){ return activeDisruptions().map(d => d.id+':'+d.scope+':'+d.severity).join('|'); }
let _disrSig = disrSignature();
function applyDisruptionFeed(){
  _disrSig = disrSignature();
  unpinDisr();                    // the notice a bubble was showing may be gone, or may have changed
  clearTimingMemo();              // the suspension answer the router and the sim cache
  refreshClosed();
  renderAnnouncements();
  renderDisruptionMarkers();      // marking, warning pins, and the suspended line's own dash
}
setInterval(()=>{ if(disrSignature() !== _disrSig) applyDisruptionFeed(); }, 30000);
setInterval(refreshAnnAge, 60000);

/* Named entry points for the browser smoke suite, in the same spirit as simCars() and
   busDirs(): the page's state lives in script-scoped const/let bindings, which are NOT
   properties of window, and the CSP rules out eval — so anything a test needs to reach has to
   be published on purpose. This one reports what is actually DRAWN, in pixels, because the
   width of the marking relative to the line under it was the whole defect. Called with no ref
   it names a line worth testing, so the suite does not hard-code one that may be withdrawn. */
function disruptionProbe(ref){
  if(!ref){
    const l = (typeof liveLines !== 'undefined' ? liveLines : [])
      .find(x => x.coords && x.coords.length > 1 && (x.stations||[]).length >= 3);
    return l ? { ref:l.ref, from:l.stations[0].name, to:l.stations[l.stations.length-1].name } : null;
  }
  const core = linePolys.filter(p => p.ref === ref && !p.glow)[0];
  const marks = [];
  disruptionLayer.eachLayer(l => {
    if(l.options && l.options.weight != null && l.options.opacity > 0.5) marks.push(l.options.weight);
  });
  return { lineWeight: core ? core.pl.options.weight : null,
           lineDash:   core ? (core.pl.options.dashArray || null) : null,
           marks, suspended:[...suspendedRefs()], active:activeDisruptions().map(d=>d.id) };
}
// Swap the feed and re-derive everything from it. Client-side only and gone on reload — the
// same kind of hook updateTrains() already is, and the only way to test a fault the city is
// not currently having.
function setDisruptions(list){
  if(Array.isArray(list)){ DISRUPTIONS = list; applyDisruptionFeed(); }
  return DISRUPTIONS.length;
}

