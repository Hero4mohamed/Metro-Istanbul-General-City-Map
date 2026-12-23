/* ==================================================================================
   OMNI SEARCH + MAP ASSISTANT
   Two surfaces over one engine. The engine has three sources, all real:
     • PLACES        — this map’s own stops + curated landmarks (instant, offline)
     • Photon /api   — free-text places anywhere in the city (keyless, city-clipped)
     • Photon /reverse + osm_tag — category lookup ("food", "hospital") around a point
   There is no language model behind the assistant: this is a public static site and
   an API key cannot be embedded in it. Every answer is composed from the data above,
   so it never invents a place, a fare or a route — if it cannot answer it says so.
   ================================================================================== */

/* keyword → OpenStreetMap tag. Turkish and English both matter here. */
const POI_CATS = [
  {tag:"amenity:restaurant",     ic:"🍽️", en:"Restaurants", tr:"Restoranlar", k:["food","eat","restaurant","restaurants","dinner","lunch","yemek","restoran","lokanta","yemek yeri"]},
  {tag:"amenity:cafe",           ic:"☕",  en:"Cafés",       tr:"Kafeler",     k:["cafe","cafes","coffee","kahve","kafe","kahveci"]},
  {tag:"amenity:hospital",       ic:"🏥", en:"Hospitals",   tr:"Hastaneler",  k:["hospital","hospitals","emergency","er","hastane","acil"]},
  {tag:"amenity:pharmacy",       ic:"💊", en:"Pharmacies",  tr:"Eczaneler",   k:["pharmacy","pharmacies","chemist","drugstore","eczane"]},
  {tag:"amenity:atm",            ic:"🏧", en:"ATMs",        tr:"ATM’ler",     k:["atm","atms","cashpoint","bankamatik","para"]},
  {tag:"amenity:bank",           ic:"🏦", en:"Banks",       tr:"Bankalar",    k:["bank","banks","banka"]},
  {tag:"shop:supermarket",       ic:"🛒", en:"Supermarkets",tr:"Marketler",   k:["market","markets","supermarket","grocery","groceries","bakkal","süpermarket"]},
  {tag:"tourism:hotel",          ic:"🛏️", en:"Hotels",      tr:"Oteller",     k:["hotel","hotels","stay","otel","konaklama"]},
  {tag:"amenity:toilets",        ic:"🚻", en:"Toilets",     tr:"Tuvaletler",  k:["toilet","toilets","wc","restroom","tuvalet"]},
  {tag:"amenity:police",         ic:"🚓", en:"Police",      tr:"Polis",       k:["police","polis","karakol"]},
  {tag:"amenity:fuel",           ic:"⛽", en:"Fuel",        tr:"Benzinlik",   k:["fuel","petrol","gas station","benzin","benzinlik","akaryakıt"]},
  {tag:"tourism:museum",         ic:"🖼️", en:"Museums",     tr:"Müzeler",     k:["museum","museums","müze","muze"]},
  {tag:"leisure:park",           ic:"🌳", en:"Parks",       tr:"Parklar",     k:["park","parks","garden","bahçe","yeşil alan"]},
  {tag:"amenity:place_of_worship",ic:"🕌",en:"Worship",     tr:"İbadet",      k:["mosque","mosques","cami","camii","church","kilise","synagogue"]},
  {tag:"amenity:pub",            ic:"🍺", en:"Bars",        tr:"Barlar",      k:["bar","bars","pub","pubs","meyhane"]},
];
const catLabel = c => (lang==="tr" && c.tr) ? c.tr : c.en;
/* a query is a category only when a whole word matches — "parkway" must not mean parks */
function matchCat(q){
  const f = foldQ(q).trim(); if(!f) return null;
  for(const c of POI_CATS) for(const w of c.k){ if(f === foldQ(w)) return c; }
  for(const c of POI_CATS) for(const w of c.k){
    const fw = foldQ(w);
    if(new RegExp("(^|\\s)" + fw.replace(/[.*+?^${}()|[\]\\]/g, m => "\\" + m) + "($|\\s)").test(f)) return c;
  }
  return null;
}

/* category lookup around a point. Photon reverse takes radius in KM and sorts by distance. */
const POI_CACHE = new Map();
async function poiNear(lat, lng, tag, radiusKm, limit){
  /* V4.3: this sends a position (the person's own, for "near me") to Photon, so it waits for the person's yes, like the text
     search does. null is what callers already treat as "no answer"; the two assistant callers say why when the cause is the switch. */
  if(typeof onlineSearchPref !== 'undefined' && !onlineSearchPref) return null;
  const key = tag + "@" + lat.toFixed(3) + "," + lng.toFixed(3) + "/" + (radiusKm||2);
  if(POI_CACHE.has(key)) return POI_CACHE.get(key);
  const langP = /^(en|de|fr|it)$/.test(lang) ? "&lang=" + lang : "";
  const url = "https://photon.komoot.io/reverse?lat=" + lat + "&lon=" + lng +
              "&radius=" + (radiusKm||2) + "&limit=" + (limit||25) +
              "&osm_tag=" + encodeURIComponent(tag) + langP;
  const ctrl = new AbortController(); const timer = setTimeout(()=>ctrl.abort(), 6000);
  try{
    const r = await fetch(url, {signal:ctrl.signal}); clearTimeout(timer);
    if(!r.ok) throw 0;
    const gj = await r.json(); const out = [];
    for(const f of (gj.features||[])){
      const c = f.geometry && f.geometry.coordinates; if(!c) continue;
      const p = f.properties || {};
      if(!p.name) continue;                       // unnamed OSM nodes are useless in a list
      const la = +c[1], ln = +c[0];
      out.push({ name:p.name, lat:la, lng:ln, poiHit:true, tag:tag,
                 ctx:p.district || p.city || p.county || "",
                 m: metersBetween([lat,lng],[la,ln]) });
    }
    out.sort((a,b)=>a.m-b.m);
    POI_CACHE.set(key, out); return out;
  }catch(e){ clearTimeout(timer); return null; }   // null = lookup failed (offline/blocked)
}

/* nearest rail/ferry stops to a point, with the lines that serve each */
function nearestStops(lat, lng, count){
  const seen = new Map();
  for(const k in nodeMeta){
    const m = nodeMeta[k]; if(!m.name || m.kind==="bus") continue;
    const d = metersBetween([lat,lng],[m.lat,m.lng]);
    const f = fold(m.name); const cur = seen.get(f);
    if(!cur || d < cur.m) seen.set(f, {name:m.name, lat:m.lat, lng:m.lng, m:d});
  }
  const arr = [...seen.values()].sort((a,b)=>a.m-b.m).slice(0, count||3);
  arr.forEach(st=>{
    const refs = new Set();
    (nameNodes[fold(st.name)]||[]).forEach(k=>{ const m=nodeMeta[k]; if(m && m.ref) refs.add(m.ref); });
    st.refs = [...refs];
  });
  return arr;
}
function walkMin(m){ return Math.max(1, Math.round(m / WALK)); }

/* ---------------- the dropped pin ---------------- */
let pinMarker = null, pinPlace = null;
// Whether the map can be panned at all. A container that has not been laid out yet (a tab
// opened in the background, a phone rotating, a sheet covering the map) has size 0, and every
// Leaflet projection off it returns NaN — flyTo then throws "Invalid LatLng (NaN, NaN)".
function mapUsable(){
  try{ const s = map.getSize(); return !!s && s.x > 0 && s.y > 0; }catch(e){ return false; }
}
function dropPin(p, zoom){
  // Showing the pin is a courtesy; the ANSWER is the product. Nothing in here may throw, or a
  // map that simply has no size on screen would cost the user their reply.
  if(!p || !isFinite(p.lat) || !isFinite(p.lng)) return;
  try{
  if(pinMarker){ const old = pinMarker; pinMarker = null; map.removeLayer(old); }
  pinPlace = p;
  const mk = pinMarker = L.marker([p.lat,p.lng], {icon:L.divIcon({className:"pin-ic",
      html:'<div class="pin-d"></div>', iconSize:[15,15], iconAnchor:[7,14]}), zIndexOffset:900}).addTo(map);
  /* V4.8.1: the pin belongs to its pop-up. It used to stay on the map for good (only another pin replaced it), so the only way to
     clear it was to reload the app. Now it goes when its pop-up closes (a tap elsewhere on the map, the pop-up's ×, Escape), with
     Back (21-history.js) and with the search box's ✕. Checked a moment later, so a pop-up Leaflet closes and opens again in the
     same moment keeps its pin. */
  mk.on('popupclose', () => setTimeout(() => { if(pinMarker === mk && !mk.isPopupOpen()) removePin(); }, 0));
  try{ navReconcile(); }catch(e){}
  const near = nearestStops(p.lat, p.lng, 2);
  const stopTxt = near.length
    ? near.map(st=>svgEsc(st.name) + " · " + walkMin(st.m) + " min" +
        (st.refs.length ? " (" + st.refs.slice(0,3).map(svgEsc).join(", ") + ")" : "")).join("<br>")
    : "—";
  /* a function, not a fixed string: Leaflet draws it again each time the pop-up opens, so Save shows the place's state NOW (a fixed
     string said "Save" again after saving, and a tap then removed the place) and a dropped pin shows the name it was given */
  pinMarker.bindPopup(() =>
    '<div class="pin-pop"><b>' + svgEsc(p.name) + '</b>' +
    (p.type ? '<div class="pin-type">' + svgEsc((p.ic ? p.ic + " " : "") + p.type + (p.tr ? " · " + p.tr : "")) + '</div>' : "") +
    '<div class="sub">' + (p.ctx ? svgEsc(p.ctx) + " · " : "") + svgEsc(t("aiStops")) + ": <br>" + stopTxt + '</div>' +
    '<div class="pin-acts">' +
      '<button data-pin="O">' + svgEsc(t("routeFrom")) + '</button>' +
      '<button data-pin="D">' + svgEsc(t("routeTo")) + '</button>' +
      '<button data-pin="N">' + svgEsc(t("nearHere")) + '</button>' +
      (favIsSaved(p) ? '<button data-pin="S" class="fav-on">★ ' + svgEsc(t("favSaved")) + '</button>'
                     : '<button data-pin="S">☆ ' + svgEsc(t("favSave")) + '</button>') +
    '</div></div>', {maxWidth:250, className:'attr-pop'});   // the app's themed pop-up: Leaflet's own is white, with the app's light text on it in dark mode
  if(mapUsable()){
    pinMarker.openPopup();
    map.flyTo([p.lat,p.lng], zoom || Math.max(map.getZoom(), 14), {duration:.7});
  }
  }catch(e){ /* pin is cosmetic — never let it break the answer */ }
}
/* take the place pin off the map (its pop-up closed, Back, the search box's ✕); a pin that is already gone is fine */
function removePin(){
  const m = pinMarker;
  pinMarker = null; pinPlace = null;
  if(m){ try{ map.removeLayer(m); }catch(e){} }
  try{ navReconcile(); }catch(e){}
}
/* Attraction chips are rebuilt as innerHTML all over the app and used to carry inline
   onclick handlers. A strict Content-Security-Policy forbids those, so they are delegated. */
document.addEventListener("click", e => {
  const el = e.target.closest && e.target.closest("[data-attr-go]");
  if (!el) return;
  const i = +el.getAttribute("data-attr-go");
  if (Number.isFinite(i)) goToAttraction(i);
});

/* popup buttons are re-created on every open, so delegate from the map container */
document.addEventListener("click", e=>{
  const b = e.target.closest && e.target.closest("[data-pin]"); if(!b || !pinPlace) return;
  const mode = b.getAttribute("data-pin");
  if(mode === "N"){ aiOpen(); aiAsk((lang==="tr"?"yakında ne var ":"what is nearby ") + pinPlace.name, true); return; }
  if(mode === "S"){ favToggle(pinPlace); return; }   // favourites (22e): saved on this device only
  setPoint(mode, {name:pinPlace.name, lat:pinPlace.lat, lng:pinPlace.lng});
  setTab("active");
  map.closePopup();
});

/* ================================ omni search ================================ */
/* The search box. It looks, in order, in: this map's own stops, stations and curated landmarks; the OFFLINE places file
   (06b-gazetteer.js — streets, areas, food, health, shops, worship…), which answers on the device with no network; and
   only when both come up short, the network. Results show what a thing IS and where, with the matched part of the name
   marked, and the nearest first among equals. */
