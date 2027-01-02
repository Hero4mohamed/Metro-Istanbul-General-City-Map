/* ===========================================================================
   TOURIST MODE (V6.5): the same map for someone who is in İstanbul for a few days
   Fetched the first time the mode is switched on (src/22j-tourist.js), with tourist.css, tourist.json and the walk's files; kept offline.
   A plain script on the same page, so it sees the app's own functions and must not reuse their names (they start with tm).
   Four tabs: Explore (the places in six areas, by kind), Walks, My day (what they picked, on which day, with one total) and Help.
   On a phone they are the bottom bar and one sheet; on a computer a card on the left. The map shows only the lines that take a visitor to one
   of the places, thicker, and the rest as a grey trace. The planner still knows and shows every line.
   Leaving puts nothing back by hand: setTab() rebuilds the normal map. Kept on this phone: irn_tourist (on or off) and irn_tourday.
   =========================================================================== */
"use strict";
/* ==TOUR-PURE-START== */
const tmPlus = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/* the clock to judge a day by: now for today, the middle of the day for a later one */
const tmOn = (day, now) => day === now.day ? now : { day: day, dow: new Date(day + 'T00:00:00Z').getUTCDay(), min: 720 };
/* My day as it was kept, or an empty one: a day that has gone or is over a week away becomes today */
function tmSaved(raw, places, today){
  let v = null; try{ v = JSON.parse(raw); }catch(e){}
  v = v && typeof v === 'object' ? v : {};
  return { day: typeof v.day === 'string' && v.day >= today && v.day <= tmPlus(today, 6) ? v.day : today,
    ids: Array.isArray(v.ids) ? v.ids.filter((x, i) => typeof x === 'string' && Object.prototype.hasOwnProperty.call(places, x) && v.ids.indexOf(x) === i) : [] };
}
/* the places of the picked kinds, area by area, in the order of the file; no kind picked = all */
const tmList = (d, kinds) => d.areas.map(a => ({ a: a, ids: Object.keys(d.places).filter(id => d.places[id].area === a.id && (!kinds.length || d.places[id].kinds.some(k => kinds.indexOf(k) >= 0))) })).filter(x => x.ids.length);
/* the first day of the coming week on which nothing in the list is closed (today: nor over already); null = there is none */
function tmBest(ids, places, now, shut){
  for(let i = 0; i < 7; i++){ const day = tmPlus(now.day, i); if(!ids.some(id => shut(places[id], tmOn(day, now)))) return day; }
  return null;
}
/* ==TOUR-PURE-END== */

/* the places on a walk have their words and facts in walks.json */
const tmP = {}, tmStops = Object.assign({}, ...tourWalk.data.walks.map(w => w.stops)), tmTabs = ['explore', 'walks', 'day', 'help'];
Object.keys(tourist.data.places).forEach(id => { const p = tourist.data.places[id], i = ATTRACTIONS.findIndex(a => a.name === p.sight), a = ATTRACTIONS[i];
  tmP[id] = Object.assign({ at: [a.lat, a.lng] }, p.walk ? tmStops[p.walk] : {}, p, { go: i }); });
{ const n = {}; Object.keys(tmP).forEach(id => { const p = tmP[id]; p.n = n[p.area] = (n[p.area] || 0) + 1; p.color = tourist.data.areas.find(a => a.id === p.area).color; }); }
tourist.refs = new Set(tourist.data.lines);
tourist.stops = stationList.filter(s => [...s.lines].some(l => tourist.refs.has(l)));
Object.assign(tourist, { tab: 'explore', kinds: [], sel: null, armed: false, my: null });

