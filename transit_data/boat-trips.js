/* ===========================================================================
   BY BOAT (V6.8): the Princes' Islands and the two Bosphorus tours, for someone in Tourist mode
   Fetched after tourist.js, with boats.json; kept offline. It adds to the mode: rows in Explore, a part of the Walks tab, one screen per
   trip, its line on the map, and a place in My day. Names start with bt.
   The islands: pick a day, a pier and an island, and see the boats there and back. A boat that arrives after the last one home is not
   listed, and nor are the boats between midnight and 05:00 (the page does not say to which evening they belong, and they cost double).
   The Bosphorus: the two tour ships of Şehir Hatları, and its ordinary ferry along the European shore, shown like the islands (there
   and back from a pier that is picked). Times and prices are the operator's own and vanish 90 days after they were read.
   =========================================================================== */
"use strict";
/* ==BOAT-PURE-START== */
const btMin = t => +t.slice(0, 2) * 60 + +t.slice(3);
const btHM = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
/* the timetable of a day: Sundays and public holidays have their own. `faith`: the religious holidays (walks.json) */
const btKind = (day, fixed, faith) => new Date(day + 'T00:00:00Z').getUTCDay() === 0 || fixed.indexOf(day.slice(5)) >= 0 || faith.some(x => x.d === day) ? 'sun' : 'week';
/* every boat of that timetable that stops at `from` and later at `to`, between 05:00 and midnight: [{ d, a }] in minutes, `a` past 1440 = after midnight */
function btBoats(lines, from, to, kind){
  const out = [];
  lines.forEach(l => l.t.forEach(t => { if(t.d !== kind && t.d !== 'all') return;
    t.r.forEach(r => { for(let i = 0; i < r.length; i++) if(t.s[i] === from && r[i]) for(let j = i + 1; j < r.length; j++) if(t.s[j] === to && r[j]){
      const d = btMin(r[i]), a = btMin(r[j]); if(d >= 300 && !out.some(x => x.d === d && x.a === (a < d ? a + 1440 : a))) out.push({ d: d, a: a < d ? a + 1440 : a }); return; } }); }));
  return out.sort((x, y) => x.d - y.d || x.a - y.a);
}
/* a day out: the boats there that still have one back, the boats back, and the last of them. `min`: the minute it is now (0 for a later day) */
function btPlan(lines, from, to, kind, min){
  const back = btBoats(lines, to, from, kind), last = back[back.length - 1] || null, all = btBoats(lines, from, to, kind).filter(x => x.d >= min), there = all.filter(x => last && x.a < last.d);
  return { there: there, cut: all.length > there.length, back: back.filter(x => x.d >= min), last: last };
}
/* ==BOAT-PURE-END== */

const btData = tourist.boats, btTrips = ['islands', 'ferry'].concat(btData.tours.map(x => x.id));
/* hop: the pier and the place picked on each screen with boats there and back */
Object.assign(tourist, { trip: null, hop: { islands: ['Kabataş', 'Büyükada'], ferry: ['Eminönü', 'Sarıyer'] } });
const btHops = { islands: { id:'isl', from: Object.keys(btData.from), to: Object.keys(btData.islands), lines: btData.lines, fare: btData.fare }, ferry: { id:'bt-ferry', from: btData.ferry.from, to: btData.ferry.to, lines: [btData.ferry], fare: btData.ferry.fare } };
const btT = (k, v) => (btData.ui[lang] || btData.ui.en)[k].replace(/\{(\w)\}/g, (_, x) => v[x]);
const btTour = id => btData.tours.find(x => x.id === id);
const btLate = (x, day) => day > x.by;
/* the trips in My day: the tours and the ferry are entries of their own, the islands are a place the mode already has */
const btBoth = f => ({ tl: Math.round(f.tl * 200) / 100, src: f.src, on: f.on, by: f.by });
btData.tours.concat(btData.ferry).forEach(x => { tmP['bt-' + x.id] = { name: x.name, text: x.text, about: x.about, price: x.price, fare: x.fare && btBoth(x.fare), at: btData.piers[x.at || x.from[0]], area: 'bosphorus', kinds: ['view'], color: tourist.data.areas.find(a => a.id === 'bosphorus').color, n: '⛴', trip: x.id }; });
Object.assign(tmP.isl, { trip: 'islands', fare: btBoth(btData.fare) });
const btArea = a => a === 'bosphorus' && (!tourist.kinds.length || tourist.kinds.indexOf('view') >= 0) ? btData.tours.concat(btData.ferry).map(x => 'bt-' + x.id) : [];