(function(){
  const wrap = document.getElementById("omni"), inp = document.getElementById("omniIn"),
        res  = document.getElementById("omniRes"), xb  = document.getElementById("omniX");
  if(!wrap || !inp || !res) return;
  let seq = 0, lastRows = [], selIdx = -1, results = [], shown = 8, lastQ = "";

  /* what a category chip means in the offline file's own types */
  const CAT_TYPES = {
    "amenity:restaurant":["restaurant","fast_food"], "amenity:cafe":["cafe"], "amenity:hospital":["hospital"],
    "amenity:pharmacy":["pharmacy"], "amenity:bank":["bank"], "shop:supermarket":["supermarket","mall"],
    "tourism:hotel":["hotel","lodging"], "amenity:police":["police"], "amenity:fuel":["fuel"],
    "tourism:museum":["museum","gallery"], "leisure:park":["park","garden"],
    "amenity:place_of_worship":["mosque","church","synagogue","worship"], "amenity:pub":["bar"]
  };
  const SIGHT_TYPES = { attraction:1, museum:1, historic:1, viewpoint:1, tower:1, square:1, mosque:1, gallery:1 };
  const ZOOM_FOR = { district:13, place:13, hood:14, airport:14, street:16, park:16, square:16, attraction:16, historic:16, museum:16 };

  /* ---- recent searches: kept on the device, shown when the box is empty ---- */
  const RECENT_KEY = "irn_recent";
  function recent(){ try{ const a = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); return Array.isArray(a) ? a : []; }catch(e){ return []; } }
  function remember(p){
    if(!p || !isFinite(p.lat) || !isFinite(p.lng)) return;
    try{
      const keep = recent().filter(r => !(r.name === p.name && Math.abs(r.lat - p.lat) < 0.0005 && Math.abs(r.lng - p.lng) < 0.0005));
      keep.unshift({ name:p.name, lat:p.lat, lng:p.lng, ctx:p.ctx || "", ic:p.ic || "", type:p.type || "", typeKey:p.typeKey || "" });
      localStorage.setItem(RECENT_KEY, JSON.stringify(keep.slice(0, 8)));
    }catch(e){ /* a full or blocked store only costs the shortcut */ }
  }

  /* ---- the matched part of a name, marked. Turkish letters match their plain forms, as the search itself does ---- */
  const LAT_CLS = { i:"[iıİI]", s:"[sşŞS]", g:"[gğĞG]", u:"[uüÜU]", o:"[oöÖO]", c:"[cçÇC]", a:"[aâÂA]" };
  function hl(name, q){
    const toks = gazFold(q).split(" ").filter(w => w.length >= 2 && /^[a-z0-9]+$/.test(w));
    if(!toks.length || /[؀-ۿ]/.test(name)) return svgEsc(name);
    const pat = toks.map(w => w.split("").map(ch => LAT_CLS[ch] || ch).join("")).join("|");
    const re = new RegExp("(^|[^A-Za-zÀ-ÿĞğİıŞş0-9])(" + pat + ")", "gi");
    let out = "", last = 0, m;
    while((m = re.exec(name))){
      const s = m.index + m[1].length;
      out += svgEsc(name.slice(last, s)) + "<b>" + svgEsc(m[2]) + "</b>"; last = s + m[2].length;
      if(re.lastIndex === m.index) re.lastIndex++;
    }
    return out + svgEsc(name.slice(last));
  }
  function dist(m){
    if(!isFinite(m) || m < 0) return "";
    if(m < 950) return unitSystem === "imperial" ? Math.round(m * 3.281 / 10) * 10 + " ft" : Math.round(m / 10) * 10 + " m";
    return distStr(m / 1000);
  }
  const rowH = (ic, nmHTML, sb, d) =>
    '<div class="omni-row" role="option"><span class="omni-ico">' + ic + '</span>' +
    '<span class="omni-tx"><span class="omni-nm">' + nmHTML + '</span>' +
    (sb ? '<span class="omni-sb">' + svgEsc(sb) + '</span>' : "") + '</span>' +
    (d ? '<span class="omni-d">' + svgEsc(d) + '</span>' : "") + '</div>';
  function stopRow(p, org){
    const ic = p.poi ? (ATTR_CAT[p.cat] || "📍") : (p.bus ? "🚌" : "🚇");
    return rowH(ic, hl(p.name, lastQ), p.ref || "", org ? dist(metersBetween([org.lat, org.lng], [p.lat, p.lng])) : "");
  }
  /* A line looked up by its name (V4.6): "M2", "34G", "T1", "KM". It comes first, with the line's colour and a coloured pill when
     it has a notice, and opens the line itself. Only an exact name, or the start of one from two characters on, so a word
     typed for a place does not fill the list with lines. */
  const lineKey = s => fold(String(s || '')).replace(/[\s\-–]/g, '');
  function searchLines(q){
    const k = lineKey(q); if(!k || k.length > 8) return [];
    const exact = [], start = [];
    const take = (ref, row) => { const r = lineKey(ref); if(r === k) exact.push(row); else if(k.length >= 2 && r.indexOf(k) === 0) start.push(row); };
    NETWORK.forEach(l => {
      if(!l.ref || l.partOf || l.scope === 'intercity' || !isLive(l)) return;
      const mode = l.kind === 'ferry' ? 'ferry' : '';
      take(l.ref, { lineRef:l.ref, bus:false, col:l.color || colorForLine(l.ref), name:l.official || (LINE_META[l.ref] || {}).official || l.ref, sb:kindLabel(l.kind), notices:lineNotices(l.ref, mode) });
    });
    if(HAS.bus) BUS_DIR.forEach(d => {
      if(!d.ref) return;
      take(d.ref, { lineRef:String(d.ref), bus:true, col:BUS_COLOR, name:(d.from || '') + ' ↔ ' + (d.to || ''), sb:t('omniBusLine'), notices:lineNotices(String(d.ref), 'bus') });
    });
    const seen = new Set();
    return exact.concat(start).filter(r => { const key = (r.bus ? 'b:' : 'r:') + r.lineRef; if(seen.has(key)) return false; seen.add(key); return true; }).slice(0, 4);
  }
  function lineRow(p){
    return '<div class="omni-row omni-lrow" role="option"><span class="omni-ico"><span class="omni-line" style="background:' + p.col + ';color:' + inkOn(p.col) + '">' + svgEsc(p.lineRef) + '</span></span>' +
      '<span class="omni-tx"><span class="omni-nm">' + svgEsc(p.name) + '</span><span class="omni-sb">' + svgEsc(p.sb) + '</span></span>' +
      noticePillHTML(p.notices) + '</div>';
  }
  function placeRow(p){
    return rowH(p.ic || "📍", hl(p.name, lastQ), [p.tr, p.type, p.ctx].filter(Boolean).join(" · "), p.m != null ? dist(p.m) : "");
  }
  function chips(){
    const pick = [0,2,3,1,6,4];   // food, hospital, pharmacy, café, market, ATM
    return '<div class="omni-chips">' + pick.map(i=>{ const c = POI_CATS[i];
      return '<button class="omni-chip" data-cat="' + c.tag + '">' + c.ic + " " + svgEsc(catLabel(c)) + '</button>';
    }).join("") + '</div>';
  }
  /* the results list drops straight over the left rail, so the rail steps aside while it is
     open — otherwise the buttons paint on top of the list and swallow its clicks */
  function open(){ aiShut();                       // both live in the left column — one at a time
    wrap.classList.add("open"); document.body.classList.add("omni-open");
    inp.setAttribute("aria-expanded","true"); }
  function shut(){ wrap.classList.remove("open"); document.body.classList.remove("omni-open");
    inp.setAttribute("aria-expanded","false"); selIdx=-1; }

  function paint(html){ res.innerHTML = html; open();
    lastRows = [...res.querySelectorAll(".omni-row")]; selIdx = -1; }
  /* draw sections [{ h, items, row }] and keep `results` in step with the rows, so a click finds its place */
  function render(sections, tail){
    results = []; let html = "";
    sections.forEach(s => {
      if(!s.items.length) return;
      html += '<div class="omni-h">' + svgEsc(s.h) + '</div>' + s.items.map(p => { results.push(p); return s.row(p); }).join("");
      if(s.more) html += '<button class="omni-more" data-more="1">' + svgEsc(t("omniMore")) + ' (' + s.more + ')</button>';
    });
    paint(html + (tail || ""));
  }

  function home(){
    results = []; const rec = recent();
    let html = "";
    if(rec.length){
      html += '<div class="omni-h">' + svgEsc(t("omniRecent")) + '</div>' + rec.map(p => { results.push(p); return rowH(p.ic || "📍", svgEsc(p.name), [p.type, p.ctx].filter(Boolean).join(" · "), ""); }).join("");
    }
    paint(chips() + html + (rec.length ? "" : '<div class="omni-note">' + svgEsc(t("omniHint") || t("omniNone")) + "</div>"));
  }

  async function runCat(cat){
    const my = ++seq, c0 = map.getCenter(), types = CAT_TYPES[cat.tag];
    paint('<div class="omni-h">' + svgEsc(catLabel(cat)) + '</div><div class="omni-note">' + svgEsc(t("omniLook")) + "</div>");
    if(types){
      await gazWhen(1500);
      if(my !== seq) return;
      const near = gazNearby(types, c0.lat, c0.lng, 25);
      if(near){
        if(!near.length){ paint('<div class="omni-note">' + svgEsc(t("omniNone")) + "</div>"); return; }
        render([{ h:cat.ic + " " + catLabel(cat), items:near, row:placeRow }]);
        return;
      }
    }
    // no offline file for this city (or no mapping for this category): the live lookup, if the user allows it
    if(!onlineSearchPref){ paint('<div class="omni-note">' + svgEsc(t("omniOff")) + "</div>"); return; }
    const hits = await poiNear(c0.lat, c0.lng, cat.tag, 3, 25);
    if(my !== seq) return;
    if(hits === null){ paint('<div class="omni-note">' + svgEsc(t("aiOffline")) + "</div>"); return; }
    if(!hits.length){ paint('<div class="omni-note">' + svgEsc(t("omniNone")) + "</div>"); return; }
    results = hits.slice(0,25);
    paint('<div class="omni-h">' + cat.ic + " " + svgEsc(catLabel(cat)) + '</div>' +
      results.map(p=>rowH(cat.ic, svgEsc(p.name), p.ctx, distStr(p.m/1000))).join(""));
  }

  async function run(q){
    const my = ++seq; lastQ = q;
    if(!q.trim()){ home(); return; }
    gazLoad();                                             // the moment someone searches, if it is not already on its way
    if(!GAZ.G && GAZ.state !== "none"){
      paint('<div class="omni-note">' + svgEsc(t("omniLoading")) + "</div>");
      await gazWhen(2000);
      if(my !== seq) return;
    }
    // no offline file at all (another city, or offline with nothing stored): a category word still works, over the network
    const cat = !GAZ.G ? matchCat(q) : null;
    if(cat){ await runCat(cat); return; }

    const org = searchOrigin();
    const stops = searchPlaces(q);
    const rail = stops.filter(p => !p.bus && !p.poi).slice(0, 3), lm = stops.filter(p => p.poi).slice(0, 3), bus = stops.filter(p => p.bus).slice(0, 3);
    // a curated landmark and the places file's entry for it are one place: keep the curated one (it has the English name)
    const gz = gazFind(q, 60).filter(g => !(SIGHT_TYPES[g.typeKey] && lm.some(l => metersBetween([l.lat, l.lng], [g.lat, g.lng]) < 150)));
    const top = rail.concat(lm), more = Math.max(0, gz.length - shown);
    const lines = searchLines(q);
    const sections = [
      { h:t("omniLines"),  items:lines,              row:lineRow },
      { h:t("omniStops"),  items:top,                row:p => stopRow(p, org) },
      { h:t("omniPlaces"), items:gz.slice(0, shown), row:placeRow, more:more },
      { h:t("omniBus"),    items:bus,                row:p => stopRow(p, org) }
    ];
    if(lines.length + top.length + gz.length + bus.length) render(sections);
    else paint('<div class="omni-note">' + svgEsc(onlineSearchPref && foldQ(q).length >= 3 ? t("omniLook") : t("omniNone")) + "</div>");

    // the network only tops up a thin answer
    if(!gazThin(top.length + gz.length, q) || foldQ(q).length < 3) return;
    const on = (await photonSearch(q)).filter(g => !gz.some(z => foldQ(z.name) === foldQ(g.name)) && !top.some(l => fold(l.name) === fold(g.name)));
    if(my !== seq) return;
    if(!on.length){ if(!lines.length && !top.length && !gz.length && !bus.length) paint('<div class="omni-note">' + svgEsc(onlineSearchPref ? t("omniNone") : t("omniOff")) + "</div>"); return; }
    sections.push({ h:t("omniOnline"), items:on.slice(0, 8), row:p => rowH("📍", hl(p.name, q), p.ctx || "", "") });
    render(sections);
  }

  let tmr = 0;
  inp.addEventListener("input", ()=>{
    const q = inp.value;
    wrap.classList.toggle("has-q", !!q);
    shown = 8;
    clearTimeout(tmr); tmr = setTimeout(()=>run(q), q.trim() ? (GAZ.G ? 60 : 200) : 0);
  });
  inp.addEventListener("focus", ()=>{ gazLoad(); if(!inp.value.trim()) run(""); else open(); });
  xb.addEventListener("click", ()=>{ removePin(); inp.value=""; wrap.classList.remove("has-q"); inp.focus(); run(""); });   // clearing the search clears its pin too (V4.8.1)

  res.addEventListener("click", e=>{
    const chip = e.target.closest(".omni-chip");
    if(chip){ const c = POI_CATS.find(x=>x.tag===chip.getAttribute("data-cat")); if(c){ inp.value = catLabel(c); wrap.classList.add("has-q"); runCat(c); } return; }
    if(e.target.closest(".omni-more")){ shown += 12; run(lastQ); return; }
    const r = e.target.closest(".omni-row"); if(!r) return;
    const i = [...res.querySelectorAll(".omni-row")].indexOf(r);
    const p = results[i]; if(!p) return;
    if(p.lineRef){                                   // a line: open it, with its notices at the top
      shut(); inp.blur();
      if(p.bus) openBusRoute(p.lineRef); else if(lineByRef[p.lineRef]) openLine(lineByRef[p.lineRef]);
      return;
    }
    remember(p);
    dropPin(p, ZOOM_FOR[p.typeKey]); shut(); inp.blur();
  });

  inp.addEventListener("keydown", e=>{
    if(e.key === "Escape"){ shut(); inp.blur(); return; }
    if(!lastRows.length) return;
    if(e.key === "ArrowDown" || e.key === "ArrowUp"){
      e.preventDefault();
      selIdx = (selIdx + (e.key==="ArrowDown"?1:-1) + lastRows.length) % lastRows.length;
      lastRows.forEach((r,i)=>r.classList.toggle("sel", i===selIdx));
      lastRows[selIdx].scrollIntoView({block:"nearest"});
    } else if(e.key === "Enter"){
      e.preventDefault();
      (lastRows[selIdx>=0?selIdx:0]||{click:()=>{}}).click();
    }
  });
  document.addEventListener("click", e=>{ if(!wrap.contains(e.target)) shut(); });
})();

