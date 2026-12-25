/* ===========================================================================
   TOURIST WALKS (V6.3): the Old City on foot, stop by stop; V6.6: and Beyoğlu and Galata
   Fetched the first time a walk is opened, with walk.css and walks.json, so the start page stays small; kept offline like them.
   src/22i-walk.js is the part the page always has: it opens this and knows whether a walk is on. This is a plain script on the same
   page, so it sees the app's own functions and must not reuse their names.
   Everything the walk says is in walks.json. The walk is on the map for as long as its panel is open: opening anything else, or another
   tab, closes it and gives the map back. What the visitor ticked stays on this phone (irn_tourwalk).
   V6.4: the day total (day-money.js) under the stops, and "back to the route": the real way on foot to the next stop. A straight line
   pointed through the palace walls in up to half of a desk test, so there is none. The way needs the visitor's location at a routing
   service: they are told so and asked first, and when the location is too weak, too far or already on the route nothing is sent.
   =========================================================================== */
"use strict";
/* ==WALK-PURE-START== */
/* the date, weekday (0 = Sunday) and minute of the day in İstanbul, whatever zone the phone is in */
function twClock(at){
  const p = {};
  new Intl.DateTimeFormat('en-GB', { timeZone:'Europe/Istanbul', year:'numeric', month:'2-digit', day:'2-digit', weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23' })
    .formatToParts(at).forEach(x => { p[x.type] = x.value; });
  return { day: p.year + '-' + p.month + '-' + p.day, dow: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(p.weekday), min: +p.hour * 60 + +p.minute };
}
/* a price or an hour is shown up to its `by` date and never after it */
const twFresh = (fact, day) => !!fact && day <= fact.by;
/* the hours of that weekday where the page gives them by day (`days`: 0 = Sunday); null = it says nothing about that day */
function twHours(h, dow){
  const d = h.days && Object.prototype.hasOwnProperty.call(h.days, dow) ? h.days[dow] : [h.o, h.c];
  return d && Object.assign({}, h, { o: d[0], c: d[1] });
}
/* one stop, now: closed all day (and for which holiday), not open yet, minutes left in the last hour, over for today; and the
   price and hours that may still be shown. A closed weekday or holiday warns even when the page behind it is old. */
function twStop(s, now, data){
  const h = data.holidays.days.find(x => x.d === now.day), k = h && h.k.replace(/\d$/, '');
  const hol = h && (s.shutHol || []).some(x => x === h.k || x === k) ? k : null;
  const shut = !!hol || (s.shutDays || []).indexOf(now.dow) >= 0, hours = twFresh(s.hours, now.day) ? twHours(s.hours, now.dow) : null;
  const mins = v => +v.slice(0, 2) * 60 + +v.slice(3), left = hours && !shut ? mins(hours.c) - now.min : null;
  return { shut: shut, hol: hol, price: twFresh(s.price, now.day) && s.price.tl || null, eur: twFresh(s.price, now.day) && s.price.eur || null, hours: hours,
    opens: left !== null && now.min < mins(hours.o), left: left !== null && left > 0 && left < 60 ? left : null, ended: left !== null && left <= 0 };
}
/* the saved progress, or a fresh walk when there is none or it cannot be read; `old`: ticked on an earlier day.
   The record is the walk they were last on, with the others under `more` (V6.6) */
const twAll = raw => { let v = null; try{ v = JSON.parse(raw); }catch(e){} return v && typeof v === 'object' ? [v].concat(Array.isArray(v.more) ? v.more : []).filter(x => x && typeof x.walk === 'string') : []; };
function twLoad(raw, w, day){
  const p = { walk: w.id, route: 'main', day: day, done: [], skip: [], old: false };
  const v = twAll(raw).find(x => x.walk === w.id);
  if(!v || !Object.prototype.hasOwnProperty.call(w.routes, v.route)) return p;
  const known = a => Array.isArray(a) ? a.filter((x, i) => typeof x === 'string' && Object.prototype.hasOwnProperty.call(w.stops, x) && a.indexOf(x) === i) : [];
  p.route = v.route; p.done = known(v.done); p.skip = known(v.skip).filter(x => p.done.indexOf(x) < 0);
  if(typeof v.day === 'string' && v.day < day && p.done.length + p.skip.length){ p.day = v.day; p.old = true; }
  return p;
}
const twKeep = (raw, p) => ({ walk: p.walk, route: p.route, day: p.day, done: p.done, skip: p.skip, more: twAll(raw).filter(x => x.walk !== p.walk).map(x => ({ walk: x.walk, route: x.route, day: x.day, done: x.done, skip: x.skip })) });
const twAhead = (w, p) => w.routes[p.route].stops.filter(x => p.done.indexOf(x) < 0 && p.skip.indexOf(x) < 0);
const twNext = (w, p) => twAhead(w, p)[0] || null;
/* the line, stop to stop past the skipped ones: already walked, the part to the next stop, the rest */
function twSegs(w, p){
  const kept = w.routes[p.route].stops.filter(x => p.skip.indexOf(x) < 0), next = twNext(w, p);
  return kept.slice(1).map((b, i) => { const key = kept[i] + '-' + b;
    return { key: key, m: w.legs[key].m, state: b === next ? 'next' : p.done.indexOf(b) >= 0 && p.done.indexOf(kept[i]) >= 0 ? 'done' : 'rest' }; });
}
/* the other walk, when fewer of its stops are closed today */
function twOther(data, w, p, now){
  const shut = r => w.routes[r].stops.filter(x => p.skip.indexOf(x) < 0 && p.done.indexOf(x) < 0 && twStop(w.stops[x], now, data).shut).length;
  return Object.keys(w.routes).find(r => r !== p.route && shut(r) < shut(p.route)) || null;
}
const twFriday = (w, p, now) => now.dow === 5 && twAhead(w, p).some(x => w.stops[x].mosque);
/* the day's tickets: every stop with one that is not skipped, and not closed today unless they have been in; tl and eur null = no confirmed price */
const twTickets = (data, w, p, now) => w.routes[p.route].stops.filter(id => p.skip.indexOf(id) < 0 && (w.stops[id].price || w.stops[id].ticket) && (p.done.indexOf(id) >= 0 || !twStop(w.stops[id], now, data).shut))
  .map(id => { const x = twStop(w.stops[id], now, data); return { id: id, tl: x.price, eur: x.eur }; });
/* metres between two points this close together, and from a point to a line */
const twM = (a, b) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * Math.cos(a[0] * Math.PI / 180));
function twOff2(at, line){
  let best = Infinity;
  for(let i = 1; i < line.length; i++){
    const a = line[i - 1], b = line[i], k = Math.cos(at[0] * Math.PI / 180), x = (b[1] - a[1]) * k, y = b[0] - a[0], n = x * x + y * y;
    const f = n ? Math.max(0, Math.min(1, ((at[1] - a[1]) * k * x + (at[0] - a[0]) * y) / n)) : 0;
    best = Math.min(best, twM(at, [a[0] + y * f, a[1] + (b[1] - a[1]) * f]));
  }
  return best;
}
/* what can be said without sending anything: too far to walk, the location too weak, at the stop, on the route; null = ask for the way */
function twWhere(at, acc, stop, line){
  const d = twM(at, stop);
  if(d - acc > 3000) return 'far';
  if(!(acc <= 60)) return 'weak';
  if(d <= 40) return 'at';
  return line && acc <= 40 && twOff2(at, line) <= 25 ? 'on' : null;
}
/* how far along the way it first meets the route's line; null when it never does before the stop */
function twJoin(way, line){
  let gone = 0;
  for(let i = 1; i < way.length; i++){
    const a = way[i - 1], b = way[i], m = twM(a, b), n = Math.max(1, Math.ceil(m / 5));
    for(let j = 0; j < n; j++) if(twOff2([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n], line) <= 12) return gone + m * j / n;
    gone += m;
  }
  return null;
}
/* ==WALK-PURE-END== */
/* a stop two walks share is written once, in the first; the other names that walk (V6.7) */
tourWalk.data.walks.forEach(w => Object.keys(w.stops).forEach(k => { if(typeof w.stops[k] === 'string') w.stops[k] = tourWalk.data.walks.find(x => x.id === w.stops[k]).stops[k]; }));

/* the panel (a sheet's content on a phone, a card on a computer) and the small map */
const twEl = (cls, id, role) => { const e = document.createElement('div'); e.className = cls; e.id = id; e.setAttribute('role', role); return e; };
const twPanel = twEl('card glass wk', 'walkPanel', 'region'); twPanel.setAttribute('aria-labelledby', 'walkTtl');
(IS_MOBILE ? mSheets.walk : document.body).appendChild(twPanel);
document.body.appendChild(twEl('walk-mini', 'walkMini', 'img'));

const twSay = o => o[lang] || o.en;
const twT = (k, v) => (tourWalk.data.ui[lang] || tourWalk.data.ui.en)[k].replace(/\{(\w)\}/g, (_, x) => v[x]);
const twNow = () => twClock(new Date());
const twDay = d => new Intl.DateTimeFormat(LOCALE[lang] || 'en-GB', { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' }).format(new Date(d + 'T00:00:00Z'));
const twTime = hm => new Intl.DateTimeFormat(LOCALE[lang] || 'en-GB', timeOpts({ hour:'2-digit', minute:'2-digit' })).format(new Date('2027-01-01T' + hm + ':00+03:00'));
const twTl = n => new Intl.NumberFormat(LOCALE[lang] || 'en-GB').format(n) + ' ₺';
function twDist(m){
  if(m >= 1000 || (unitSystem === 'imperial' && m >= 160)) return distStr(m / 1000);
  const ft = unitSystem === 'imperial', n = Math.round((ft ? m * 3.281 : m) / 10) * 10;
  return new Intl.NumberFormat(LOCALE[lang] || 'en-GB', { style:'unit', unit: ft ? 'foot' : 'meter', unitDisplay:'short' }).format(n);
}
/* a price as its page gives it, in lira or in euros; '' = none that may be shown */
const twCost = x => x.price !== null ? twTl(x.price) : x.eur ? dmCur(x.eur, 'EUR') : '';
/* the short line under a stop's name: what matters most today */
function twLine(s, now){
  const x = twStop(s, now, tourWalk.data), d = x.hours && x.hours.desk, bits = [];
  if(x.shut) return [twT('shut'), true];
  bits.push(s.kind ? twSay(s.kind) : twCost(x) || twT('door'));
  if(x.ended) bits.push(twT(d ? 'deskEnded' : 'ended', { t: twTime(x.hours.c) }));
  else if(x.left) bits.push(twT(d ? 'deskLeft' : 'left', { t: twTime(x.hours.c), n: x.left }));
  else if(x.opens) bits.push(twT(d ? 'deskOpens' : 'opens', { t: twTime(x.hours.o) }));
  else if(x.hours) bits.push(twTime(x.hours.o) + '–' + twTime(x.hours.c));
  return [bits.join(' · '), !!(x.ended || x.left || x.opens)];
}
const twNum = (id, cls) => { const p = tourWalk.p, done = p.done.indexOf(id) >= 0, next = twNext(tourWalk.w, p) === id;
  return '<i class="wk-n ' + (done ? 'done' : p.skip.indexOf(id) >= 0 ? 'skip' : next ? 'next' : '') + (cls || '') + '" aria-hidden="true">' + (done ? '✓' : tourWalk.w.routes[p.route].stops.indexOf(id) + 1) + '</i>'; };
const twBtn = (act, text, cls, stop) => '<button type="button" class="btn' + (cls || '') + '" data-wk="' + act + '"' + (stop ? ' data-wk-stop="' + stop + '"' : '') + '>' + svgEsc(text) + '</button>';
const twLink = (u, k) => '<a class="sp-link" href="' + svgEsc(u) + '" target="_blank" rel="noopener noreferrer">' + svgEsc(twT(k)) + '</a>';
/* price, hours, closed days, and where that was read and when: the same for a stop of a walk and for a place in Tourist mode */
function twFacts(s, now){
  const x = twStop(s, now, tourWalk.data), rows = [], row = (k, v) => rows.push('<div><dt>' + svgEsc(k) + '</dt><dd>' + v + '</dd></div>');
  if(s.price) row(twT('ticket'), svgEsc(twCost(x) || twT('door')));
  if(s.hours) row(twT(s.hours.desk ? 'desk' : 'hours'), svgEsc(x.hours ? twTime(x.hours.o) + '–' + twTime(x.hours.c) : twT('door')));
  const days = (s.shutDays || []).map(d => new Intl.DateTimeFormat(LOCALE[lang] || 'en-GB', { weekday:'long', timeZone:'UTC' }).format(new Date(Date.UTC(2027, 0, 3 + d))))
    .concat((s.shutHol || []).map(k => twSay(tourWalk.data.holidays.names[k.replace(/\d$/, '')]) + (/\d$/.test(k) ? ' (' + k.slice(-1) + ')' : '')));
  if(days.length) row(twT('closed'), svgEsc(days.join(', '))); else if(x.hours && x.hours.daily) row(twT('closed'), svgEsc(twT('every')));
  const f = s.hours || s.price || s.closed, links = [f ? svgEsc(twT('checked', { d: twDay(f.on) }) + (f.pub ? ' (' + twT('dated', { d: twDay(f.pub) }) + ')' : '')) + ' · ' + twLink(f.src, 'official') : '', s.about ? twLink(s.about, 'history') : ''].filter(Boolean);
  return (rows.length ? '<dl>' + rows.join('') + '</dl>' : '') +
    (links.length ? '<p class="wk-src">' + links.join(' · ') + '</p>' : '');
}
function twDetail(id, now){
  const p = tourWalk.p;
  return '<div class="wk-det"><p>' + svgEsc(twSay(tourWalk.w.stops[id].text)) + '</p>' + twFacts(tourWalk.w.stops[id], now) +
    '<div class="wk-acts">' + (p.done.indexOf(id) >= 0 ? twBtn('notyet', twT('notyet'), ' ghost', id) : twBtn('been', '✓ ' + twT('been'), '', id)) +
    (p.done.indexOf(id) >= 0 ? '' : p.skip.indexOf(id) >= 0 ? twBtn('putback', twT('putback'), ' ghost', id) : twBtn('skip', twT('skip'), ' ghost', id)) + '</div></div>';
}
function twWarnings(now){
  const { data, w, p } = tourWalk, out = [], other = twOther(data, w, p, now);
  twAhead(w, p).forEach(id => { const x = twStop(w.stops[id], now, data), v = { s: twSay(w.stops[id].name) };
    if(x.shut) out.push(svgEsc(x.hol ? twT('shutHol', Object.assign(v, { h: twSay(data.holidays.names[x.hol]) })) : twT('shutName', v))); });
  if(twFriday(w, p, now)) out.push(svgEsc(twT('friday')));
  if(now.day > data.holidays.to) out.push(svgEsc(twT('holOld', { d: twDay(data.holidays.to) })));
  return out.map(x => '<p class="wk-warn"><span aria-hidden="true">⚠</span><span>' + x + '</span></p>').join('') + (other ? '<div class="wk-acts">' + '<button type="button" class="btn ghost" data-wk="route" data-wk-stop="' + other + '">' + svgEsc(twSay(w.routes[other].use)) + '</button></div>' : '');
}
/* back to the route: `tourWalk.way` is null (a button), { k:'ask' } or what came of it */
const twLine2 = () => { const s = twSegs(tourWalk.w, tourWalk.p).find(x => x.state === 'next'); return s ? tourWalk.w.legs[s.key].p : null; };
function twWayHTML(next){
  const way = tourWalk.way, s = tourWalk.w.stops[next], name = twSay(s.name);
  if(!way) return '<div class="wk-acts">' + twBtn('back', '↩ ' + twT(twLine2() ? 'back' : 'toStart'), ' ghost') + '</div>';
  const maps = '<p class="wk-src">' + twLink('https://www.google.com/maps/dir/?api=1&destination=' + s.at.join('%2C') + '&travelmode=walking', 'gmaps') + '</p>';
  if(way.k === 'ask') return '<div class="wk-way"><p>' + svgEsc(twT('backAsk')) + '</p><div class="wk-acts">' + twBtn('backgo', twT('backYes')) + twBtn('backoff', twT('notnow'), ' ghost') + '</div>' + maps + '</div>';
  const text = way.k === 'shown' ? twT(way.join > 20 && way.m - way.join > 50 ? 'shown' : 'shownTo', { s: name, d: twDist(way.m), j: twDist(way.join || 0) }) : twT(way.k, { s: name, d: twDist(way.d || 0) });
  return '<div class="wk-way' + (way.k === 'shown' ? ' on' : '') + '"><p role="status">' + svgEsc(text) + '</p>' + (way.k === 'wait' ? '' : '<div class="wk-acts">' + twBtn('backgo', twT(way.k === 'shown' ? 'update' : 'retry'), ' ghost') + twBtn('backoff', twT('hide'), ' ghost') + '</div>' +
    (way.k === 'shown' ? '<p class="wk-src">' + svgEsc(twT('by')) + ' · ' + twLink('https://www.openstreetmap.org/fixthemap', 'fix') + '</p>' : maps)) + '</div>';
}
function twWay(way){
  tourWalk.way = way; twPaint();
  if(way && way.k === 'shown') twFit();
  if(IS_MOBILE) setDragDetent(mSheets.walk, 'low');
}
/* forget the way, and anything still on its way here */
function twNoWay(){ tourWalk.way = null; tourWalk.run = (tourWalk.run || 0) + 1; }
async function twBack(){
  const { w, p } = tourWalk, id = twNext(w, p), stop = w.stops[id].at, line = twLine2();
  twNoWay(); const run = tourWalk.run, still = () => twShown() && run === tourWalk.run, say = (k, v) => { if(still()) twWay(Object.assign({ k: k }, v)); };
  if(!geoSupported()) return say('noloc');
  say('wait');
  const pos = await new Promise(ok => navigator.geolocation.getCurrentPosition(ok, e => ok({ no: e && e.code }), { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }));
  if(!still()) return;
  if(!pos.coords) return say(pos.no === 1 ? 'denied' : 'noloc');
  const at = [pos.coords.latitude, pos.coords.longitude], acc = pos.coords.accuracy;
  geoPos = { lat: at[0], lng: at[1], acc: acc }; renderGeo();
  const here = twWhere(at, acc, stop, line);
  if(here) return say(here, { d: here === 'far' ? twM(at, stop) : acc });
  Object.keys(footCache).forEach(k => { if(!footCache[k]) delete footCache[k]; });          // a try that failed must not answer this one
  const r = await Promise.race([fetchFoot(at, stop, true), new Promise(ok => setTimeout(ok, 15000))]);
  if(!still()) return;
  if(!r || r.pts.length < 2) return say('noway');
  if(twM(at, r.pts[0]) > 80 || twM(stop, r.pts[r.pts.length - 1]) > 80) return say('offmap');
  say('shown', { pts: r.pts, m: r.dist, join: line ? twJoin(r.pts, line) : null });
}
function twPaint(){
  const box = document.getElementById('walkPanel');
  if(document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-dm') === 'food') return;      // the minute refresh waits while they type
  const { w, p } = tourWalk, now = twNow(), stops = w.routes[p.route].stops, next = twNext(w, p), segs = twSegs(w, p);
  const act = document.activeElement, had = act && box.contains && box.contains(act) ? [act.getAttribute('data-wk'), act.getAttribute('data-wk-stop'), act.getAttribute('data-dm')] : null;
  let head;
  if(p.old) head = '<p class="wk-ask">' + svgEsc(twT('ask', { d: twDay(p.day) })) + '</p><div class="wk-acts">' + twBtn('carry', twT('carry')) + twBtn('fresh', twT('again'), ' ghost') + '</div>';
  else if(!next) head = '<p class="wk-ask">' + (p.done.length ? '🎉 ' : '') + svgEsc(twT(p.done.length ? 'finished' : 'none')) + '</p><div class="wk-acts">' + twBtn('fresh', twT('again'), ' ghost') + '</div>';
  else {
    const seg = segs.find(s => s.state === 'next'), line = twLine(w.stops[next], now);
    head = '<button type="button" class="wk-big" data-wk="show" data-wk-stop="' + next + '">' + twNum(next) + '<span><b>' + svgEsc(twSay(w.stops[next].name)) + '</b><small' + (line[1] ? ' class="hot"' : '') + '>' + svgEsc(line[0]) + '</small></span><em>' +
      svgEsc(seg ? twT('about', { d: twDist(seg.m) }) : twT('start')) + '</em></button><div class="wk-acts">' + twBtn('been', '✓ ' + twT('been')) + twBtn('skip', twT('skip'), ' ghost') + '</div>' + twWayHTML(next) + twWarnings(now);
  }
  box.innerHTML = '<div class="wk-low"><div class="wk-top"><b id="walkTtl">' + svgEsc(twSay(w.name)) + '</b><span>' + svgEsc(next ? twT('count', { n: stops.indexOf(next) + 1, m: stops.length }) : twT('stops', { n: stops.length })) + '</span>' +
    '<button type="button" class="wk-x" data-wk="close" aria-label="' + svgEsc(twT('close')) + '">✕</button></div>' + head + '</div>' +
    '<p class="wk-sum">' + svgEsc(twT('stops', { n: stops.length - stops.filter(x => p.skip.indexOf(x) >= 0).length }) + ' · ' + twT('about', { d: twDist(segs.reduce((s, x) => s + x.m, 0)) })) + '</p>' +
    '<ol class="wk-list">' + stops.map(id => { const line = twLine(w.stops[id], now), open = tourWalk.sel === id, skip = p.skip.indexOf(id) >= 0, done = p.done.indexOf(id) >= 0;
      return '<li><button type="button" class="wk-row' + (skip ? ' skip' : '') + '" data-wk="open" data-wk-stop="' + id + '" aria-expanded="' + open + '">' + twNum(id) + '<span><b>' + svgEsc(twSay(w.stops[id].name)) + '</b><small' + (line[1] && !done && !skip ? ' class="hot"' : '') + '>' +
        svgEsc(skip ? twT('skipped') : line[0]) + '</small></span></button>' + (open ? twDetail(id, now) : '') + '</li>'; }).join('') + '</ol>' + (tmShown() ? tmWalkEnd() : dmHTML(twMoney())) +
    '<div class="wk-acts wk-foot">' + (p.route !== 'main' ? twBtn('route', twSay(w.routes.main.use), ' ghost', 'main') : '') + (p.done.length + p.skip.length ? twBtn('again', twT(tourWalk.armed ? 'sure' : 'again'), ' ghost') : '') + '</div>';
  if(had){ const f = [...box.querySelectorAll('[data-wk],[data-dm]')].find(b => ['data-wk', 'data-wk-stop', 'data-dm'].every((k, i) => b.getAttribute(k) === had[i])) || box.querySelector('.wk-low button'); if(f) f.focus({ preventScroll: true }); }
  const m = document.getElementById('walkMini');
  if(m){ const a = w.mini.at; m.setAttribute('aria-label', twT('mini'));
    m.innerHTML = '<svg viewBox="0 0 ' + w.mini.w + ' ' + w.mini.h + '" aria-hidden="true"><path d="' + w.mini.d + '"/><rect x="' + (a[0] - 3) + '" y="' + (a[1] - 3) + '" width="' + (a[2] - a[0] + 6) + '" height="' + (a[3] - a[1] + 6) + '" rx="2"/></svg>'; }
  twDraw();
}
const twMoney = () => ({ tickets: twTickets(tourWalk.data, tourWalk.w, tourWalk.p, twNow()).map(x => ({ name: twSay(tourWalk.w.stops[x.id].name), tl: x.tl, eur: x.eur })), day: twNow().day });
/* the line and the numbered dots, in a pane of their own above the faded map */
function twDraw(){
  const { w, p } = tourWalk;
  if(!tourWalk.layer){ map.createPane('walkPane').style.zIndex = 640; tourWalk.rd = L.svg({ pane:'walkPane', padding:0.5 }); tourWalk.layer = L.layerGroup();
    const far = () => document.body.classList.toggle('walk-far', map.getZoom() < 14); map.on('zoomend', far); far(); }
  tourWalk.layer.clearLayers();
  const segs = twSegs(w, p).sort((a, b) => (a.state === 'next') - (b.state === 'next'));
  ['wk-case', 'wk-ln'].forEach(c => segs.forEach(s => L.polyline(w.legs[s.key].p, { pane:'walkPane', renderer: tourWalk.rd, interactive: false, className: c + ' ' + s.state, weight: 5 }).addTo(tourWalk.layer)));
  if(tourWalk.way && tourWalk.way.pts) ['wk-case', 'wk-dots'].forEach(c => L.polyline(tourWalk.way.pts, { pane:'walkPane', renderer: tourWalk.rd, interactive: false, className: c, weight: 5 }).addTo(tourWalk.layer));
  w.routes[p.route].stops.forEach(id => {
    const s = w.stops[id], name = twSay(s.name);
    L.marker(s.at, { pane:'walkPane', alt: name, zIndexOffset: twNext(w, p) === id ? 500 : 0, icon: L.divIcon({ className:'wk-ic', iconSize:[30, 30], iconAnchor:[15, 15],
      html: twNum(id, ' map') + '<b class="wk-lb ' + ((w.right || []).indexOf(id) < 0 ? s.side : 'right') + '" dir="auto">' + svgEsc(name) + '</b>' }) }).on('click', () => twPick(id)).addTo(tourWalk.layer);
  });
}
/* the whole walk, or the part to the next stop once they are on their way, in the part of the map nothing covers */
function twFit(){
  const { w, p, way } = tourWalk, seg = twSegs(w, p).find(s => s.state === 'next'), pts = way && way.pts ? way.pts : seg && p.done.length ? w.legs[seg.key].p : w.routes[p.route].stops.map(x => w.stops[x].at);
  const bar = document.querySelector('.topbar'), top = bar ? bar.getBoundingClientRect().bottom : 60, side = 92;
  document.documentElement.style.setProperty('--walk-top', Math.round(top) + 'px');
  const low = IS_MOBILE && typeof dragHeights === 'function' ? dragHeights(mSheets.walk).low : 0;
  map.fitBounds(L.latLngBounds(pts), IS_MOBILE ? { paddingTopLeft:[side, top + 28], paddingBottomRight:[side, low + 24], maxZoom: 17 } : { paddingTopLeft:[420, 60], paddingBottomRight:[340, 60], maxZoom: 17 });
}
function twPick(id){
  tourWalk.sel = id; twPaint();
  if(IS_MOBILE) setDragDetent(mSheets.walk, 'high');
  const r = document.querySelector('#walkPanel .wk-det'); if(r) r.parentNode.scrollIntoView({ block:'start' });
}
function twSave(){ try{ localStorage.setItem('irn_tourwalk', JSON.stringify(twKeep(lsStr('irn_tourwalk'), tourWalk.p))); }catch(e){} }
/* a walk by its name, or the one a stop is on: the open one, else the first that has it on its usual route */
function twOpen(id, stop){
  const has = x => x.routes[x === tourWalk.w && twShown() ? tourWalk.p.route : 'main'].stops.indexOf(stop) >= 0, all = tourWalk.data.walks;
  const w = id ? all.find(x => x.id === id) : !stop ? all[0] : twShown() && has(tourWalk.w) ? tourWalk.w : all.find(has); if(!w) return;
  if(twShown() && tourWalk.w !== w) twOff();
  if(!twShown()){
    if(currentTab !== 'active') setTab('active');
    leaveTrip(); closeAllPanels(); map.closePopup();
    const c = map.getCenter();
    Object.assign(tourWalk, { on: true, w: w, p: twLoad(lsStr('irn_tourwalk'), w, twNow().day), sel: null, armed: false, way: null, back: { lat: c.lat, lng: c.lng, z: map.getZoom() } });
    document.body.classList.add('walk-on');
    twPaint(); tourWalk.layer.addTo(map);
    if(IS_MOBILE) openSheet('walk'); else document.getElementById('walkPanel').classList.add('show');
    renderOverlay(performance.now()); twFit();
    if(!IS_MOBILE) navReconcile();
  }
  if(stop && w.routes[tourWalk.p.route].stops.indexOf(stop) >= 0) twPick(stop);
}
/* the map as it was. `byTab`: setTab() is already rebuilding it */
function twEnd(byTab){
  tourWalk.on = false; twNoWay();
  if(!geoActive){ geoPos = null; geoLayer.clearLayers(); }                    // the dot was only for the way back
  document.body.classList.remove('walk-on'); document.getElementById('walkPanel').classList.remove('show');
  map.removeLayer(tourWalk.layer); map.setView({ lat: tourWalk.back.lat, lng: tourWalk.back.lng }, tourWalk.back.z, { animate: false });
  if(!byTab) setTab(currentTab); else if(IS_MOBILE) openSheet(null);
}
function twClose(){ if(IS_MOBILE) openSheet(null); else { twOff(); navReconcile(); } }
twPanel.addEventListener('click', e => {
  const b = e.target.closest('[data-wk]'); if(!b || !twShown()) return;
  const act = b.getAttribute('data-wk'), p = tourWalk.p, id = b.getAttribute('data-wk-stop') || twNext(tourWalk.w, p), off = k => { p[k] = p[k].filter(x => x !== id); };
  if(act === 'close'){ twClose(); return; }
  if(act === 'show'){ twPick(id); return; }
  if(act === 'back'){ if(tourWalk.asked) twBack(); else twWay({ k:'ask' }); return; }
  if(act === 'backgo'){ tourWalk.asked = true; twBack(); return; }
  if(act === 'backoff'){ twNoWay(); twWay(null); twFit(); return; }
  if(act === 'open'){ tourWalk.sel = tourWalk.sel === id ? null : id; twPaint(); return; }
  if(act === 'again' && !tourWalk.armed){ tourWalk.armed = true; twPaint(); return; }
  tourWalk.armed = false; twNoWay();
  if(act === 'been'){ off('skip'); off('done'); p.done.push(id); }
  if(act === 'notyet') off('done');
  if(act === 'skip'){ off('skip'); p.skip.push(id); }
  if(act === 'putback') off('skip');
  if(act === 'route') p.route = id;
  if(act === 'again' || act === 'fresh'){ p.done = []; p.skip = []; p.route = 'main'; }
  if(act !== 'open') tourWalk.sel = null;
  p.old = false; p.day = twNow().day;
  twSave(); twPaint(); twFit();
  if(IS_MOBILE) setDragDetent(mSheets.walk, mSheets.walk.dataset.detent === 'high' && b.closest('.wk-list') ? 'high' : 'low');
});
dmBind(tourWalk.data.money, twPanel, twMoney, () => { if(twShown()) twPaint(); });