const btDayNow = () => { const now = twNow(), day = tourist.my.day; return { day: day, min: day === now.day ? now.min : 0, today: now.day }; };
/* under the name of a tour: when it leaves, and its price */
function btLine(p, now){
  if(p.trip === 'ferry') return [btLate(btData.ferry.fare, now.day) ? twT('door') : btT('row', { n: dmTl(btData.ferry.fare.tl) }), false];
  const x = btTour(p.trip), ok = x && !btLate(x, now.day), cost = twCost(twStop(p, now, tourWalk.data));
  return [(ok ? btT('daily', { t: twTime(x.t[0].r[0][0]) }) + ' · ' : '') + (cost || twT('door')), false];
}
const btOut = (u, k) => '<a class="sp-link" href="' + svgEsc(u) + '" target="_blank" rel="noopener noreferrer">' + svgEsc(btT(k)) + '</a>';
const btRead = x => '<p class="wk-src">' + svgEsc(twT('checked', { d: twDay(x.on) })) + ' · ';
const btP = (x, c) => '<p' + (c ? ' class="' + c + '"' : '') + '>' + svgEsc(x) + '</p>';
/* what can go wrong today: the service notices the app knows, and the operator's own list of cancelled boats */
function btNotices(refs){
  const n = [...new Set(refs.flatMap(r => lineNotices(r, 'ferry')).concat(ferryGeneralNotices()))].length;
  return (n ? '<div class="wk-acts">' + tmBtn('alerts', '⚠ ' + (n === 1 ? btT('note1') : btT('noteN', { n: n })), ' ghost') + '</div>' : '') +
    '<p class="wk-warn"><span aria-hidden="true">⚠</span><span>' + svgEsc(btT('cancel')) + ' ' + btOut(btData.cancelled, 'cancelled') + '</span></p>';
}
const btPick = (act, list, on) => '<div class="tm-chips bt-pick">' + list.map(x => '<button type="button" data-tm="' + act + '" data-tm-id="' + svgEsc(x) + '" aria-pressed="' + (x === on) + '">' + svgEsc(x) + '</button>').join('') + '</div>';
const btTimes = list => '<ul class="bt-times">' + list.map(x => '<li><bdi><b>' + svgEsc(twTime(btHM(x.d))) + '</b> – ' + svgEsc(twTime(btHM(x.a))) + '</bdi></li>').join('') + '</ul>';