/* ================================ assistant ================================ */
function aiOpen(){
  const om=document.getElementById("omni");       // the search list shares this column
  if(om) om.classList.remove("open");
  document.body.classList.remove("omni-open");
  document.body.classList.add("ai-open");
  const o=document.getElementById("aiOrb"); if(o){ o.classList.add("on"); o.setAttribute("aria-expanded","true"); }
  const i=document.getElementById("aiIn"); if(i) setTimeout(()=>i.focus(),60); }
function aiShut(){ document.body.classList.remove("ai-open");
  const o=document.getElementById("aiOrb"); if(o){ o.classList.remove("on"); o.setAttribute("aria-expanded","false"); } }
function aiSay(html, who){
  const log = document.getElementById("aiLog"); if(!log) return null;
  const d = document.createElement("div"); d.className = "ai-msg " + (who||"bot"); d.innerHTML = html;
  log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
}
let aiAsk = async function(){};
/* The transport tools are the deterministic engine's public surface — the brief's central rule
   is that the model calls them rather than doing transport arithmetic itself. They live inside
   the assistant's closure because that is where the question-answering loop is, but an API that
   nothing outside that closure can reach is not an API: it cannot be tested, and it cannot be
   reused by anything else that needs a computed answer. Published here by name. */
let _transportToolRunner = null;
function transportTool(name, args){
  if(!_transportToolRunner)
    return Promise.resolve({ error:"the assistant is not initialised on this page" });
  return _transportToolRunner(name, args || {});
}
(function(){
  const orb = document.getElementById("aiOrb"), pan = document.getElementById("aiPanel"),
        inp = document.getElementById("aiIn"), snd = document.getElementById("aiSend"),
        sug = document.getElementById("aiSug"), xb  = document.getElementById("aiX");
  if(!orb || !pan) return;
  let greeted = false;

  const SUGS = () => lang==="tr"
    ? ["Taksim’de yemek", "En yakın hastane", "Taksim Kadıköy", "Levent otobüs"]
    : ["Food near Taksim", "Nearest hospital", "Taksim to Kadıköy", "Buses at Levent"];
  function paintSugs(){ if(!sug) return;
    sug.innerHTML = SUGS().map(x=>'<button class="omni-chip">' + svgEsc(x) + "</button>").join(""); }

  orb.addEventListener("click", ()=>{
    if(document.body.classList.contains("ai-open")) return aiShut();
    aiOpen();
    if(!greeted){ greeted = true; aiSay(svgEsc(t("aiHello"))); paintSugs(); }
  });
  if(xb) xb.addEventListener("click", aiShut);
  if(sug) sug.addEventListener("click", e=>{ const b=e.target.closest("button"); if(b) ask(b.textContent); });
  if(snd) snd.addEventListener("click", ()=>ask(inp.value));
  if(inp) inp.addEventListener("keydown", e=>{ if(e.key==="Enter") ask(inp.value); });

  /* resolve a phrase to a real point: our own stops first, then the geocoder */
  async function resolve(txt){
    if(!txt || !txt.trim()) return null;
    const f = foldQ(txt);
    if(/^(here|me|my location|burada|buradan|yakinimda|yakınımda|benim konumum)$/.test(f)){
      if(geoPos) return {name: lang==="tr"?"Konumunuz":"Your location", lat:geoPos.lat, lng:geoPos.lng};
      const c = map.getCenter(); return {name: lang==="tr"?"Harita merkezi":"Map centre", lat:c.lat, lng:c.lng};
    }
    const loc = searchPlaces(txt)[0];
    if(loc) return {name:loc.name, lat:loc.lat, lng:loc.lng};
    const g = await geocode(txt);
    return (g && g[0]) ? {name:g[0].name, lat:g[0].lat, lng:g[0].lng, ctx:g[0].ctx} : null;
  }
  const hitRow = p => '<div class="ai-hit" data-lat="' + p.lat + '" data-lng="' + p.lng +
    '" data-nm="' + attrEsc(p.name) + '"><span class="n">' + svgEsc(p.name) + '</span>' +
    '<span class="d">' + (p.m!=null ? distStr(p.m/1000) : "") + "</span></div>";

  async function ask(raw){
    const q = (raw||"").trim(); if(!q) return;
    if(inp) inp.value = "";
    aiSay(svgEsc(q), "me");
    orb.classList.add("busy");
    try{ await answer(q); }
    catch(e){ aiSay(svgEsc(t("aiNoIdea"))); }
    orb.classList.remove("busy");
  }
  aiAsk = ask;

  /* ===== optional LLM layer =============================================================
     With a key in Settings the question goes to Claude — but Claude may only speak through
     the tools below, every one of which returns data this app already holds or fetches from
     OpenStreetMap. It therefore cannot invent a place, a fare, a line or a journey time; the
     worst it can do is fail, and failure falls through to the local parser. ===== */
  const AI_MODEL = "claude-sonnet-5";
  // İstanbul weekday/Saturday/Sunday — bus timetables are published per day type
  function istDayType(){
    const d = new Date(new Date().toLocaleString("en-US", { timeZone:"Europe/Istanbul" }));
    const n = d.getDay();
    return n === 0 ? "sun" : n === 6 ? "sat" : "wd";
  }
  /* Everything the app knows about one line. Buses carry a REAL operator timetable
     (first/last/headway per day type, from GTFS), so "when is the last one today" is exact.
     Rail publishes an operating-hours window rather than a per-station timetable, so that is
     what is returned — labelled as such, so the model does not present it as a departure. */
  function lineFacts(ref){
    const ln = lineByRef[ref], out = { ref };
    if(ln){
      const st = ln.stations || ln.stops || [];
      out.name = ln.name || ""; out.mode = kindLabel(ln.kind) || ln.kind;
      out.from = st[0] && st[0].name; out.to = st[st.length-1] && st[st.length-1].name;
      out.stations = st.length;
      const tm = lineTiming(ref);
      out.service_hours = tm.hours; out.frequency = tm.freq;
      out.hours_note = "published operating window for the line, not a per-station timetable";
      /* A funicular runs as a counterbalanced pair, which is why its wait is a cycle rather
         than a queue of vehicles — worth being able to explain when someone asks how it works
         or why two cars appear to move against each other on the map. */
      if(ln.kind === 'funicular' && ln.paired !== false)
        out.vehicles = "two counterbalanced cars on one rope: as one climbs the other descends, and they meet in the middle";
      const c = lineClosedAt(ref, nowIstanbulMin());
      out.running_now = !c;
      if(c) out.not_running_because = c.why === "susp" ? "suspended by a service alert"
                                                       : "outside service hours " + c.hours;
    }
    const bs = BUS_SCHED[ref];
    if(bs && bs.length){
      const dt = istDayType();
      out.is_bus = true;
      out.day_type = dt === "wd" ? "weekday" : dt === "sat" ? "Saturday" : "Sunday";
      out.today = bs.map(d => ({ towards:d.head, first:d[dt] && d[dt].first, last:d[dt] && d[dt].last,
                                 every_minutes:d[dt] && d[dt].hw, departures:d[dt] && d[dt].n }))
                    .filter(x => x.first || x.last);
      out.timetable_source = "operator timetable (exact)";
      if(!ln){ const bd = BUS_DIR.find(x => x.ref === ref);
               if(bd){ out.from = bd.from; out.to = bd.to; out.operator = bd.op || BUS_OPERATOR; } }
    }
    const al = activeDisruptions().filter(x => x.ref === ref);
    if(al.length) out.alerts = al.map(a => ({ severity:a.severity, title:a.title,
                                              detail:a.message, until:a.until || null }));
    if(!ln && !out.is_bus) return { ref, found:false };
    return out;
  }
  const AI_TOOLS = [
    { name:"search_place", description:"Resolve a place, landmark, street or district in this city to coordinates. Use this before tools that need a location.",
      input_schema:{ type:"object", properties:{ query:{type:"string"} }, required:["query"] } },
    { name:"find_nearby", description:"Real places of a category near a location, nearest first. category must be one of: food, cafe, hospital, pharmacy, atm, bank, market, hotel, toilets, police, fuel, museum, park, worship, bar.",
      input_schema:{ type:"object", properties:{ category:{type:"string"}, place:{type:"string", description:"omit to use the map centre or the user location"} }, required:["category"] } },
    { name:"nearest_stops", description:"Nearest transit stops to a place, with the lines serving each and the walk in minutes.",
      input_schema:{ type:"object", properties:{ place:{type:"string"} }, required:["place"] } },
    { name:"plan_route", description:"Plan a journey between two places and draw it on the map. Returns clock times, travel and waiting minutes, transfers, and PER LEG: where each departure time came from (a published timetable, an operator frequency, or an assumption), whether the change onto it is comfortable or tight, and how many minutes there are to spare. Use depart_at or arrive_by for a specific time; omit both for now.",
      input_schema:{ type:"object", properties:{ from:{type:"string"}, to:{type:"string"},
        depart_at:{type:"string", description:"HH:MM, 24-hour, in this city's local time"},
        arrive_by:{type:"string", description:"HH:MM, 24-hour — the journey is planned backwards from it"} }, required:["from","to"] } },
    { name:"next_departures", description:"When the next vehicle on a line leaves, and how well that is known. Where the operator publishes a timetable for that stop this gives the actual clock times; otherwise it gives the expected wait for the line's published frequency and says so. Also reports a line that is shut or has finished for the day.",
      input_schema:{ type:"object", properties:{ line:{type:"string"},
        place:{type:"string", description:"the station or stop; omit for the line in general"} }, required:["line"] } },
    { name:"check_transfer", description:"Whether a change between two lines at a station actually works: the measured walk, the interchange buffer, when you can be on the platform, the next departure, and the minutes to spare. Verdicts are safe, ok, tight, risky, infeasible — or 'frequency' when the onward line publishes no timetable, in which case there is no specific departure to catch or miss.",
      input_schema:{ type:"object", properties:{ from_line:{type:"string"}, to_line:{type:"string"},
        station:{type:"string"}, arriving_at:{type:"string", description:"HH:MM; omit for now"} },
        required:["from_line","to_line","station"] } },
    { name:"what_if_later", description:"Re-time the journey already planned, leaving a given number of minutes later or earlier (use a negative number for earlier). Returns the new departure and arrival and how much later you would actually arrive — which is often not the same as the delay, because the waits fall differently.",
      input_schema:{ type:"object", properties:{ minutes_later:{type:"number"} }, required:["minutes_later"] } },
    { name:"bus_routes_at", description:"Bus routes serving a stop.",
      input_schema:{ type:"object", properties:{ place:{type:"string"} }, required:["place"] } },
    { name:"fare_info", description:"Current published fares for this city.",
      input_schema:{ type:"object", properties:{} } },
    { name:"line_info", description:"Everything known about one line by its ref (M2, T1, Marmaray, 500T, …): route, number of stations, operating hours, frequency, whether it is running right now, any service alert, and for buses the EXACT first and last departure today with the interval. Use this for questions like \"when is the last ride today\".",
      input_schema:{ type:"object", properties:{ ref:{type:"string"} }, required:["ref"] } },
    { name:"list_lines", description:"Every line in this city with its ref, mode and end points. Use it to find a line when the user describes it instead of naming it, or to answer \"which lines are there\".",
      input_schema:{ type:"object", properties:{ mode:{type:"string", description:"optional filter: metro, tram, ferry, funicular, cable, marmaray, suburban, metrobus, bus"} } } },
    { name:"station_info", description:"A station: which lines serve it, whether it is an interchange, step-free access, lifts and escalators where known.",
      input_schema:{ type:"object", properties:{ name:{type:"string"} }, required:["name"] } },
    { name:"service_alerts", description:"Current service disruptions, closures and suspensions for this city.",
      input_schema:{ type:"object", properties:{} } },
    { name:"city_info", description:"Which city is loaded, what modes it has, how big the network is, and the CURRENT local date and time in that city. Call this whenever the question involves today, now, or the time.",
      input_schema:{ type:"object", properties:{} } },
    { name:"transit_facts", description:"Official facts about the transport system itself, each with its source: a line's length, stations, trains, opening dates and history, daily riders, end-to-end time, operating hours and interchanges; the province's totals such as km of rail; lines being built with their contract values. Also what TurkMaps' own map shows, labelled as such.",
      input_schema:{ type:"object", properties:{ subject:{ type:"string", description:"a line ref (M2, Marmaray, T1), 'network' for the province's totals, or 'projects' for lines being built" } }, required:["subject"] } }
  ];
  /* Find a line ref inside a free-text question. Token-based rather than substring, so "29"
     cannot match inside "129"; two-token joins are tried first so "500 T" finds 500T. */
  function findRef(q){
    const toks = String(q || "").toUpperCase().match(/[A-ZÇĞİıÖŞÜ0-9]+/g) || [];
    const set = new Map();
    NETWORK.forEach(l => set.set(String(l.ref).toUpperCase(), String(l.ref)));
    BUS_DIR.forEach(b => set.set(String(b.ref).toUpperCase(), String(b.ref)));
    for(let i = 0; i < toks.length - 1; i++){
      const j = toks[i] + toks[i+1]; if(set.has(j)) return set.get(j);
    }
    for(const tk of toks) if(set.has(tk)) return set.get(tk);
    return null;
  }
  /* First/last service for one line, from the SAME lineFacts the AI tool uses — so this
     answer needs no key and no network. Buses carry an exact operator timetable; rail only
     publishes an operating window, so the two are worded differently rather than blurred. */
  function lineTimesHTML(ref){
    const f = lineFacts(ref);
    if(f.found === false) return null;
    let h = "<b>" + svgEsc(ref) + "</b>" + (f.name ? " " + svgEsc(f.name) : "");
    if(f.from && f.to) h += '<span class="tt-est"> · ' + svgEsc(f.from) + " → " + svgEsc(f.to) + "</span>";
    if(f.today && f.today.length){
      h += "<br>" + svgEsc(t("lrToday").replace("{d}", f.day_type));
      f.today.forEach(d => {
        h += '<div class="ai-hit"><span class="n">→ ' + svgEsc(d.towards || "") + "</span>" +
             '<span class="d">' + svgEsc((d.first || "?") + " – " + (d.last || "?")) + "</span></div>";
      });
      const hw = f.today[0] && f.today[0].every_minutes;
      if(hw) h += '<div class="tt-est" style="margin-top:4px">' + svgEsc(t("lrEvery").replace("{n}", hw)) + "</div>";
      h += '<div class="tt-est">' + svgEsc(t("lrExact")) + "</div>";
    } else if(f.service_hours){
      h += "<br>" + svgEsc(t("lrHours")) + " <b>" + svgEsc(f.service_hours) + "</b>" +
           (f.frequency ? '<span class="tt-est"> · ' + svgEsc(f.frequency) + "</span>" : "");
      h += '<div class="tt-est">' + svgEsc(t("lrWindow")) + "</div>";
    } else if(f.is_bus){
      h += "<br>" + svgEsc(t("lrNoTimes"));
    } else return null;
    if(f.running_now === false && f.not_running_because)
      h += '<div class="lr-warn">⚠ ' + svgEsc(f.not_running_because) + "</div>";
    (f.alerts || []).forEach(a => {
      h += '<div class="lr-warn">⚠ ' + svgEsc(a.title || "") + (a.until ? " · " + svgEsc(a.until) : "") + "</div>";
    });
    return h;
  }

  /* --- shared shapes for the transport tools -------------------------------------------
     Everything below returns COMPUTED values. The division the brief insists on is that the
     model understands the question and explains the answer, while every minute, wait, verdict
     and feasibility comes from the deterministic engine — so these helpers exist to make sure
     two tools describing the same journey cannot describe it differently. */

  // "M2", "m2", "500 T" → the ref this city actually uses, or null
  function normaliseRef(s){
    if(!s) return null;
    const want = String(s).toUpperCase().replace(/\s+/g,'');
    for(const l of NETWORK) if(String(l.ref).toUpperCase().replace(/\s+/g,'') === want) return l.ref;
    for(const b of BUS_DIR) if(String(b.ref).toUpperCase().replace(/\s+/g,'') === want) return b.ref;
    return findRef(String(s));
  }
  // "09:30" / "9:30" → minutes since midnight, or null
  function parseClock(s){
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
    if(!m) return null;
    const h = +m[1], mm = +m[2];
    return (mm < 60) ? h * 60 + mm : null;
  }
  function parseWhenArg(a){
    const dep = parseClock(a && a.depart_at), arr = parseClock(a && a.arrive_by);
    if(arr != null) return { mode:'arrive', min:arr };
    if(dep != null) return { mode:'depart', min:dep };
    return null;
  }
  /* One description of a planned journey, used by every tool that returns one. Each leg says
     where its time CAME FROM, so the model can tell "the 19:58" from "about every six minutes"
     instead of presenting both as facts of the same kind. */
  function planSummaryFor(it){
    const p = itinPlan(it, plannedStart(it));
    const legs = p.rows.filter(r => r.s.type === 'ride').map(r => {
      const leg = { line:r.s.ref, is_bus:!!r.s.bus, from:r.s.from, to:r.s.to, stops:r.s.stops,
                    board:fmtMinOfDay(r.board), alight:fmtMinOfDay(r.off),
                    wait_minutes:Math.round(r.wait),
                    departure_source: r.dep ? r.dep.source : null,
                    departure_is_exact: !!(r.dep && r.dep.exact),
                    run_time_from_timetable: !!r.arrivalExact };
      if(r.xfer) leg.change_onto_this = {
        verdict: r.xfer.verdict, walk_metres: r.xfer.walkM,
        buffer_minutes: Math.round(r.xfer.bufferMin),
        lines_at_interchange: r.xfer.lines,
        minutes_to_spare: r.xfer.slackMin != null ? Math.round(r.xfer.slackMin) : null,
        basis: "timetable and measured walk only; no delay history is published"
      };
      return leg;
    });
    const firstRide = p.rows.find(r => r.s.type === 'ride');
    return { depart:fmtMinOfDay(p.start), arrive:fmtMinOfDay(p.end),
             travel_minutes:Math.round(p.travelMin), waiting_minutes:Math.round(p.wait),
             transfers:it.transfers, lines:legs.map(l=>l.line),
             confidence:p.conf.level, legs_from_timetable:p.conf.exactLegs, legs_total:p.conf.legs,
             missed_connections:p.missedConnections,
             not_running_yet: (firstRide && firstRide.wait >= 60)
               ? { first_departure: fmtMinOfDay(firstRide.board), line: firstRide.s.ref } : undefined,
             legs };
  }

  // published so the tool surface can be called and tested from outside this closure
  _transportToolRunner = (name, a) => runAiTool(name, a);
  async function runAiTool(name, a){
    a = a || {};
    if(name === "search_place"){
      const amb = aiAirportAmbiguity(a.query, airportsList(CITY_ID, CITY.airports || [], AIRPORTS_TR, CITY.center));
      if(amb) return amb;                       // V6.1.1: "the airport" where there are two: ask which, never pick one
      const p = await resolve(a.query);
      if(!p) return { found:false };
      dropPin(p);
      return { found:true, name:p.name, lat:+p.lat.toFixed(5), lng:+p.lng.toFixed(5) };
    }
    if(name === "find_nearby"){
      const cat = matchCat(a.category) || POI_CATS[0];
      const anchor = await resolve(a.place || "here");
      if(!anchor) return { error:"could not resolve " + (a.place||"") };
      const hits = await poiNear(anchor.lat, anchor.lng, cat.tag, 3, 12);
      if(hits === null) return { error: onlineSearchPref ? "place lookup unavailable (offline)" : "the user has switched online look-ups off, so nearby places cannot be searched; tell them to turn them on in Settings > Search & privacy" };
      if(hits.length) dropPin(hits[0]);
      return { near:anchor.name, category:catLabel(cat),
               results:hits.slice(0,8).map(h=>({ name:h.name, metres:Math.round(h.m), area:h.ctx })) };
    }
    if(name === "nearest_stops"){
      const p = await resolve(a.place);
      if(!p) return { error:"could not resolve " + a.place };
      dropPin(p);
      return { place:p.name, stops:nearestStops(p.lat, p.lng, 4)
        .map(st=>({ name:st.name, lines:st.refs, walk_min:walkMin(st.m) })) };
    }
    if(name === "plan_route"){
      const o = await resolve(a.from), d = await resolve(a.to);
      if(!o || !d) return { error:"could not resolve " + (!o ? a.from : a.to) };
      // honour a requested departure or arrival, and move the panel's own controls with it
      const when = parseWhenArg(a);
      if(when) setPlanWhen(when.mode, when.min); else setPlanWhen('now', null);
      setPoint("O", o); setPoint("D", d); setTab("active");
      const btn = document.getElementById("route"); if(btn) btn.click();
      await new Promise(r=>setTimeout(r, 2600));
      if(!goCurrent) return { planned:false, note:"no route found between those points" };
      return Object.assign({ planned:true, from:o.name, to:d.name }, planSummaryFor(goCurrent.it));
    }
    if(name === "next_departures"){
      const ref = normaliseRef(a.line);
      if(!ref) return { error:"no line called " + a.line + " in this city" };
      const at = a.place ? await resolve(a.place) : null;
      if(a.place && !at) return { error:"could not resolve " + a.place };
      const isBus = !lineByRef[ref];
      /* Asked about a SPECIFIC stop, so fetch that stop's published timetable before answering.
         Elsewhere the engine answers instantly and upgrades later, because a map must not wait
         on the network — but here the question is precisely "when is the next one from here",
         and returning a frequency estimate while the exact times sit one request away would be
         answering a worse question than the one asked. */
      if(at && !isBus) await warmTimetables([{ ref, lat:at.lat, lng:at.lng }], 6000);
      const dep = departureInfo(ref, { afterMin: nowIstanbulMin(), bus: isBus,
                                       lat: at ? at.lat : null, lng: at ? at.lng : null });
      const out = { line:ref, at: at ? at.name : null, source: dep.source,
                    confidence: dep.confidence, is_exact: !!dep.exact };
      if(dep.reason === 'closed')
        return Object.assign(out, { running:false,
          why: dep.closed && dep.closed.why === 'susp' ? 'suspended by a service alert'
                                                       : 'outside operating hours',
          opens_at: dep.closed && dep.closed.opens || null });
      if(dep.reason === 'after_last') return Object.assign(out, { running:false, why:'last service has gone for today' });
      out.running = true;
      out.wait_minutes = dep.waitMin != null ? Math.round(dep.waitMin) : null;
      out.typical_interval_minutes = dep.headwayMin != null ? Math.round(dep.headwayMin) : null;
      if(dep.exact && dep.next != null) out.next_departure = fmtMinOfDay(dep.next);
      if(dep.times && dep.times.length){
        const t0 = nowIstanbulMin();
        out.following = dep.times.filter(v => v >= t0).slice(0, 4).map(fmtMinOfDay);
      }
      if(!dep.exact) out.note = "no timetable is published for this line here — the wait is the expected one for its frequency, not a specific departure";
      return out;
    }
    if(name === "check_transfer"){
      const fromRef = normaliseRef(a.from_line), toRef = normaliseRef(a.to_line);
      if(!fromRef || !toRef) return { error:"no line called " + (normaliseRef(a.from_line) ? a.to_line : a.from_line) };
      const st = await resolve(a.station);
      if(!st) return { error:"could not resolve " + a.station };
      const node = (ref) => {
        for(const k of (nameNodes[fold(st.name)] || [])){ const m = nodeMeta[k];
          if(m && m.ref === ref) return m; }
        return null;
      };
      const A = node(fromRef), B = node(toRef);
      if(!A || !B) return { error:(!A ? fromRef : toRef) + " does not serve " + st.name };
      /* Fetch this station's published times for the onward line before judging the change.
         Without it the answer depended on whether something else had happened to warm that
         station earlier in the session: the same question returned an exact verdict once and a
         frequency estimate the next time, which is worse than either answer on its own. */
      if(lineByRef[toRef]) await warmTimetables([{ ref:toRef, lat:B.lat, lng:B.lng }], 6000);
      const at = parseClock(a.arriving_at);
      const r = checkTransfer(at != null ? at : nowIstanbulMin(),
                              { lat:A.lat, lng:A.lng, name:st.name },
                              { lat:B.lat, lng:B.lng, ref:toRef, bus:!lineByRef[toRef], name:st.name },
                              { arrivalExact:false });
      /* A negative slack means the departure you would AIM for goes before you can reach the
         platform, and `departMin` is then the following one you actually catch. Reporting both
         as "next_departure" and "minutes_to_spare: -1" invited the reader to subtract one from
         the other, which is nonsense — they describe two different vehicles. Say which is which. */
      const short = (r.slackMin != null && r.slackMin < 0);
      const out = { station:st.name, from_line:fromRef, to_line:toRef,
               arriving_at: fmtMinOfDay(at != null ? at : nowIstanbulMin()),
               walk_metres: r.walkM, buffer_minutes: Math.round(r.bufferMin),
               lines_at_interchange: r.lines,
               on_platform_by: fmtMinOfDay(r.readyMin),
               next_departure: r.departMin != null ? fmtMinOfDay(r.departMin) : null,
               minutes_to_spare: short ? null : (r.slackMin != null ? Math.round(r.slackMin) : null),
               verdict: r.verdict, source: r.source,
               basis: "the published timetable and the measured walk only — no delay history is published for these lines" };
      if(r.verdict === 'frequency')
        out.note = "no timetable is published for " + toRef + " here, so there is no specific departure to catch or miss; expect about " +
                   (r.waitMin != null ? Math.round(r.waitMin) : '?') + " minutes";
      else if(short)
        out.note = "the departure you would aim for leaves about " + Math.abs(Math.round(r.slackMin)) +
                   " minute(s) before you could reach the platform, so next_departure is the FOLLOWING one" +
                   (r.arrivalExact ? "" : ". The arrival time is an estimate, so this is reported as a very tight change rather than a definite miss");
      return out;
    }
    if(name === "what_if_later"){
      if(!goCurrent) return { error:"plan a route first — there is nothing to shift" };
      const shift = Math.round(Number(a.minutes_later));
      if(!isFinite(shift)) return { error:"minutes_later must be a number" };
      const base = plannedStart(goCurrent.it);
      const before = itinPlan(goCurrent.it, base);
      const after  = itinPlan(goCurrent.it, base + shift);
      return { shifted_by_minutes: shift,
               before: { depart: fmtMinOfDay(before.start), arrive: fmtMinOfDay(before.end),
                         waiting_minutes: Math.round(before.wait) },
               after:  { depart: fmtMinOfDay(after.start),  arrive: fmtMinOfDay(after.end),
                         waiting_minutes: Math.round(after.wait) },
               arrives_later_by_minutes: Math.round(after.end - before.end),
               note: "the same route re-timed; leaving later can cost more or less than the delay itself, because the waits fall differently" };
    }
    if(name === "bus_routes_at"){
      const p = await resolve(a.place);
      if(!p) return { error:"could not resolve " + a.place };
      const refs = new Set();
      for(const k in nodeMeta){ const nm = nodeMeta[k];
        if(nm.kind !== "bus" || !nm.ref) continue;
        if(metersBetween([p.lat,p.lng],[nm.lat,nm.lng]) < 350) refs.add(nm.ref); }
      return { place:p.name, buses:[...refs].sort(trCmp) };
    }
    if(name === "fare_info"){
      if(!fareKnown()) return { card:"", per_boarding:null, currency:"TRY", transfers:[], note:fareNoneText() };
      return { card:CITY.card || "", per_boarding:FARE && FARE.base, currency:"TRY",
               transfers:(FARE && FARE.xfer) || [], note:t(FARE && FARE.noteKey || "fareNote") };
    }
    if(name === "line_info"){
      const want = String(a.ref || "").trim();
      if(!want) return { error:"no ref given" };
      // tolerate case and spacing: "marmaray" → "Marmaray", "500 t" → "500T"
      const all = NETWORK.map(l => l.ref).concat(BUS_DIR.map(b => b.ref));
      const hit = all.find(r => String(r).toLowerCase() === want.toLowerCase()) ||
                  all.find(r => String(r).toLowerCase().replace(/\s+/g,"") === want.toLowerCase().replace(/\s+/g,""));
      if(!hit) return { found:false, ref:want, hint:"call list_lines to see the refs this city uses" };
      return lineFacts(hit);
    }
    if(name === "list_lines"){
      const want = (a.mode || "").toLowerCase();
      const rail = NETWORK.filter(l => !want || (l.kind||"").toLowerCase().includes(want) ||
                                       (kindLabel(l.kind)||"").toLowerCase().includes(want))
        .map(l => { const st = l.stations || l.stops || [];
                    return { ref:l.ref, mode:kindLabel(l.kind)||l.kind,
                             from:st[0] && st[0].name, to:st[st.length-1] && st[st.length-1].name }; });
      const out = { lines:rail };
      if(!want || want === "bus"){
        out.bus_lines = BUS_DIR.length;
        out.bus_sample = BUS_DIR.slice(0, 40).map(b => b.ref);
        if(BUS_DIR.length > 40) out.bus_note = "only the first 40 refs are listed; ask bus_routes_at for a place, or line_info for one ref";
      }
      return out;
    }
    if(name === "station_info"){
      const f = fold(String(a.name || ""));
      let keys = nameNodes[f];
      if(!keys){ const p = searchPlaces(a.name)[0]; if(p) keys = nameNodes[fold(p.name)]; }
      if(!keys || !keys.length) return { found:false, name:a.name };
      const m0 = nodeMeta[keys[0]];
      const refs = [...new Set(keys.map(k => nodeMeta[k] && nodeMeta[k].ref).filter(Boolean))];
      const acc = accFor(m0.name);
      return { found:true, name:m0.name, lines:refs, interchange:refs.length > 1,
               lat:+m0.lat.toFixed(5), lng:+m0.lng.toFixed(5),
               step_free: acc ? acc.stepFree : null,
               lifts: acc?.elevators ?? null, escalators: acc?.escalators ?? null,
               district: acc?.district ?? null,
               accessibility_known: !!acc };
    }
    if(name === "service_alerts"){
      /* Bus notices come in their dozens (a bad day has a hundred) and would swamp the model's context, so a
         general question gets rail and ferry notices plus a count of the bus ones; asking about a BUS LINE is
         what returns that line's own notices (see line_info). */
      const all = activeDisruptions(), live = all.filter(d => d.mode !== 'bus');
      return { count:live.length, bus_notices:all.length - live.length,
               alerts:live.map(d => ({ line:d.ref, scope:d.scope, severity:d.severity,
                 title:d.title, detail:d.message, until:d.until || null })) };
    }
    if(name === "transit_facts"){              // V6.1.1: official facts (transit-facts.json), loaded on first use
      const doc = await aiFactsDoc();
      if(!doc) return { error:"the fact sheet could not be loaded (offline?)" };
      const map = { rail_lines:NETWORK.length, stations:stationList.length,
        lines:NETWORK.map(l => { const st = l.stations || l.stops || [];
          return { ref:l.ref, stations:st.length, from:st[0] && st[0].name, to:st[st.length-1] && st[st.length-1].name }; }) };
      return aiFactsFor(doc, CITY_ID, a.subject, map);
    }
    if(name === "city_info"){
      const now = new Date();
      const local = now.toLocaleString("en-GB", { timeZone:"Europe/Istanbul", weekday:"long",
                      year:"numeric", month:"long", day:"numeric", hour:"2-digit", minute:"2-digit" });
      const dt = istDayType();
      return { city:CITY.label || CITY.name, local_datetime:local,
               day_type: dt === "wd" ? "weekday" : dt === "sat" ? "Saturday" : "Sunday",
               rail_lines:NETWORK.length, stations:stationList.length,
               bus_lines:BUS_DIR.length, bus_timetables:Object.keys(BUS_SCHED).length > 0,
               modes:[...new Set(NETWORK.map(l => kindLabel(l.kind) || l.kind))],
               fare_card:CITY.card || null };
    }
    return { error:"unknown tool" };
  }
  async function aiLLM(question){
    const key = aiKey(); if(!key) return null;
    const sys = [
      "You are the assistant inside a live public-transport map of " + (CITY.label||CITY.name||"this city") + ".",
      "Answer the user's question directly and helpfully — including follow-ups, comparisons and",
      "practical advice. Do not refuse a question just because it is phrased unusually.",
      "",
      "The one hard rule is sourcing. Any concrete fact about this city's transport — a line, a stop,",
      "a place, a fare, a departure, a duration, a service alert — must come from a tool call. Never",
      "state one from memory or guess it, and never round a tool's number into a different one.",
      "If a tool returns nothing, say plainly that you could not find it and suggest what would help.",
      "",
      "You do not do transport arithmetic. Never add a walk to a departure, work out whether a change",
      "can be made, convert a frequency into a waiting time, or shift a journey to a different hour in",
      "your head — call plan_route, next_departures, check_transfer or what_if_later and read out what",
      "comes back. The engine knows which lines publish real timetables and which only publish a",
      "frequency; you cannot tell from a line's name, and guessing produces a confident answer that",
      "happens to be wrong.",
      "",
      "Carry that distinction into your wording. When a leg says departure_is_exact, name the departure:",
      "\"the 19:58\". When it does not, say what it is — \"about every six minutes, so roughly three",
      "minutes' wait\" — and never dress an expectation up as a specific vehicle. A change with a",
      "verdict of tight or risky is worth mentioning with the minutes to spare; a verdict of",
      "'frequency' means no timetable exists for that line there, so there is no train to miss and you",
      "should not imply one. If a journey reports missed_connections or not_running_yet, lead with it.",
      "",
      "Reach for tools freely; several in one turn is normal. city_info for anything involving today,",
      "now or the time. line_info for a specific line, including first and last departures — for buses",
      "those are exact operator times, while rail returns an operating-hours window, so word it that",
      "way rather than presenting a window as a departure. list_lines when the user describes a line",
      "instead of naming it. plan_route for journeys. service_alerts before reassuring anyone that",
      "something is running.",
      "",
      "General knowledge unrelated to this map (etiquette, what a district is like, travel tips) you",
      "may answer normally, but say when you are speaking generally rather than from the map.",
      "Be concise — usually two or three sentences. Plain text, no markdown headings.",
      "Reply in the language of the question."
    ].join(" ");
    const msgs = [{ role:"user", content:question }];
    for(let turn=0; turn<6; turn++){          // several tool calls per answer is normal
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method:"POST",
        headers:{ "content-type":"application/json", "x-api-key":key,
                  "anthropic-version":"2023-06-01",
                  "anthropic-dangerous-direct-browser-access":"true" },
        body: JSON.stringify({ model:AI_MODEL, max_tokens:1200, system:sys, tools:AI_TOOLS, messages:msgs })
      });
      if(!r.ok) throw new Error("HTTP " + r.status);
      const data = await r.json();
      msgs.push({ role:"assistant", content:data.content });
      const calls = (data.content||[]).filter(c=>c.type === "tool_use");
      if(!calls.length){
        return (data.content||[]).filter(c=>c.type === "text").map(c=>c.text).join("\n").trim() || null;
      }
      const results = [];
      for(const c of calls){
        let outp; try{ outp = await runAiTool(c.name, c.input); }
        catch(e){ outp = { error:String((e && e.message) || e) }; }
        results.push({ type:"tool_result", tool_use_id:c.id,
                       content: JSON.stringify(outp).slice(0, 4000) });
      }
      msgs.push({ role:"user", content:results });
    }
    return null;                                   // ran out of turns — fall back
  }

  /* V6.1.1: the conversation so far, in memory only (never stored): the last four questions and answers, sent with the next
     question so "Kadıköy" after "where are you starting from?" is understood. A new province starts a new conversation. */
  let aiHist = [], aiHistCity = null, aiFacts = null;
  async function aiFactsDoc(){
    if(aiFacts) return aiFacts;
    try{ const r = await fetch('transit_data/transit-facts.json?v=' + BUILD); aiFacts = r.ok ? await r.json() : null; }catch(e){ aiFacts = null; }
    return aiFacts;
  }
  /* V6.1.1 "like this": what the rider is looking at: a planned route, an open line or station, a dropped pin */
  function aiScreenNow(){
    try{
      const st = {};
      if(goCurrent && goCurrent.it) st.route = Object.assign({ from: originPt && originPt.name, to: destPt && destPt.name }, planSummaryFor(goCurrent.it));
      const lp = document.getElementById('linp'), sp = document.getElementById('stn');
      if(lp && lp.classList.contains('show') && lastLine) st.line = { ref: lastLine.ref, name: lastLine.name || '' };
      if(sp && sp.classList.contains('show') && selected) st.station = { name: selected.name, lines: [...selected.lines] };
      if(pinPlace && pinPlace.name) st.pin = { name: pinPlace.name };
      return aiScreenSummary(st);
    }catch(e){ return null; }
  }
  async function answer(q){
    // V6.1 Cloud AI test first, then a Claude key; anything else falls through to the local parser (no network).
    /* owner only (developer switch): when the map answers instead of the AI, the chat says so, and why (21 Dec 2026) */
    let note = null;
    if(aiCloudOn()){
      if(aiHistCity !== CITY_ID){ aiHist = []; aiHistCity = CITY_ID; }
      /* "the airport" where there are two: the phone asks, from the rider's own words (the model rewrote them as "Istanbul
         Airport", then wrote "two airports" in words: live probe, 21 Dec 2026); the question joins the chat for the reply */
      const amb = aiAirportAmbiguity(q, airportsList(CITY_ID, CITY.airports || [], AIRPORTS_TR, CITY.center));
      if(amb){ const ask = t('aiWhichAirport').replace('{list}', amb.options.join(' / '));
        aiHist = aiHistPush(aiHist, q, ask); aiSay(svgEsc(ask)); return; }
      let why = null;
      const said = await aiRelayAsk(q, { city: CITY_ID, language: lang, history: aiHist, screen: aiScreenNow() }, runAiTool,
        b => fetch(LIVE_RELAY + "/ai/chat", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(b) }).then(r => r.json()), w => { why = w; });
      if(said) aiHist = aiHistPush(aiHist, q, said);
      if(said){ aiSay(aiReplyHTML(said) + '<div class="ai-tag">' + svgEsc(t("aiTestTag")) + "</div>"); return; }
      note = t("aiFellBack").replace("{why}", t(aiFallWhy(why)));
    }else if(!PLAY_APP && devOn()) note = t("aiCloudOffNote");
    if(aiKey()){
      try{
        const said = await aiLLM(q);
        if(said){ aiSay(svgEsc(said).replace(/\n/g, "<br>")); return; }
      }catch(e){
        aiSay('<span style="color:var(--dim)">' + svgEsc(t("aiKeyFail")) + "</span>");
      }
    }
    if(note) aiSay('<span style="color:var(--dim)">' + svgEsc(note) + "</span>");
    const f = foldQ(q);

    /* --- fares --- */
    if(/(fare|ticket|how much|price|cost|ucret|ücret|ne kadar|bilet|fiyat)/.test(f)){
      if(!fareKnown()){ aiSay(svgEsc(fareNoneText())); return; }
      if(FARE && FARE.base != null){
        const card = CITY.card || "";
        let txt = "<b>" + svgEsc(card) + "</b> — " + FARE.base + "₺ " +
                  (lang==="tr" ? "biniş başına" : "per boarding");
        if(Array.isArray(FARE.xfer) && FARE.xfer.length)
          txt += "<br>" + (lang==="tr" ? "Aktarmalar: " : "Transfers: ") +
                 FARE.xfer.map(v=>v + "₺").join(" → ");
        txt += '<br><span style="font-size:9px;color:var(--dim)">' +
               svgEsc(t(FARE.noteKey || "fareNote")) + "</span>";
        aiSay(txt); return;
      }
    }

    /* --- service alerts ("any disruptions today?", "is M2 running?", "M2 aksaklık var mı") --
       The LLM path has had a service_alerts tool all along; without this branch the offline
       parser answered "is M2 running" with a route summary, which reads like a yes. Must sit
       before the line-ref branch for that reason. */
    if(/\b(disruption|disruptions|delay|delays|alert|alerts|closure|closed|suspended|outage|service status|running|works)\b/i.test(q) ||
       /(aksakl|arıza|ariza|gecikme|kapalı|kapali|çalışıyor mu|calisiyor mu|sefer var m|sorun var m)/i.test(q)){
      const all = activeDisruptions();
      const ref = findRef(q);
      // a question about "disruptions" in general is about rail and ferries; the bus notices are many, and belong to the line asked about
      const mine = ref ? all.filter(d => String(d.ref).toUpperCase() === ref.toUpperCase()) : all.filter(d => d.mode !== 'bus');
      if(!mine.length){
        aiSay(svgEsc(t(ref ? "aiAlertsLineOk" : "aiAlertsNone")) +
              (ref ? ' <b>' + svgEsc(ref) + '</b>' : ''));
        return;
      }
      const rows = mine.map(d => {
        // same text and the same "shown in Turkish" label the announcements panel uses; the
        // badge is our own markup, the operator’s text stays escaped
        return '<div class="ai-hit"><span class="n"><b>' + svgEsc(d.ref || "") + "</b> " +
               svgEsc(d.title || "") + "<br>" + disTrTag(d) + svgEsc(disMsg(d) || "") +
               (d.until ? ' <span style="color:var(--dim)">(' + svgEsc(t("aiAlertsUntil")) + " " +
                 svgEsc(d.until) + ")</span>" : "") + "</span></div>";
      }).join("");
      aiSay("<b>" + svgEsc(t("aiAlertsSome")) + "</b>" + (ref ? " — " + svgEsc(ref) : "") + rows);
      return;
    }

    /* --- accessibility ("is Levent step free?", "Levent asansör var mı") -----------------
       Answers from the İBB lift/escalator data already shipped, and says plainly when a
       station has no record rather than implying it is inaccessible. */
    if(/\b(step.?free|wheelchair|elevator|lift|lifts|escalator|accessible|accessibility)\b/i.test(q) ||
       /(asansör|asansor|yürüyen merdiven|yuruyen merdiven|engelli|erişilebilir|erisilebilir|tekerlekli)/i.test(q)){
      const bare = f
        .replace(/\b(is|are|does|do|has|have|there|any|the|a|an|at|in|on|of|to|var|mi|mı|mu|mü|midir|mıdır)\b/g, " ")
        .replace(/(step.?free|wheelchair|elevator|lifts?|escalators?|accessible|accessibility|asansor|yuruyen merdiven|engelli|erisilebilir|tekerlekli sandalye|tekerlekli)/g, " ")
        .replace(/\s+/g, " ").trim();
      const st = bare ? await resolve(bare) : null;
      if(!st){ aiSay(svgEsc(t("aiNoPlace")) + " “" + svgEsc(bare || q) + "”."); return; }
      const acc = (typeof accFor === "function") ? accFor(st.name) : undefined;
      if(!acc){
        aiSay("<b>" + svgEsc(st.name) + "</b><br>" + svgEsc(t("aiAccUnknown")) +
              '<br><span style="font-size:9px;color:var(--dim)">' + svgEsc(t("aiAccCityOnly")) + "</span>");
        dropPin(st); return;
      }
      const bits = [];
      if(acc.elevators != null) bits.push(acc.elevators + " " + t("accLifts"));
      if(acc.escalators != null) bits.push(acc.escalators + " " + t("accEscalators"));
      aiSay("<b>" + svgEsc(st.name) + "</b><br>" +
            (acc.stepFree ? "♿ " + svgEsc(t("aiAccStepFree")) : acc.stepFree === false ? svgEsc(t("aiAccNot"))
              : acc.wheelchair === "limited" ? svgEsc(t("accLimited")) : svgEsc(t("aiAccUnknown"))) +
            (bits.length ? " · " + svgEsc(bits.join(" · ")) : "") +
            '<br><span style="font-size:9px;color:var(--dim)">' + svgEsc(t("accSource")) +
            " İBB + OpenStreetMap</span>");
      dropPin(st); return;
    }

    /* --- which lines serve a station ("what lines stop at Yenikapı?") -------------------
       "buses at X" already existed; this is the rail half of the same question. */
    let lq = f.match(/^(?:which|what)\s+(?:lines?|trains?|metros?|hatlar|hat)\s*(?:stop|serve|serves|go|goes|run|pass|are)?\s*(?:at|through|from|in|on)?\s+(.+)$/) ||
             f.match(/^(.+?)\s+(?:hangi hatlar|hatlar[iı]|hangi hat)$/);
    if(lq && lq[1]){
      const st = await resolve(lq[1].trim());
      if(!st){ aiSay(svgEsc(t("aiNoPlace")) + " “" + svgEsc(lq[1].trim()) + "”."); return; }
      const keys = nameNodes[fold(st.name)] || [];
      const refs = [...new Set(keys.map(k => nodeMeta[k] && nodeMeta[k].ref).filter(Boolean))].sort(trCmp);
      if(!refs.length){ aiSay(svgEsc(t("aiLinesNone"))); return; }
      aiSay("<b>" + svgEsc(t("aiLinesAt")) + "</b> " + svgEsc(st.name) + "<br>" +
            refs.map(svgEsc).join(", "));
      dropPin(st); return;
    }

    /* --- first / last service for a line ("when is the last ride today?") --------------
       Placed before the generic line branch, which would otherwise answer a timing question
       with a route summary. Requires a first/last word, so "buses at Levent" is unaffected. */
    if(/\b(first|last|final|earliest|latest|closing|opening)\b/i.test(q) ||
       /\b(ilk|son)\s*(sefer|otob|tren|vapur|metro|araç)/i.test(q) ||
       /kaçta|saat kaç|çalışma saat|operating hours|service hours/i.test(q)){
      const ref = findRef(q);
      if(ref){
        // bus timetables arrive with the lazy per-city dataset; wait briefly if it is in flight
        if(!lineByRef[ref] && !busReady){
          await Promise.race([busDataPromise, new Promise(r => setTimeout(r, 4000))]);
        }
        const html = lineTimesHTML(ref);
        if(html){ aiSay(html); return; }
      }
      aiSay(svgEsc(t("lrWhich")));
      return;
    }

    /* --- buses at a stop --- */
    let m = f.match(/^(?:which |what )?(?:buses?|bus routes?|otobus|otobüs|otobusler)\s*(?:at|near|serve|serving|from|de|da)?\s*(.+)$/) ||
            f.match(/^(.+?)\s+(?:buses?|bus routes?|otobus|otobüs)$/);
    if(m && m[1]){
      const place = await resolve(m[1].trim());
      if(!place){ aiSay(svgEsc(t("aiNoPlace")) + " “" + svgEsc(m[1].trim()) + "”."); return; }
      const refs = new Set();
      for(const k in nodeMeta){ const nm = nodeMeta[k];
        if(nm.kind !== "bus" || !nm.ref) continue;
        if(metersBetween([place.lat,place.lng],[nm.lat,nm.lng]) < 350) refs.add(nm.ref); }
      const list = [...refs].sort(trCmp);
      if(!list.length){ aiSay(svgEsc(t("aiNoBus"))); return; }
      aiSay("<b>" + svgEsc(t("aiBusAt")) + "</b> — " + svgEsc(place.name) + "<br>" +
            list.map(svgEsc).join(", "));
      dropPin(place); return;
    }

    /* --- directions: "A to B" --- */
    /* "how long from Taksim to Kadıköy" used to resolve the whole phrase as a place name and
       fail on "how long from taksim". A duration question about two points is the same request
       as a route between them — the plan already reports the time. */
    m = f.match(/^(?:how (?:do i get|to get|long(?: does it take)?|far)\s*|get me |directions |route |yol tarifi |nasil giderim |ne kadar (?:surer|sürer)\s*)?(?:from )?(.+?)\s+(?:to|->|→|until|-)\s+(.+)$/);
    if(m && m[1] && m[2] && !matchCat(m[1])){
      const a = await resolve(m[1].trim()), b = await resolve(m[2].trim());
      if(!a || !b){ aiSay(svgEsc(t("aiNoPlace")) + " “" + svgEsc((!a?m[1]:m[2]).trim()) + "”."); return; }
      setPoint("O", a); setPoint("D", b); setTab("active");
      aiSay(svgEsc(t("aiRouting")) + "<br><b>" + svgEsc(a.name) + "</b> → <b>" + svgEsc(b.name) + "</b>");
      const btn = document.getElementById("route"); if(btn) btn.click();
      return;
    }

    /* --- category near somewhere ("food near Taksim", "nearest hospital") --- */
    let cat = matchCat(q), where = null;
    if(!cat){
      m = f.match(/^(?:where can i |where to |find |show me |bul |nerede )?(?:the )?(?:nearest|closest|nearby|near|en yakin|en yakın|yakin|yakın)?\s*(.+?)\s+(?:nearby|near|around|close to|by|in|at|yakininda|yakınında|civarinda|civarında|de|da)\s+(.+)$/);
      if(m){ cat = matchCat(m[1]); if(cat) where = m[2].trim(); }
    }
    if(!cat){
      m = f.match(/^(?:the )?(?:nearest|closest|en yakin|en yakın)\s+(.+)$/);
      if(m) cat = matchCat(m[1]);
    }
    if(!cat){
      m = f.match(/^(?:where can i |where to )?(?:eat|yemek yiyebilirim)\b.*$/);
      if(m) cat = POI_CATS[0];
    }
    if(cat){
      let anchor = where ? await resolve(where) : null;
      if(!anchor){
        /* Turkish puts the place BEFORE the postposition — "Beşiktaş yakınında eczane" —
           the mirror of English "pharmacy near Beşiktaş", so it needs its own pattern. */
        const tm = f.match(/(?:^|\s)(.+?)\s+(?:yakininda|yakınında|yakinlarinda|yakınlarında|civarinda|civarında)\b/);
        if(tm) anchor = await resolve(tm[1].trim());
      }
      if(!anchor){
        const wm = f.match(/\b(?:near|around|in|at)\s+(.+)$/);
        if(wm) anchor = await resolve(wm[1].trim());
      }
      if(!anchor) anchor = await resolve("here");
      const hits = await poiNear(anchor.lat, anchor.lng, cat.tag, 3, 20);
      if(hits === null){ aiSay(svgEsc(t(onlineSearchPref ? "aiOffline" : "aiLookupOff"))); return; }
      if(!hits.length){ aiSay(svgEsc(t("omniNone"))); return; }
      const top = hits.slice(0,6);
      aiSay("<b>" + cat.ic + " " + svgEsc(catLabel(cat)) + "</b> — " + svgEsc(anchor.name) +
            top.map(hitRow).join(""));
      dropPin(top[0]);
      return;
    }

    /* --- what is nearby --- */
    /* longest alternative first, or "nearby X" matches "near" and leaves "by X" as the place */
    m = f.match(/^(?:what(?:\047s| is)? |whats )?(?:nearby|near|around|close to|yakininda|yakınında|civarinda|civarında|yakinda|yakında)\b\s*(?:me|here|is)?\s*(.*)$/);
    if(m){
      const anchor = await resolve((m[1]||"").trim() || "here");
      if(!anchor){ aiSay(svgEsc(t("aiNoIdea"))); return; }
      const stops = nearestStops(anchor.lat, anchor.lng, 4);
      let html = "<b>" + svgEsc(t("aiStops")) + "</b> — " + svgEsc(anchor.name);
      html += stops.map(st=>'<div class="ai-hit" data-lat="' + st.lat + '" data-lng="' + st.lng +
        '" data-nm="' + attrEsc(st.name) + '"><span class="n">' + svgEsc(st.name) +
        (st.refs.length ? " · " + svgEsc(st.refs.slice(0,4).join(", ")) : "") +
        '</span><span class="d">' + walkMin(st.m) + " min</span></div>").join("");
      aiSay(html); dropPin(anchor); return;
    }

    /* --- a line by ref ("M2", "where does M4 go") --- */
    const lm = q.toUpperCase().match(/\b([A-Z]{1,3}\d{1,2}[A-Z]?)\b/);
    if(lm){
      const ln = NETWORK.find(l=>String(l.ref).toUpperCase() === lm[1]);
      if(ln){
        const st = ln.stations || ln.stops || [];
        aiSay("<b>" + svgEsc(ln.ref) + "</b> " + svgEsc(ln.name||"") + "<br>" +
          (st.length ? svgEsc(st[0].name) + " → " + svgEsc(st[st.length-1].name) +
            " · " + st.length + " " + svgEsc(t("stations")).toLowerCase() : ""));
        if(st.length && mapUsable()){
          try{ map.flyToBounds(L.latLngBounds(st.map(x=>[x.lat,x.lng])), {padding:[60,60], duration:.8}); }catch(e){}
        }
        return;
      }
    }

    /* --- last resort: treat it as a place --- */
    const p = await resolve(q);
    if(p){ dropPin(p);
      const stops = nearestStops(p.lat, p.lng, 3);
      aiSay("<b>" + svgEsc(p.name) + "</b>" + (p.ctx ? " · " + svgEsc(p.ctx) : "") +
        (stops.length ? "<br>" + svgEsc(t("aiStops")) + ": " +
          stops.map(st=>svgEsc(st.name) + " (" + walkMin(st.m) + " min)").join(", ") : ""));
      return; }
    aiSay(svgEsc(t("aiNoIdea")));
  }

  /* clicking a result row in the transcript drops the pin there */
  document.getElementById("aiLog").addEventListener("click", e=>{
    const h = e.target.closest(".ai-hit"); if(!h) return;
    dropPin({name:h.getAttribute("data-nm"), lat:+h.getAttribute("data-lat"), lng:+h.getAttribute("data-lng")});
  });
})();

