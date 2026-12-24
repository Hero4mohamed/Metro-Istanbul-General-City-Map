/* ===========================================================================
   THE DAY TOTAL (V6.4): tickets + rides + food, in ₺ and in the visitor's own currency
   Fetched with the tourist walk (walk.js), but it knows nothing about walks: any screen can show it by giving dmBind() a box, the day's
   tickets and a way to repaint. Its words, currencies and the price of a new card are `money` in walks.json.
   RULES: a price nobody confirmed is named, never guessed; food is the visitor's own number and we suggest none; the ₺ amount is the
   real one, the other currency is a guide with its date on it. The rates come from Frankfurter, only after the visitor picked a currency
   and opened the total, at most once a day, and the request is the same for everyone, so it does not tell which currency was picked.
   =========================================================================== */
"use strict";
/* ==DAY-PURE-START== */
const DM_RATE_DAYS = 30;                                            // an older rate is not shown: the lira moves too much
const dmCents = n => Math.round(n * 100) / 100;
/* tickets: [{ name, tl, eur }], both null = no confirmed price today; eur = the official price is in euros (V6.5), kept apart from the ₺ sum */
function dmTotal(x){
  const tickets = x.tickets.reduce((s, a) => s + (a.tl || 0), 0), eur = dmCents(x.tickets.reduce((s, a) => s + (a.eur || 0), 0)), rides = dmCents(x.ride * x.rides);
  return { tickets: tickets, rides: rides, food: x.food || 0, eur: eur, tl: dmCents(tickets + rides + (x.food || 0)), without: x.tickets.filter(a => a.tl === null && !a.eur).map(a => a.name) };
}
/* what they typed, in whole lira: 1.250 and 1,250 are the same, a tail of one or two digits is kuruş; null = nothing usable */
function dmFood(v){
  const s = String(v).replace(/[\u0660-\u0669]/g, c => c.charCodeAt(0) - 0x660).replace(/[^\d.,]/g, '').replace(/[.,]\d{0,2}$/, '').replace(/[.,]/g, '');
  return /^\d{1,6}$/.test(s) ? +s : null;
}
/* what is kept on this phone, or a fresh start when it is missing or broken */
function dmSaved(raw, list){
  let v = null; try{ v = JSON.parse(raw); }catch(e){}
  v = v && typeof v === 'object' ? v : {};
  return { rides: Number.isInteger(v.rides) && v.rides >= 0 && v.rides <= 20 ? v.rides : 2, food: Number.isInteger(v.food) && v.food >= 0 && v.food <= 999999 ? v.food : null, cur: list.indexOf(v.cur) >= 0 ? v.cur : '' };
}
/* the service's answer, row by row; a row that is not a plain rate for a currency we asked for is dropped */
function dmRead(rows, list){
  const r = {};
  if(Array.isArray(rows)) rows.forEach(x => { if(x && x.base === 'TRY' && list.indexOf(x.quote) >= 0 && typeof x.rate === 'number' && isFinite(x.rate) && x.rate > 0 && /^\d{4}-\d\d-\d\d$/.test(x.date)) r[x.quote] = [x.rate, x.date]; });
  return Object.keys(r).length ? r : null;
}
/* the rate that may be shown today, or null */
function dmRate(saved, cur, day){
  const x = saved && saved.r && Object.prototype.hasOwnProperty.call(saved.r, cur) ? saved.r[cur] : null;
  if(!Array.isArray(x) || !(x[0] > 0) || !/^\d{4}-\d\d-\d\d$/.test(x[1])) return null;
  const age = (Date.parse(day) - Date.parse(x[1])) / 864e5;
  return age <= DM_RATE_DAYS && age >= -1 ? { v: x[0], on: x[1] } : null;
}
/* ==DAY-PURE-END== */