const tmT = (k, v) => (tourist.data.ui[lang] || tourist.data.ui.en)[k].replace(/\{(\w)\}/g, (_, x) => v[x]);
const tmBtn = (act, text, cls, id) => '<button type="button" class="btn' + (cls || '') + '" data-tm="' + act + '"' + (id ? ' data-tm-id="' + id + '"' : '') + '>' + svgEsc(text) + '</button>';
const tmMany = n => n === 1 ? tmT('place') : tmT('places', { n: n });
const tmWeek = (d, o) => new Intl.DateTimeFormat(LOCALE[lang] || 'en-GB', Object.assign({ timeZone:'UTC' }, o)).format(new Date(d + 'T00:00:00Z'));
const tmShut = (p, now) => twStop(p, now, tourWalk.data).shut;
/* the nearest stop on the map as the mode draws it */
function tmNear(p){
  if(p.near === undefined){ let m = 900; p.near = null; tourist.stops.forEach(s => { const d = twM(p.at, [s.lat, s.lng]); if(d < m){ m = d; p.near = { s: s, d: d }; } }); }
  return p.near;
}

/* ---- the panel ---- */
const tmPanel = twEl('card glass wk tm', 'tourPanel', 'region');
if(IS_MOBILE){ mSheets.tourist = mkSheet('tourist'); mSheets.tourist.dataset.dragKind = 'modes'; mSheets.tourist.appendChild(tmPanel); } else document.body.appendChild(tmPanel);
document.body.appendChild(twEl('walk-mini tm-mini', 'tourMini', 'img'));
const tmIcon = { explore: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>', walks: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h7"/>',
  day: '<path d="M4.5 6h15v14h-15zM4.5 10h15M8.5 3.5V7M15.5 3.5V7"/><path d="m9 15 2 2 4-4"/>', help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.9M12 16.6v.1"/>' };
const tmNav = twEl('mnav glass tm-nav', 'tourNav', 'navigation');
tmNav.addEventListener('click', e => { const b = e.target.closest('[data-tm-tab]'); if(b) tmTab(b.getAttribute('data-tm-tab')); });
if(IS_MOBILE) document.body.appendChild(tmNav);
const tmTabHTML = (on, icons) => tmTabs.map(k => '<button type="button" data-tm-tab="' + k + '"' + (k === on ? ' class="on" aria-current="page"' : '') + '>' + (icons ? '<span class="mi"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">' + tmIcon[k] + '</svg></span>' : '') +
  '<span class="ml">' + svgEsc(tmT(k)) + (k === 'day' && tourist.my.ids.length ? ' <i class="tm-c">' + tourist.my.ids.length + '</i>' : '') + '</span></button>').join('');
/* the bottom bar; openSheet() says what is open now */
function tmBar(open){
  if(open !== undefined) tourist.open = open;
  const on = tourist.open === 'tourist' ? tourist.tab : tourist.open === 'walk' ? 'walks' : null;
  tmNav.setAttribute('aria-label', tmT('bar')); tmNav.dataset.on = String(tmTabs.indexOf(on));
  tmNav.innerHTML = '<span class="mnav-ind" aria-hidden="true"></span>' + tmTabHTML(on, true);
}
/* a tab; the one already open closes, and the map is back */
function tmTab(k){
  const again = IS_MOBILE && tourist.open === 'tourist' && tourist.tab === k;
  if(currentTab !== 'active') setTab('active');
  if(k === 'explore' && focusRefs) leaveTrip();                                   // done with the trip: the places again (a journey under way stays)
  tourist.tab = k; tourist.sel = null; tourist.trip = null; tourist.armed = false;
  document.body.classList.remove('tm-alerts');
  if(IS_MOBILE){ openSheet(again ? null : 'tourist'); mSheets.tourist.scrollTop = 0; } else twOff();
  tmPaint();
}

/* what is said about one place, open in the list */
function tmDetail(id, now){
  const p = tmP[id], near = tmNear(p), mine = tourist.my.ids.indexOf(id) >= 0;
  const how = [near ? '🚉 ' + tmT('near', { s: near.s.name, l: [...near.s.lines].filter(l => tourist.refs.has(l)).slice(0, 3).join(', '), d: twDist(near.d) }) : '', p.reach ? 'ℹ️ ' + twSay(p.reach) : ''].filter(Boolean);
  return '<div class="wk-det"><p>' + svgEsc(twSay(p.text)) + '</p>' + twFacts(p, now) + (p.trip ? '<div class="wk-acts">' + tmBtn('trip', '⛴ ' + btT('see'), '', p.trip) + '</div>' : '') + how.map(x => '<p class="tm-how">' + svgEsc(x) + '</p>').join('') +
    '<div class="wk-acts tm-acts">' + (p.n === '⛴' ? '' : tmBtn('go', tmT('go'), p.trip ? ' ghost' : '', id)) + tmBtn(mine ? 'out' : 'add', (mine ? '✓ ' : '+ ') + tmT(mine ? 'out' : 'add'), ' ghost', id) + (p.walk ? tmBtn('walk', '🚶 ' + tmT('walk'), ' ghost', id) : '') + '</div></div>';
}
function tmRow(id, now, x){
  const p = tmP[id], line = p.n === '⛴' ? btLine(p, now) : twLine(p, now), open = tourist.sel === id;
  return '<li><div class="tm-row"><button type="button" class="wk-row" data-tm="open" data-tm-id="' + id + '" aria-expanded="' + open + '"><i class="wk-n" style="background:' + p.color + '" aria-hidden="true">' + p.n + '</i><span><b>' + svgEsc(twSay(p.name)) + '</b><small' + (line[1] ? ' class="hot"' : '') + '>' + svgEsc(line[0]) + '</small></span>' +
    (!x && tourist.my.ids.indexOf(id) >= 0 ? '<em class="tm-in" aria-hidden="true">✓</em>' : '') + '</button>' + (x ? '<button type="button" class="wk-x" data-tm="out" data-tm-id="' + id + '" aria-label="' + svgEsc(tmT('out') + ': ' + twSay(p.name)) + '">✕</button>' : '') + '</div>' + (open ? tmDetail(id, now) : '') + '</li>';
}
/* the coming week, one day picked: My day and the boats share it */
const tmDays = () => '<div class="tm-days">' + [0, 1, 2, 3, 4, 5, 6].map(i => { const x = tmPlus(twNow().day, i);
  return '<button type="button" data-tm="when" data-tm-id="' + x + '" aria-pressed="' + (x === tourist.my.day) + '"><b>' + svgEsc(i ? tmWeek(x, { weekday:'short' }) : tmT('today')) + '</b>' + svgEsc(tmWeek(x, { day:'numeric', month:'short' })) + '</button>'; }).join('') + '</div>';
const tmView = {
  explore: () => {
    const now = twNow();
    return '<h2>' + svgEsc(tmT('what')) + '</h2><div class="tm-chips">' + tourist.data.kinds.map(k => '<button type="button" data-tm="kind" data-tm-id="' + k.id + '" aria-pressed="' + (tourist.kinds.indexOf(k.id) >= 0) + '"><span aria-hidden="true">' + k.icon + '</span> ' + svgEsc(twSay(k.name)) + '</button>').join('') + '</div>' +
      tmList(tourist.data, tourist.kinds).map(x => '<h3><button type="button" data-tm="area" data-tm-id="' + x.a.id + '"><i style="background:' + x.a.color + '" aria-hidden="true"></i>' + svgEsc(twSay(x.a.name)) + '<small>' + svgEsc(tmMany(x.ids.length)) + '</small></button></h3><ul class="wk-list">' + btArea(x.a.id).concat(x.ids).map(id => tmRow(id, now)).join('') + '</ul>').join('');
  },
  walks: () => {
    if(tourist.trip) return btView();
    return btList() + tourWalk.data.walks.map(w => { const r = w.routes.main.stops, m = r.slice(1).reduce((s, b, i) => s + w.legs[r[i] + '-' + b].m, 0);
      return '<h2>🚶 ' + svgEsc(twSay(w.name)) + '</h2><p>' + svgEsc(tmT('walkIs', { n: r.length, d: twDist(m) })) + '</p><p class="tm-stops">' + r.map(id => '<span>' + svgEsc(twSay(w.stops[id].name)) + '</span>').join(' › ') + '</p><div class="wk-acts tm-acts">' + tmBtn('start', tmT('start'), '', w.id) + tmBtn('today', tmT('addWalk'), ' ghost', w.id) + '</div>'; }).join('') +
      '<p class="wk-src">' + svgEsc(tmT('more')) + '</p>';
  },
  day: () => {
    const my = tourist.my, today = twNow(), now = tmOn(my.day, today), d = o => tmWeek(my.day, o);
    if(!my.ids.length) return '<h2>' + svgEsc(tmT('day')) + '</h2><p>' + svgEsc(tmT('empty')) + '</p>';
    const warn = x => '<p class="wk-warn"><span aria-hidden="true">⚠</span><span>' + svgEsc(x) + '</span></p>';
    const shut = my.ids.filter(id => tmShut(tmP[id], now)), best = shut.length ? tmBest(my.ids, tmP, today, (p, n) => { const x = twStop(p, n, tourWalk.data); return x.shut || x.ended; }) : null;
    return '<h2>' + svgEsc(tmT('when')) + '</h2>' + tmDays() +
      shut.map(id => { const h = twStop(tmP[id], now, tourWalk.data).hol; return warn(tmT(h ? 'shutHol' : 'shut', { s: twSay(tmP[id].name), h: h ? twSay(tourWalk.data.holidays.names[h]) : '' })); }).join('') +
      (now.dow === 5 && my.ids.some(id => tmP[id].mosque && shut.indexOf(id) < 0) ? warn(tmT('friday')) : '') + (my.day > tourWalk.data.holidays.to ? warn(twT('holOld', { d: twDay(tourWalk.data.holidays.to) })) : '') +
      (best ? '<div class="wk-acts">' + tmBtn('when', tmT('better', { d: tmWeek(best, { weekday:'long', day:'numeric', month:'long' }) }), ' ghost', best) + '</div>' : shut.length ? '<p class="wk-src">' + svgEsc(tmT('never')) + '</p>' : '') +
      '<ul class="wk-list">' + my.ids.map(id => tmRow(id, now, true)).join('') + '</ul>' + dmHTML(tmMoney()) + '<div class="wk-acts wk-foot">' + tmBtn('clear', tmT(tourist.armed ? 'sure' : 'clear'), ' ghost') + '</div>';
  },
  help: () => {
    const c = FARE.cards, card = tourWalk.data.money.card, day = twNow().day, box = (icon, k, html) => '<section class="tm-h"><h2><span aria-hidden="true">' + icon + '</span> ' + svgEsc(tmT(k)) + '</h2>' + html + '</section>', p = x => '<p>' + svgEsc(x) + '</p>';
    return box('💳', 'cardT', p(tmT('cardX', { n: dmTl(c.anonim.base) })) + (day <= card.by ? '<p>' + svgEsc(tmT('cardP', { n: dmTl(card.tl) })) + ' <span class="wk-src">' + svgEsc(twT('checked', { d: twDay(card.on) })) + ' · ' + twLink(card.src, 'official') + '</span></p>' : '') + p(tmT('cardB', { n: dmTl(c.bank.base) })) +
        (fareCard === 'anonim' ? '<p class="wk-src">✓ ' + svgEsc(tmT('cardD')) + '</p>' : '<div class="wk-acts">' + tmBtn('card', tmT('cardU'), ' ghost') + '</div>')) +
      box('✈️', 'arrT', p(tmT('arrX')) + '<div class="wk-acts tm-acts">' + Object.keys(AIRPORTS).map(k => tmBtn('air', AIRPORTS[k].label, ' ghost', k)).join('') + '</div>') +
      box('🆘', 'sosT', [['sosX', 0], ['sosY', 1]].map(x => { const s = tourist.data.sos[x[1]]; return p(tmT(x[0])) + '<div class="wk-acts"><a class="btn' + (x[1] ? ' ghost' : '') + '" href="tel:' + s.n + '">📞 ' + svgEsc(tmT('call', { n: s.n })) + '</a></div><p class="wk-src">' + svgEsc(twT('checked', { d: twDay(s.on) })) + ' · ' + twLink(s.src, 'official') + '</p>'; }).join('')) +
      box('⚠️', 'altT', p(tmT('altX')) + '<div class="wk-acts">' + tmBtn('alerts', tmT('altG'), ' ghost') + '</div>');
  },
};
/* one total for the day they plan: the tickets of what is open that day */
function tmMoney(){
  const my = tourist.my, now = tmOn(my.day, twNow());
  return { day: twNow().day, tickets: my.ids.filter(id => (tmP[id].price || tmP[id].ticket || tmP[id].fare) && !tmShut(tmP[id], now)).map(id => { const p = tmP[id], x = twStop(p.fare ? { price: p.fare } : p, now, tourWalk.data), name = twSay(p.name); return { name: p.fare ? btT('ride', { s: name }) : name, tl: x.price, eur: x.eur }; }) };
}
function tmPaint(){
  const act = document.activeElement, has = act && act.getAttribute && tmPanel.contains(act);
  if(has && act.getAttribute('data-dm') === 'food') return;                       // the minute refresh waits while they type
  const keys = ['data-tm', 'data-tm-id', 'data-dm', 'data-tm-tab'], had = has ? keys.map(k => act.getAttribute(k)) : null, chips = tmPanel.querySelector('.tm-days'), left = chips ? chips.scrollLeft : 0, was = tmPanel.querySelector('.tm-body'), top = was && tourist.painted === tourist.tab ? was.scrollTop : 0;
  tmPanel.setAttribute('aria-label', tmT('bar') + ': ' + tmT(tourist.tab));
  tmPanel.innerHTML = (IS_MOBILE ? '' : '<div class="tm-tabs">' + tmTabHTML(tourist.tab) + '</div>') + '<div class="tm-body">' + tmView[tourist.tab]() + '</div>';
  tourist.painted = tourist.tab; if(top) tmPanel.querySelector('.tm-body').scrollTop = top; if(left && tmPanel.querySelector('.tm-days')) tmPanel.querySelector('.tm-days').scrollLeft = left;
  if(had){ const f = [...tmPanel.querySelectorAll('[data-tm],[data-dm],[data-tm-tab]')].find(b => keys.every((k, i) => b.getAttribute(k) === had[i])); if(f) f.focus({ preventScroll: true }); }
  if(IS_MOBILE) tmBar();
  document.getElementById('tourMini').setAttribute('aria-label', tmT('mini'));
  tmPins();
}

/* ---- the map ---- */
/* the lines of the mode over a grey trace of the network; nothing of it while a trip is drawn or another view is open */
function tmDraw(){
  const show = tourist.on && currentTab === 'active' && !focusRefs, put = (g, on) => { if(on !== map.hasLayer(g)) on ? g.addTo(map) : map.removeLayer(g); };
  if(show){ liveLines.forEach(l => put(lineLayers[l.ref].group, tourist.refs.has(l.ref))); map.removeLayer(stationGroup); put(ghostGroup, true); }
  put(tourist.dots, show && map.getZoom() >= STOP_MIN_ZOOM); put(tourist.pins, show); document.body.classList.toggle('tm-map', show);
}
/* far out, one bubble per area; closer, a number per place in the colour of its area */
function tmPins(){
  if(tourist.trip) return btDraw(tourist.pins.clearLayers());
  const g = tourist.pins.clearLayers(), far = map.getZoom() < 13, mark = (at, html, name, size, f) => L.marker(at, { pane:'tourPane', alt: name, icon: L.divIcon({ className:'wk-ic', iconSize: size, iconAnchor: [size[0] / 2, size[1] / 2], html: html }) }).on('click', f).addTo(g);
  tmList(tourist.data, tourist.kinds).forEach(x => {
    if(far && x.a.at) return mark(x.a.at, '<b class="tm-bub" style="background:' + x.a.color + '" dir="auto">' + svgEsc(twSay(x.a.name)) + ' <i>' + x.ids.length + '</i></b>', twSay(x.a.name) + ', ' + tmMany(x.ids.length), [120, 34], () => tmArea(x.a.id));
    x.ids.forEach(id => { const p = tmP[id], name = twSay(p.name);
      mark(p.at, '<i class="wk-n' + (tourist.sel === id ? ' next' : '') + '" style="background:' + p.color + '" aria-hidden="true">' + p.n + '</i><b class="wk-lb ' + (p.side || 'right') + '" dir="auto">' + svgEsc(name) + '</b>', name, [30, 30], () => tmPick(id)); });
  });
}
function tmMini(){
  const m = tourist.data.mini, b = map.getBounds(), [s, w, n, e] = m.box, x = lng => Math.max(0, Math.min(m.w, (lng - w) / (e - w) * m.w)), y = lat => Math.max(0, Math.min(m.h, (n - lat) / (n - s) * m.h));
  const r = [x(b.getWest()), y(b.getNorth()), x(b.getEast()), y(b.getSouth())], one = v => v.toFixed(1);
  document.getElementById('tourMini').innerHTML = '<svg viewBox="0 0 ' + m.w + ' ' + m.h + '" aria-hidden="true"><path d="' + m.d + '"/><rect x="' + one(r[0]) + '" y="' + one(r[1]) + '" width="' + one(Math.max(4, r[2] - r[0])) + '" height="' + one(Math.max(4, r[3] - r[1])) + '" rx="2"/></svg>';
}
function tmMoved(){ if(!tmShown()) return; document.body.classList.toggle('tm-far', map.getZoom() < 15); tmMini(); }
/* what the bars and an open sheet cover, so that a place lands where it can be seen */
function tmPad(){
  const bar = document.querySelector('.topbar'), top = (bar ? bar.getBoundingClientRect().bottom : 60) + (IS_MOBILE ? 64 : 10);
  return IS_MOBILE ? { paddingTopLeft: [40, top], paddingBottomRight: [40, (tourist.open === 'tourist' ? dragHeights(mSheets.tourist).low : 90) + 20] } : { paddingTopLeft: [410, 60], paddingBottomRight: [340, 60] };
}
/* a new screen in the panel starts at its top */
const tmTop = () => [mSheets.tourist, tmPanel.querySelector('.tm-body')].forEach(e => { if(e) e.scrollTop = 0; });
const tmFit = (pts, zoom) => map.fitBounds(L.latLngBounds(pts), Object.assign({ maxZoom: zoom }, tmPad()));
function tmArea(id){
  const pts = Object.keys(tmP).filter(k => tmP[k].area === id && (!tourist.kinds.length || tmP[k].kinds.some(x => tourist.kinds.indexOf(x) >= 0))).map(k => tmP[k].at);
  if(IS_MOBILE && tourist.open === 'tourist') setDragDetent(mSheets.tourist, 'low');
  tmFit(pts, 15);
}
/* a place tapped on the map, or opened in the list */
function tmPick(id){
  const p = tmP[id];
  if(!p.kinds.some(k => tourist.kinds.indexOf(k) >= 0)) tourist.kinds = [];
  tourist.tab = 'explore'; tourist.sel = id; tourist.trip = null;
  if(IS_MOBILE && tourist.open !== 'tourist') openSheet('tourist');
  tmPaint(); tmFit([p.at], Math.max(14, map.getZoom()));
  const d = tmPanel.querySelector('.wk-det'); if(d) d.parentNode.scrollIntoView({ block:'start' });
}

/* ---- on and off ---- */
function tmMark(){ const b = document.getElementById('tourBtn'), s = document.getElementById('swTourist'), on = tourist.on; b.setAttribute('aria-pressed', on); s.classList.toggle('on', on); s.setAttribute('aria-checked', on); document.body.classList.toggle('tm-on', on); try{ localStorage.setItem('irn_tourist', on ? '1' : '0'); }catch(e){} }
function tmEnter(){
  const walk = twShown() ? [tourWalk.w.id, tourWalk.sel] : null;                 // a link to a walk, or one they are on: it stays open in the mode
  twOff(); leaveTrip(); closeAllPanels(); map.closePopup(); if(attractionsOn) toggleAttractions(false);
  tourist.my = tmSaved(lsStr('irn_tourday'), tmP, twNow().day); tourist.on = true; tourist.open = null;
  if(!tourist.pins){ map.createPane('tourPane').style.zIndex = 630; tourist.pins = L.layerGroup(); tourist.dots = L.layerGroup();
    stationMarkersArr.forEach(o => { if(o.group === stationGroup && [...o.refs].some(l => tourist.refs.has(l))) o.m.addTo(tourist.dots); });
    map.on('zoomend', () => { if(tmShown()){ tmDraw(); tmPins(); } }); map.on('moveend', tmMoved); }
  tmMark(); if(IS_MOBILE) openSheet(null); setTab('active'); applyZoomStyling(); renderDisruptionMarkers();
  tmPaint(); if(IS_MOBILE) openSheet('tourist');
  tmFit(tourist.data.areas.filter(a => a.at).map(a => a.at), 13); tmMoved();
  if(walk) twOpen(walk[0], walk[1]);
}
function tmLeave(){
  twOff(); tourist.on = false; tourist.trip = null; tmMark(); document.body.classList.remove('tm-alerts', 'tm-far');
  tmDraw(); if(IS_MOBILE) openSheet(null); setTab('active'); applyZoomStyling(); renderDisruptionMarkers();
}
function tmKeep(){ try{ localStorage.setItem('irn_tourday', JSON.stringify(tourist.my)); }catch(e){} }
/* the walk's own total would be a second one: in the mode its panel offers this instead (walk.js) */
const tmWalkEnd = () => '<div class="wk-acts wk-foot">' + tmBtn('today', '+ ' + tmT('addWalk'), ' ghost', tourWalk.w.id) + '</div>';
function tmAct(e){
  const b = e.target.closest('[data-tm],[data-tm-tab]'); if(!b || !tmShown()) return;
  if(b.hasAttribute('data-tm-tab')) return tmTab(b.getAttribute('data-tm-tab'));
  const act = b.getAttribute('data-tm'), id = b.getAttribute('data-tm-id'), my = tourist.my, off = (a, x) => a.filter(y => y !== x);
  if(act === 'open'){ if(tourist.sel === id){ tourist.sel = null; tmPaint(); } else if(tourist.tab === 'explore') tmPick(id); else { tourist.sel = id; tmPaint(); tmFit([tmP[id].at], 15); } return; }
  if(btAct(act, id)) return;
  if(act === 'area') return tmArea(id);
  if(act === 'go'){ goToAttraction(tmP[id].go); if(IS_MOBILE && tourist.open !== 'planner') openSheet('planner'); return; }
  if(act === 'walk' || act === 'start') return void (act === 'walk' ? openTourWalk(null, tmP[id].walk) : openTourWalk(id));
  if(act === 'air'){ const a = AIRPORTS[id]; setPlannerTab('trip'); setPoint('O', { name: a.name, lat: a.lat, lng: a.lng }); if(IS_MOBILE) openSheet('planner'); else openPlannerCard(); return; }
  if(act === 'alerts') return void (IS_MOBILE ? openSheet('alerts') : document.body.classList.toggle('tm-alerts'));
  if(act === 'clear' && !tourist.armed){ tourist.armed = true; tmPaint(); return; }
  tourist.armed = false;
  if(act === 'kind') tourist.kinds = tourist.kinds.indexOf(id) >= 0 ? off(tourist.kinds, id) : tourist.kinds.concat(id);
  if(act === 'card') setFareCard('anonim', false);
  if(act === 'when') my.day = id;
  if(act === 'add' && my.ids.indexOf(id) < 0) my.ids.push(id);
  if(act === 'out') my.ids = off(my.ids, id);
  if(act === 'clear') my.ids = [];
  if(act === 'today'){ const w = tourWalk.data.walks.find(x => x.id === id), skip = twShown() ? tourWalk.p.skip : [], r = w.routes[twShown() ? tourWalk.p.route : 'main'].stops;
    r.filter(x => skip.indexOf(x) < 0).forEach(x => { const k = Object.keys(tmP).find(y => tmP[y].walk === x); if(k && my.ids.indexOf(k) < 0) my.ids.push(k); }); showToast(tmT('added')); }
  tmKeep(); tmPaint();
}
tmPanel.addEventListener('click', tmAct); twPanel.addEventListener('click', tmAct);
dmBind(tourWalk.data.money, tmPanel, tmMoney, () => { if(tmShown()) tmPaint(); });