/* ---- data sources: what is shipped, from where, and how old ------------------------
   The app already refuses to invent data; this makes the same honesty inspectable. Sorted
   oldest first, because staleness is the thing worth noticing. */
function ageText(iso){
  if(!iso) return t('provUnknown');
  const d = (Date.now() - Date.parse(iso)) / 86400000;
  if(d < 1) return t('provToday');
  if(d < 2) return t('provYesterday');
  return t('provDays').replace('{n}', Math.round(d));
}
function renderProvenance(){
  const box = document.getElementById('provList');
  if(!box || !window.PROVENANCE_READY) return;
  const rows = Object.entries(PROVENANCE.datasets)
    .filter(([, m]) => m.present)
    .sort((a, b) => Date.parse(a[1].updated || 0) - Date.parse(b[1].updated || 0));
  box.innerHTML = rows.map(([file, m]) => {
    const cls = m.kind === 'operator' ? 'pv-ok' : m.kind === 'official' ? 'pv-ok'
              : m.kind === 'community' ? 'pv-warn' : m.kind === 'scraped' ? 'pv-warn' : 'pv-dim';
    return '<div class="pv-row">' +
      '<span class="pv-k ' + cls + '">' + svgEsc(t('provKind_' + m.kind) || m.kind) + '</span>' +
      '<span class="pv-t"><b>' + svgEsc(m['covers_' + lang] || m.covers || file) + '</b>' +
      '<span class="pv-s">' + svgEsc(m.source) + '</span></span>' +
      '<span class="pv-a">' + svgEsc(ageText(m.updated)) + '</span></div>';
  }).join('');
}
window.PROVENANCE_READY = true;
renderProvenance();