const dayMoney = { data: null, open: false, v: null, rates: null, busy: false, failed: false };
const dmT = (k, v) => (dayMoney.data.ui[lang] || dayMoney.data.ui.en)[k].replace(/\{(\w)\}/g, (_, x) => v[x]);
const dmLoc = () => LOCALE[lang] || 'en-GB';
const dmTl = n => new Intl.NumberFormat(dmLoc(), Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' ₺';
const dmCur = (n, cur) => { const d = n >= 20 ? 0 : n >= 1 ? 1 : 3; return new Intl.NumberFormat(dmLoc(), { style:'currency', currency: cur, minimumFractionDigits: 0, maximumFractionDigits: d }).format(n); };
const dmDate = d => new Intl.DateTimeFormat(dmLoc(), { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' }).format(new Date(d + 'T00:00:00Z'));
/* one ride on the card chosen in Settings, first boarding, no transfer discount */
function dmRide(){ const c = cardDef(); return { tl: c.unlimited ? 0 : c.base, name: c.label || '', covered: !!c.unlimited }; }
function dmKeep(){ try{ localStorage.setItem('irn_daymoney', JSON.stringify(dayMoney.v)); }catch(e){} }

/* the rates: one request a day, for the whole list */
async function dmFetch(day, paint){
  const m = dayMoney; if(!m.v.cur || m.busy || (m.rates && m.rates.got === day)) return;
  m.busy = true; m.failed = false; paint();
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12000);
  try{
    const a = await fetch('https://api.frankfurter.dev/v2/rates?base=TRY&quotes=' + m.data.currencies.join(','), { signal: stop.signal, credentials:'omit', referrerPolicy:'no-referrer' });
    const r = a.ok ? dmRead(await a.json(), m.data.currencies) : null; if(!r) throw 0;
    m.rates = { got: day, r: r }; try{ localStorage.setItem('irn_rates', JSON.stringify(m.rates)); }catch(e){}
  }catch(e){ m.failed = true; }
  clearTimeout(timer); m.busy = false; paint();
}

const dmWith = (tl, eur) => dmTl(tl) + (eur ? ' + ' + dmCur(eur, 'EUR') : '');
/* the amounts: the only part that changes while they type */
function dmSums(x){
  const m = dayMoney, ride = dmRide(), sum = dmTotal({ tickets: x.tickets, ride: ride.tl, rides: m.v.rides, food: m.v.food }), rate = m.v.cur ? dmRate(m.rates, m.v.cur, x.day) : null;
  /* tickets priced in euros join the visitor's own currency only when there is a fresh rate for the euro too */
  const euro = sum.eur ? dmRate(m.rates, 'EUR', x.day) : null, all = !sum.eur ? sum.tl : euro ? sum.tl + sum.eur / euro.v : null;
  return { sum: sum, ride: ride, rate: rate, tl: dmWith(sum.tl, sum.eur), other: rate && all !== null ? '≈ ' + dmCur(all * rate.v, m.v.cur) : '' };
}
function dmHTML(x){
  const m = dayMoney, s = dmSums(x), row = (k, v, note) => '<div class="dm-row"><span>' + svgEsc(k) + (note ? '<small>' + note + '</small>' : '') + '</span>' + v + '</div>';
  const small = s.sum.without.length ? dmT('without', { s: new Intl.ListFormat(dmLoc(), { type:'conjunction' }).format(s.sum.without) }) : m.open ? '' : dmT('tap');
  let out = '<section class="dm"><button type="button" class="dm-head" data-dm="open" aria-expanded="' + m.open + '"><span><b>' + svgEsc(dmT('day')) + '</b>' + (small ? '<small>' + svgEsc(small) + '</small>' : '') + '</span><em><bdi data-dm-out="tl">' + svgEsc(s.tl) + '</bdi><bdi data-dm-out="other">' + svgEsc(s.other) + '</bdi></em></button>';
  if(!m.open) return out + '</section>';
  const names = new Intl.DisplayNames(dmLoc(), { type:'currency' }), step = (k, sign, off) => '<button type="button" class="dm-step" data-dm="' + k + '" aria-label="' + svgEsc(dmT(k)) + '"' + (off ? ' disabled' : '') + '>' + sign + '</button>';
  out += row(dmT('tickets'), '<bdi>' + svgEsc(dmWith(s.sum.tickets, s.sum.eur)) + '</bdi>', svgEsc(x.tickets.filter(a => a.tl !== null || a.eur).map(a => a.name).join(' · '))) +
    row(dmT('rides'), '<span class="dm-count">' + step('less', '−', !m.v.rides) + '<b aria-live="polite">' + m.v.rides + '</b>' + step('more', '+', m.v.rides >= 20) + '</span><bdi>' + svgEsc(dmTl(s.sum.rides)) + '</bdi>', svgEsc(s.ride.covered ? dmT('covered', { c: s.ride.name }) : dmT('card', { c: s.ride.name, n: dmTl(s.ride.tl) }))) +
    row(dmT('food'), '<span class="dm-food"><input type="text" inputmode="numeric" maxlength="7" autocomplete="off" data-dm="food" aria-label="' + svgEsc(dmT('food')) + ' (₺)" value="' + (m.v.food === null ? '' : m.v.food) + '"> ₺</span>', svgEsc(dmT('foodHint'))) +
    row(dmT('show'), '<select data-dm="cur" aria-label="' + svgEsc(dmT('show')) + '"><option value="">' + svgEsc(dmT('only')) + '</option>' + m.data.currencies.map(c => [names.of(c), c]).sort((a, b) => a[0].localeCompare(b[0], dmLoc())).map(c => '<option value="' + c[1] + '"' + (c[1] === m.v.cur ? ' selected' : '') + '>' + svgEsc(c[0]) + ' (' + c[1] + ')</option>').join('') + '</select>');
  const notes = [];
  if(m.v.cur) notes.push(svgEsc(s.rate ? dmT('rate', { a: dmTl(1000), b: dmCur(1000 * s.rate.v, m.v.cur), d: dmDate(s.rate.on) }) : dmT(m.busy ? 'getting' : 'norate')) + (s.rate || m.busy ? '' : ' <button type="button" class="dm-again" data-dm="again">' + svgEsc(dmT('again')) + '</button>'));
  const card = m.data.card; if(x.day <= card.by && !s.ride.covered) notes.push(svgEsc(dmT('newcard', { n: dmTl(card.tl), d: dmDate(card.on) })) + ' <a class="sp-link" href="' + svgEsc(card.src) + '" target="_blank" rel="noopener noreferrer">' + svgEsc(dmT('official')) + '</a>');
  return out + notes.map(n => '<p class="dm-note">' + n + '</p>').join('') + '</section>';
}
/* data: `money` in walks.json. box: where dmHTML() is shown. get(): { tickets, day } now. paint(): draw that screen again */
function dmBind(data, box, get, paint){
  const m = dayMoney;
  if(!m.data){ m.data = data; m.v = dmSaved(lsStr('irn_daymoney'), data.currencies); try{ m.rates = JSON.parse(lsStr('irn_rates')); }catch(e){} }
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-dm]'), act = b && b.getAttribute('data-dm'); if(!act || act === 'food' || act === 'cur') return;
    if(act === 'open') m.open = !m.open;
    if(act === 'less') m.v.rides = Math.max(0, m.v.rides - 1);
    if(act === 'more') m.v.rides = Math.min(20, m.v.rides + 1);
    if(act === 'less' || act === 'more') dmKeep();
    paint(); if(m.open && (act === 'open' || act === 'again')) dmFetch(get().day, paint);
  });
  /* typing must not redraw the box they are typing in */
  box.addEventListener('input', e => {
    if(e.target.getAttribute('data-dm') !== 'food') return;
    m.v.food = dmFood(e.target.value); dmKeep();
    const s = dmSums(get()); ['tl', 'other'].forEach(k => { const o = box.querySelector('[data-dm-out="' + k + '"]'); if(o) o.textContent = s[k]; });
  });
  box.addEventListener('change', e => {
    if(e.target.getAttribute('data-dm') !== 'cur') return;
    m.v.cur = data.currencies.indexOf(e.target.value) >= 0 ? e.target.value : ''; dmKeep(); paint(); dmFetch(get().day, paint);
  });
}