function btHop(){
  const h = btHops[tourist.trip], at = btDayNow(), from = tourist.hop[tourist.trip][0], to = tourist.hop[tourist.trip][1], isle = btData.islands[to], mine = tourist.my.ids.indexOf(h.id) >= 0, old = h.lines.some(l => btLate(l, at.day));
  const kind = btKind(at.day, btData.holidays.fixed, tourWalk.data.holidays.days.filter(x => /^(ramazan|kurban)/.test(x.k)));
  let out = '<h2>⛴ ' + svgEsc(twSay(tmP[h.id].name)) + '</h2>' + (isle ? '' : btP(twSay(btData.ferry.text))) + '<h4>' + svgEsc(tmT('when')) + '</h4>' + tmDays() + '<h4>' + svgEsc(btT('from')) + '</h4>' + btPick('pier', h.from, from) + '<h4>' + svgEsc(btT(isle ? 'to' : 'stop')) + '</h4>' + btPick('isle', h.to, to) +
    (isle ? btP(twSay(isle.text)) + '<p class="wk-src">' + twLink(isle.about, 'history') + '</p>' : '') + btNotices(h.lines.map(l => l.ref).filter(Boolean));
  if(old) out += btP(btT('old'), 'wk-ask');
  else {
    const p = btPlan(h.lines, from, to, kind, at.min);
    out += '<h3 class="bt-h">' + svgEsc(btT('there', { s: to })) + '</h3>' + (p.there.length ? btTimes(p.there) : p.cut ? '' : btP(btT('gone'))) + (p.cut ? btP(btT('cut'), 'wk-src') : '') +
      (p.last ? '<p class="bt-last"><b>' + svgEsc(btT('last', { t: twTime(btHM(p.last.d)), a: twTime(btHM(p.last.a)) })) + '</b></p>' : '') +
      '<h3 class="bt-h">' + svgEsc(btT('back', { s: from })) + '</h3>' + (p.back.length ? btTimes(p.back) : btP(btT('goneBack'))) + btP(btT(isle ? kind : 'same') + '. ' + btT('night'), 'wk-src');
  }
  out += btP(btLate(h.fare, at.today) ? btT('noprice') : btT(isle ? 'each' : 'upto', { n: dmTl(h.fare.tl), m: dmTl(tmP[h.id].fare.tl) }), 'bt-cost') + (isle ? '' : btSights(btData.ferry));
  const pages = h.lines.filter(l => l.t.some(t => t.s.indexOf(from) >= 0));
  return out + btRead(h.lines[0]) + pages.map(l => btOut(l.src, 'times')).join(' · ') + ' · ' + btOut(h.fare.src, 'tariff') + '</p>' + btEnd(h.id, mine);
}
function btSights(x){
  const row = (k, ids) => '<p class="bt-see"><b>' + svgEsc(btT(k)) + '</b> ' + ids.map(i => '<button type="button" data-tm="sight" data-tm-id="' + i + '">' + svgEsc(twSay(tmP[i].name)) + '</button>').join('') + '</p>';
  return '<h4>' + svgEsc(btT('pass')) + '</h4>' + row('eu', x.eu) + row('as', x.as);
}
function btTourView(x){
  const at = btDayNow(), id = 'bt-' + x.id, mine = tourist.my.ids.indexOf(id) >= 0, old = btLate(x, at.day), now = twNow();
  const row = (t, n) => '<h4>' + svgEsc(btT(x.both ? (n ? 'down' : 'up') : 'board')) + '</h4><ol class="bt-stops">' + t.s.map((s, i) => '<li><b>' + svgEsc(twTime(t.r[0][i])) + '</b> ' + svgEsc(s) + '</li>').join('') + '</ol>';
  let out = '<h2>⛴ ' + svgEsc(twSay(x.name)) + '</h2>' + btP(twSay(x.text)) + (x.about ? '<p class="wk-src">' + twLink(x.about, 'history') + '</p>' : '');
  if(old) out += btP(btT('old'), 'wk-ask');
  else {
    /* the last pier where one can board still has to be ahead; on the long tour that is not the far end */
    const t = x.t[0], board = btMin(t.r[0][x.both ? 2 : t.s.length - 1]), b = x.both && x.t[1];
    out += btP(btT('daily', { t: twTime(t.r[0][0]) }), 'wk-ask') + (now.min > board ? btP(btT('left'), 'bt-cost') : '') + row(t, 0) + (b ? btP(btT('stay', { s: b.s[0], a: twTime(t.r[0][t.s.length - 1]), b: twTime(b.r[0][0]) })) + row(b, 1) : '');
  }
  out += btP(btLate(x.price, at.today) ? btT('noprice') : btT(x.both ? 'priceR' : 'priceV', { n: dmTl(x.price.tl) }) + '. ' + btT('kids'), 'bt-cost') + btNotices([]) +
    btSights(x) + '<div class="wk-acts">' + tmBtn('trip', btT('cheap'), ' ghost', 'ferry') + '</div>' + btP(btT('draw'), 'wk-src');
  return out + btRead(x) + btOut(x.src, 'times') + ' · ' + btOut(x.price.src, 'tariff') + '</p>' + btEnd(id, mine);
}
const btEnd = (id, mine) => '<div class="wk-acts tm-acts">' + tmBtn('topier', tmT('go'), '', id) + tmBtn(mine ? 'out' : 'add', (mine ? '✓ ' : '+ ') + tmT(mine ? 'out' : 'add'), ' ghost', id) + '</div>';
const btView = () => '<div class="wk-acts bt-top">' + tmBtn('tripoff', '‹ ' + btT('all'), ' ghost') + '</div>' + (btHops[tourist.trip] ? btHop() : btTourView(btTour(tourist.trip)));
/* in the Walks tab */
function btList(){
  const now = twNow(), one = (id, name, line) => '<li><button type="button" class="wk-row" data-tm="trip" data-tm-id="' + id + '"><i class="wk-n" style="background:' + tmP['bt-short'].color + '" aria-hidden="true">⛴</i><span><b>' + svgEsc(name) + '</b><small>' + svgEsc(line) + '</small></span><em class="bt-go" aria-hidden="true">›</em></button></li>';
  return '<h2>⛴ ' + svgEsc(btT('boats')) + '</h2><ul class="wk-list bt-list">' + one('islands', twSay(tmP.isl.name), twSay(tmP.isl.kind)) + btData.tours.concat(btData.ferry).map(x => one(x.id, twSay(x.name), btLine(tmP['bt-' + x.id], now)[0])).join('') + '</ul>';
}