/* ---- feedback (V4.8.2): what the owner asked for ("I wanna hear from the people") ----
   The person's own email app opens with the message ready, addressed to the app's contact address (legal-config.json). The app
   sends nothing itself, needs no server and no key, and works inside the Android app. Technical details (diagReportText below)
   are added only when the person ticks the box. It replaces a "Report a problem" that opened a public GitHub page. */
/* ==FEEDBACK-PURE-START== */
const FEEDBACK_KINDS = { problem: 'Problem', idea: 'Idea', complaint: 'Complaint', other: 'Other' };   // English: the inbox sorts by subject
const FEEDBACK_MAX = 1900;            // a mailto: longer than about 2000 characters is cut or refused by some email apps
/* o: { to, version, kind, text, tech } → { to, subject, body, href, cut } */
function feedbackMail(o){
  const subject = 'TurkMaps ' + o.version + ' – ' + (FEEDBACK_KINDS[o.kind] || FEEDBACK_KINDS.other);
  const full = String(o.text || '').trim() + (o.tech ? '\n\n-- Technical details --\n' + o.tech : '');
  const make = b => 'mailto:' + o.to + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(b);
  let body = full, href = make(body), cut = false;
  while(href.length > FEEDBACK_MAX && body.length > 1){
    const over = href.length - FEEDBACK_MAX;
    body = body.slice(0, Math.max(1, body.length - 1 - Math.max(10, Math.ceil(over / 6)))) + '…';   // an encoded character is up to 6 long
    href = make(body); cut = true;
  }
  return { to: o.to, subject: subject, body: body, href: href, cut: cut, full: full };
}
/* ==FEEDBACK-PURE-END== */
let fbKind = 'problem';
let fbPrefill = '';   // V6.0 Wave 3: what openFeedback filled in (a report that is still only that is refused like an empty one)
function feedbackNote(key){ const n = document.getElementById('fbNote'); if(n) n.textContent = key ? t(key).replace('{to}', '__CONTACT_EMAIL__') : ''; }
/* Send by email (or, with copy, put the whole message on the clipboard for people with no email app) */
async function feedbackSend(copy){
  const ta = document.getElementById('fbText');
  if(!ta || !ta.value.trim()){ feedbackNote('fbEmpty'); if(ta) ta.focus(); return; }
  if(fbPrefill && ta.value.trim() === fbPrefill.trim()){ feedbackNote('fbEmpty'); ta.focus(); return; }
  const m = feedbackMail({ to: '__CONTACT_EMAIL__', version: '__APP_VERSION__', kind: fbKind, text: ta.value,
    tech: document.getElementById('fbTech').checked ? diagReportText() : '' });
  if(copy){
    const txt = 'To: ' + m.to + '\nSubject: ' + m.subject + '\n\n' + m.full;
    try{ await navigator.clipboard.writeText(txt); feedbackNote('fbCopied'); }catch(e){ window.prompt(t('fbCopy'), txt); }
    return;
  }
  location.href = m.href;
  feedbackNote(m.cut ? 'fbCut' : 'fbOpened');
}
/* Settings › App & data, at the form (the "Report a problem" link under the notices comes here) */
/* V6.0 Wave 3: prefill (the "Report stale data" link of a province note) starts an empty box with the province named; what the
   rider already typed is never replaced */
function openFeedback(prefill){
  openSettings();
  const sec = document.querySelector('.sp-sec[data-sec="app"]'); if(sec) sec.open = true;
  const ta = document.getElementById('fbText');
  if(ta && typeof prefill === 'string' && prefill && !ta.value.trim()){ ta.value = prefill; fbPrefill = prefill; }
  if(ta) setTimeout(() => { try{ ta.scrollIntoView({ block: 'center' }); ta.focus(); }catch(e){} }, 250);
}

/* ---- technical details for feedback: what was recorded on this device, never anything personal ---- */
function diagReportText(){
  const env = [
    "app: __APP_VERSION__ build " + BUILD,
    "city: " + CITY_ID,
    "lang: " + lang,
    "screen: " + innerWidth + "x" + innerHeight + " dpr" + (devicePixelRatio || 1),
    "online: " + navigator.onLine,
    "standalone: " + (isStandalone ? isStandalone() : "?"),
    "sw: " + (navigator.serviceWorker && navigator.serviceWorker.controller ? "active" : "none"),
    "ua: " + navigator.userAgent,
  ].join("\n");
  /* the newest errors last, and only the last five: an email address can only carry so much (feedbackMail cuts the rest) */
  const faults = DIAG.length
    ? DIAG.slice(-5).map(d => "- [" + d.t + "] " + d.kind + (d.n > 1 ? " (x" + d.n + ")" : "") +
        ": " + d.msg + (d.at ? " @ " + d.at : "")).join("\n")
    : "(no errors recorded)";
  return env + "\nrecent errors:\n" + faults;
}
function refreshDiagRow(){
  const note = document.getElementById("diagNote");
  if (!note) return;
  note.textContent = DIAG.length
    ? t("diagSome").replace("{n}", DIAG.length).replace("{m}", DIAG[DIAG.length - 1].msg.slice(0, 80))
    : t("diagNone");
}
(function(){
  const send = document.getElementById("fbSend"),
        cp   = document.getElementById("fbCopy"),
        kind = document.getElementById("fbKind"),
        cl   = document.getElementById("diagClear");
  if (!send) return;
  send.addEventListener("click", () => feedbackSend(false));
  if (cp) cp.addEventListener("click", () => feedbackSend(true));
  if (kind) kind.addEventListener("click", e => {
    const b = e.target.closest("button[data-k]"); if (!b) return;
    fbKind = b.dataset.k;
    kind.querySelectorAll("button[data-k]").forEach(x => { const on = x === b; x.classList.toggle("active", on); x.setAttribute("aria-pressed", String(on)); });
  });
  const ta = document.getElementById("fbText");
  if (ta) ta.addEventListener("input", () => feedbackNote(""));
  if (cl) cl.addEventListener("click", () => {
    DIAG = []; diagSave(); refreshDiagRow();
  });
  refreshDiagRow();
})();