/* ---- the map: the line of the trip with its piers, in the place of the numbers ---- */
const btRoute = () => tourist.trip ? btData.routes[tourist.trip === 'islands' ? btData.from[tourist.hop.islands[0]] : tourist.trip === 'ferry' ? 'ferry' : btTour(tourist.trip).route] : null;
function btDraw(g){
  const r = btRoute(), hop = tourist.hop[tourist.trip], h = btHops[tourist.trip], isles = tourist.trip === 'islands';
  if(!tourist.btRd) tourist.btRd = L.svg({ pane:'tourPane', padding: 0.5 });
  ['wk-case', 'wk-ln bt-ln'].forEach(c => L.polyline(r.p, { pane:'tourPane', renderer: tourist.btRd, interactive: false, className: c, weight: 5 }).addTo(g));
  r.s.forEach((s, i) => { const isle = isles && btData.islands[s], on = hop ? hop.indexOf(s) >= 0 : i === 0;
    const m = L.marker(btData.piers[s], { pane:'tourPane', alt: s, zIndexOffset: on ? 500 : 0, icon: L.divIcon({ className:'wk-ic', iconSize: [30, 30], iconAnchor: [15, 15], html: '<i class="wk-n bt-n' + (on ? ' next' : '') + '" aria-hidden="true">' + (isles ? (isle ? '🏝' : '⛴') : i + 1) + '</i><b class="wk-lb ' + (i % 2 && !isles ? 'left' : 'right') + '" dir="auto">' + svgEsc(s) + '</b>' }) });
    if(h) m.on('click', () => btChoose(h.to.indexOf(s) >= 0 ? 1 : 0, s));
    m.addTo(g); });
}
/* i: 0 = the pier to leave from, 1 = where to. A place that is not on offer changes nothing */
function btChoose(i, s){
  const h = btHops[tourist.trip]; if(h && (i ? h.to : h.from).indexOf(s) >= 0) tourist.hop[tourist.trip][i] = s;
  tmPaint();
}
function btOpen(id){
  if(btTrips.indexOf(id) < 0) return;
  tourist.tab = 'walks'; tourist.sel = null; tourist.trip = id;
  if(IS_MOBILE && tourist.open !== 'tourist') openSheet('tourist');
  tmPaint(); tmTop(); tmFit(btRoute().p, 14);
}
function btAct(act, id){
  if(act === 'trip') btOpen(id);
  else if(act === 'tripoff'){ tourist.trip = null; tmPaint(); tmTop(); }
  else if(act === 'pier'){ btChoose(0, id); tmFit(btRoute().p, 14); }
  else if(act === 'isle')btChoose(1, id);
  else if(act === 'sight') tmPick(id);
  else if(act === 'topier'){ const k = tmP[id].trip, s = tourist.hop[k] ? tourist.hop[k][0] : btTour(k).at, p = btData.piers[s]; setPlannerTab('trip'); setPoint('D', { name: s, lat: p[0], lng: p[1] }); if(IS_MOBILE) openSheet('planner'); else openPlannerCard(); }
  else return false;
  return true;
}