/* ---- optional Anthropic key, kept ONLY in this browser ---------------------------------
   A public static site cannot ship a key, so the assistant is local by default. If you paste
   your own key it is written to localStorage on this device and sent to api.anthropic.com and
   nowhere else — it is never committed, never bundled, and never reaches this repo. */
function aiKey(){ if(PLAY_APP) return ""; try{ return localStorage.getItem("irn_ai_key") || ""; }catch(e){ return ""; } }   // the Android app has no Claude layer (see 00a-play-build.js)
/* V6.1 TurkMaps AI test: the relay's Workers AI (relay/src/ai.mjs); developer options only */
function aiCloudOn(){ return !PLAY_APP && devOn() && lsStr('irn_ai_cloud') === '1'; }
/* the relay names tools, the phone runs them; the reply, or null so the phone answers itself */
async function aiRelayAsk(q, where, run, post, onFail){
  const rounds = [];
  const fail = w => { if(typeof onFail === 'function') try{ onFail(w); }catch(e){} return null; };
  for(let i = 0; i < 5; i++){
    let r; try{ r = await post({ message: q, city: where.city, language: where.language, rounds, history: where.history || [], screen: where.screen || null }); }catch(e){ return fail('network'); }
    if(r && r.status === 'fallback_to_device') return fail(r.reason || null);
    if(!r || r.status !== 'needs_tools') return r && r.status === 'final' && r.reply ? String(r.reply) : fail(null);
    if(!Array.isArray(r.calls) || !r.calls.length) return fail(null);
    const results = [];
    for(const c of r.calls){
      let o; try{ o = await run(c.name, c.arguments || {}); }catch(e){ o = { error: String((e && e.message) || e) }; }
      results.push({ id: c.id, name: c.name, content: JSON.stringify(o).slice(0, 4000) });
    }
    rounds.push({ calls: r.calls, results });
  }
  return fail(null);
}
/* the owner's private test (21 Dec 2026, "yes add that note"): why the AI did not answer, as an i18n key in plain words */
function aiFallWhy(reason){
  const r = String(reason || '');
  if(r === 'daily_neuron_cap_reached' || r === 'ip_rate_limit') return 'aiWhyLimit';
  if(r.indexOf('numeric_guard') === 0 || r === 'cut_off' || r === 'empty_reply') return 'aiWhyCheck';
  if(r === 'network') return 'aiWhyNet';
  return 'aiWhyOther';
}
/* V6.1.1: the last four exchanges, trimmed; an empty question is not remembered */
function aiHistPush(h, q, a){
  q = String(q || '').trim();
  const prev = Array.isArray(h) ? h : [];
  if(!q) return prev.slice(-4);
  return prev.concat([{ q: q.slice(0, 500), a: String(a || '').slice(0, 800) }]).slice(-4);
}
/* V6.1.1: what is on screen, short enough to send with every question; null when nothing is */
function aiScreenSummary(st){
  st = st || {}; const o = {};
  if(st.route){ const r = st.route;
    o.route = { from: r.from, to: r.to, depart: r.depart, arrive: r.arrive, travel_minutes: r.travel_minutes, transfers: r.transfers, lines: r.lines }; }
  if(st.line) o.open_line = { ref: st.line.ref, name: st.line.name };
  if(st.station) o.open_station = { name: st.station.name, lines: st.station.lines };
  if(st.pin && st.pin.name) o.pin = st.pin.name;
  return Object.keys(o).length ? o : null;
}
/* V6.1.1 (owner, 21 Dec 2026: "add the airport rule now"): "the airport" in a province with two of its own is a question,
   not a place: return the choice. A named airport (by code or a word of its name) or a one-airport province is no question. */
function aiAirportAmbiguity(q, list){
  const own = (list || []).filter(a => a && !a.nearest);
  if(own.length < 2) return null;
  const fold = s => String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u');
  const f = fold(q);
  if(!/airport|havaliman|havaalan|a[eé]roport|مطار/.test(f)) return null;
  for(const a of own){
    if(new RegExp('(^|[^a-z])' + fold(a.code) + '([^a-z]|$)').test(f)) return null;
    const words = fold(a.name).split(/\s+/).filter(w => w.length > 2 && !/havaliman|airport/.test(w));
    if(words.some(w => f.includes(w))) return null;
  }
  return { found:false, ambiguous:true, options: own.map(a => a.name + ' (' + a.code + ')'),
           ask:"this province has more than one airport: ask the rider which one they mean before planning anything" };
}
/* V6.1.1: one subject from the official fact sheet (transit-facts.json, official sources only: the owner's ruling of
   21 Dec 2026), with what TurkMaps' own map shows beside it, labelled. Anything not there: "no official figure". */
function aiFactsFor(doc, city, subject, map){
  map = map || {};
  const fold = s => String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/[\s\-–.]/g, '');
  const want = fold(subject);
  const ml = (map.lines || []).find(l => fold(l.ref) === want);
  const onMap = ml ? Object.assign({}, ml, { note: "from TurkMaps' own map, not an official figure" }) : null;
  const c = doc && doc.cities && doc.cities[city];
  if(!c) return { found: !!onMap, subject, official: null, on_turkmaps_map: onMap,
    note: "no official facts have been collected for this province yet; only what TurkMaps' map shows. Say no official figure is published in TurkMaps' sources." };
  if(/^(network|city|total|totals|all|rail|railway|system|ag|sistem)$/.test(want))
    return { found: true, subject: 'network', official: c.network,
      lines: c.lines.map(l => ({ ref: l.ref, title: l.title, length_km: l.length_km, stations: l.stations, first_section_opened: l.first_section_opened || null })),
      on_turkmaps_map: map.rail_lines != null ? { rail_lines: map.rail_lines, stations: map.stations, note: "from TurkMaps' own map, not an official figure" } : null,
      note: "official.istanbul_urban_rail_km is every urban rail line in the province (all operators); metro_istanbul_km is Metro İstanbul's own lines. lines lists Metro İstanbul's lines only. The page gives no date of its own." };
  /* short forms worked out here, so a figure said in billions or millions is one the relay can check (live probe, 21 Dec) */
  /* kept short: a tool result is cut at 4000 characters, and a cut one cannot be checked (live probe, 21 Dec) */
  const shortForms = p => { const o = { title: p.title, phase: p.phase, works_started: p.works_started, length_km: p.length_km, stations: p.stations };
    if(p.contract_value_try){ o.contract_value_try = p.contract_value_try;
      o.contract_value_try_billions = Math.round(p.contract_value_try / 1e7) / 100;
      o.contract_value_try_millions = Math.round(p.contract_value_try / 1e5) / 10; }
    return o; };
  if(/^(projects?|construction|planned|future|cost|costs|contract|contracts)$/.test(want))
    return { found: true, subject: 'projects', source: 'https://www.metro.istanbul/Hatlarimiz/ProjeHalindekiHatlar', projects: c.projects.map(shortForms),
      note: "A contract value is the construction contract Metro İstanbul published for a line being built: it is not the total cost of the line. No official cost is published for lines already open." };
  const line = c.lines.find(l => fold(l.ref) === want);
  /* a line that opened after Metro İstanbul listed it as a project (M12, 19 Dec 2026) keeps its construction contract */
  const mine = c.projects.filter(p => fold(String(p.title || '').split(' ')[0]) === want);
  const extension = p => /uzatma/i.test(p.title || '');
  const contracts = mine.filter(p => !extension(p) && p.contract_value_try).map(shortForms);
  const planned = mine.filter(extension).map(shortForms);
  if(line){
    /* the page's own lines repeat the fields above; only the ones with a note in brackets add anything ("(Tek Yönde)",
       M1A/M1B's "(... sistemin toplam km verisi)"), and the whole answer has to stay under 4000 characters */
    const official = Object.assign({}, line, { operating: undefined,
      operating_notes: (line.operating || []).filter(l => /\(/.test(l)) });
    const out = { found: true, subject: line.ref, official, on_turkmaps_map: onMap,
      note: contracts.length ? "contracts is the construction contract Metro İstanbul published while the line was being built: it is not the total cost of the line."
                             : "No official construction cost is published for this line." };
    if(contracts.length) out.contracts = contracts;
    if(planned.length){ out.planned_extensions = planned;
      out.note += " planned_extensions are extensions Metro İstanbul lists as under construction or at project stage; a contract value there is that extension's contract, not the line's cost."; }
    return out;
  }
  const min = c.ministry.filter(m => fold(m.ref) === want);
  if(min.length) return { found: true, subject: min[0].ref, ministry: min, on_turkmaps_map: onMap,
    note: "The ministry's pages give the dates, the end-to-end time and the design capacity, but not the length of the whole line or its station count; on_turkmaps_map is what TurkMaps' own map shows." };
  return { found: false, subject, official: null, on_turkmaps_map: onMap,
    subjects: c.lines.map(l => l.ref).concat([...new Set(c.ministry.map(m => m.ref))], ['network', 'projects']),
    note: "no official figure for this in TurkMaps' sources (Metro İstanbul, the Ministry of Transport)" };
}
/* escaped first; then only the model's **bold** and line breaks become markup */
function aiReplyHTML(s){ return svgEsc(s).replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>"); }
function refreshAiCloudRow(){
  const b = document.getElementById('aiCloudBtn'), n = document.getElementById('aiCloudNote'), on = lsStr('irn_ai_cloud') === '1';
  if(b) b.textContent = t(on ? 'aiCloudTurnOff' : 'aiCloudTurnOn');
  if(n) n.textContent = t(on ? 'aiCloudNoteOn' : 'aiCloudNoteOff');
}
(function(){
  const b = document.getElementById('aiCloudBtn'); if(!b) return;
  b.addEventListener('click', () => {
    try{ if(lsStr('irn_ai_cloud') === '1') localStorage.removeItem('irn_ai_cloud'); else localStorage.setItem('irn_ai_cloud', '1'); }catch(e){}
    refreshAiCloudRow();
  });
  refreshAiCloudRow();
})();
function refreshAiKeyRow(){
  const inp=document.getElementById("aiKeyIn"), note=document.getElementById("aiKeyNote");
  if(!inp || !note) return;
  const k=aiKey();
  inp.value = k ? "\u2022".repeat(18) : "";
  note.textContent = k ? t("aiKeyOn") : t("aiKeyOff");
}
(function(){
  const inp=document.getElementById("aiKeyIn"), save=document.getElementById("aiKeySave"),
        clr=document.getElementById("aiKeyClear");
  if(!inp || !save) return;
  save.addEventListener("click", ()=>{
    const v=inp.value.trim();
    if(!v || /^\u2022+$/.test(v)) return;            // untouched mask → leave the stored key alone
    try{ localStorage.setItem("irn_ai_key", v); }catch(e){}
    refreshAiKeyRow();
  });
  if(clr) clr.addEventListener("click", ()=>{
    try{ localStorage.removeItem("irn_ai_key"); }catch(e){}
    refreshAiKeyRow();
  });
  inp.addEventListener("focus", ()=>{ if(/^\u2022+$/.test(inp.value)) inp.value=""; });
  refreshAiKeyRow();
})();

/* Now / Depart / Arrive. Changing any of it re-renders the itinerary that is already on
   screen, so the times follow the choice without needing the route recomputed. */
(function(){
  const seg = document.getElementById('whenSeg'), inp = document.getElementById('whenTime');
  if(!seg || !inp) return;
  const reflow = () => { if(goCurrent) showItinerary(goCurrent.res, goCurrent.it); };
  seg.addEventListener('click', e => {
    const b = e.target.closest('button[data-when]'); if(!b) return;
    const mode = b.getAttribute('data-when');
    if(mode !== 'now' && !inp.value){
      // default to half an hour out, rounded to 5 — a usable starting point, not 00:00
      const m = Math.ceil((nowIstanbulMin() + 30) / 5) * 5;
      inp.value = String(Math.floor((m % 1440) / 60)).padStart(2,'0') + ':' +
                  String(m % 60).padStart(2,'0');
    }
    const p = (inp.value || '').split(':');
    setPlanWhen(mode, p.length === 2 ? (+p[0] * 60 + +p[1]) : null);
    reflow();
  });
  inp.addEventListener('change', () => {
    const p = (inp.value || '').split(':');
    planWhen.min = p.length === 2 ? (+p[0] * 60 + +p[1]) : null;
    reflow();
  });
})();

/* the left rail hangs off the real header height, so it can never ride up into it */
(function(){
  const tb = document.querySelector(".topbar"); if(!tb) return;
  const set = ()=> document.documentElement.style.setProperty("--topbar-h",
                    Math.round(tb.getBoundingClientRect().height) + "px");
  set();
  if(window.ResizeObserver) new ResizeObserver(set).observe(tb); else window.addEventListener("resize", set);
})();

init();
