/* ===========================================================================
   V6.0 Wave 1a: the Türkiye picker. A full-screen layer over the map:
     country  the seven regions, each glowing gently; a search box; Home and Recent chips; the regions as a list
     region   one GPU transform zooms into the region (0.5 s, ease-out); province borders, names and coverage dots fade in;
              the region's provinces as a list under the map (big tap targets for Yalova, Kilis…)
     province a short zoom-and-fade, then the app reloads on that province (switchCity); the data starts loading on finger-down
   Drawn as inline SVG from transit_data/province-map.json (fetched once, kept by the worker), so it works offline. The map
   is always left-to-right, even in Arabic. Pure parts (search, decoding) are in 24c-province-search.js.
   Ways in, Back and the first-run picker: 24d below (V6.0 Wave 1a Task 6).
   =========================================================================== */
/* V6.0.1 (Neon's audit): Central Anatolia a cleaner amber, Southeastern a terracotta coral, the Aegean a warmer green apart from the Black Sea's teal */
const PP_REGION_COLOR = { marmara: '#38BDF8', ege: '#86EFAC', akdeniz: '#F472B6', ic_anadolu: '#FCD34D', karadeniz: '#2DD4BF',
  dogu_anadolu: '#A78BFA', guneydogu_anadolu: '#FB7A5A' };
const PP_TIER_COLOR = { 1: '#34D399', 2: '#2DD4BF', 3: '#FBBF24', 4: '#64748B' };
/* a region's colour as CSS variables: the line itself, a faint fill (22 %) and a stronger one for hover (40 %); hex + alpha rather than
   color-mix(), which older Android browsers do not draw */
const ppColours = r => '--rc:' + PP_REGION_COLOR[r] + ';--rcf:' + PP_REGION_COLOR[r] + '38;--rch:' + PP_REGION_COLOR[r] + '66';
let ppTopo = null, ppLoading = null, ppLevel = 'closed', ppRegion = null, ppOpener = null, ppBox = null, ppExtent = null, ppSwitchTo = null;
/* V6.0 Wave 1a.2: the rider's own zoom (buttons, wheel, pinch, drag), on top of the level's view; ppDragged stops a drag being a tap */
let ppZ = { k: 1, x: 0, y: 0 }, ppDragged = false;
/* Back: the app's own Back system (21-history.js) watches the picker as two layers, the picker and its region level (the class
   pp-region), so hardware Back steps out level by level and never leaves the app; Escape does the same here */
const ppReduce = () => document.body.classList.contains('reduce-motion') || !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

function ppLoad() {
  if (ppTopo) return Promise.resolve(ppTopo);
  if (!ppLoading) ppLoading = fetch('transit_data/province-map.json?v=' + BUILD)
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(j => (ppTopo = j))
    .catch(e => { ppLoading = null; throw e; });
  return ppLoading;
}
/* a province's name in the app's language (the map file has all four; the stub has the Turkish one) */
function ppName(slug) {
  const m = ppTopo && ppTopo.meta && ppTopo.meta[slug];
  return (m && m.names && (m.names[lang] || m.names.tr)) || (CITIES[slug] && CITIES[slug].label) || slug;
}
function ppRecent() {
  try { const a = JSON.parse(localStorage.getItem('irn_recent_prov') || '[]'); return Array.isArray(a) ? a.filter(cityKnown) : []; }
  catch (e) { return []; }
}
function ppHome() {
  try { return (typeof homePlace !== 'undefined' && homePlace && ppTopo && typeof homePlace.lat === 'number') ? provAt(ppTopo, [homePlace.lat, homePlace.lng]) : null; }
  catch (e) { return null; }
}
const ppEl = id => document.getElementById(id);

function ppBuild(root) {
  root.innerHTML =
    '<div class="pp-head">' +
      '<nav class="pp-crumb"><button type="button" class="pp-crumb-tr" id="ppCrumbTr"></button>' +
      '<span class="pp-crumb-sep" aria-hidden="true">›</span><span class="pp-crumb-reg" id="ppCrumbReg"></span></nav>' +
      '<h2 class="pp-title" id="ppTitle"></h2>' +
      '<button type="button" class="pp-x" id="ppClose">✕</button>' +
    '</div>' +
    '<p class="pp-sub" id="ppSub"></p>' +
    '<div class="pp-search"><input id="ppQ" type="search" autocomplete="off" spellcheck="false" enterkeyhint="go">' +
      '<ul id="ppHits" class="pp-hits" role="listbox"></ul></div>' +
    '<div class="pp-chips" id="ppChips"></div>' +
    '<div class="pp-stage" id="ppStage"><svg id="ppSvg" class="pp-svg" dir="ltr" preserveAspectRatio="xMidYMid meet" focusable="false">' +
      '<g id="ppUser" class="pp-user"><g id="ppWorld" class="pp-world"><g id="ppProv"></g><g id="ppOut"></g><g id="ppDots"></g><g id="ppLabels"></g></g></g></svg>' +
      '<div class="pp-zoom"><button type="button" id="ppZin">+</button><button type="button" id="ppZout">−</button><button type="button" id="ppZreset">⤢</button></div>' +
      '<p class="pp-fail" id="ppFail" hidden></p></div>' +
    '<div class="pp-legend" id="ppLegend"></div>' +
    '<div class="pp-strip" id="ppStrip" role="list"></div>';
  root.dataset.built = '1';
  ppEl('ppClose').addEventListener('click', () => closeProvincePicker());
  ppEl('ppCrumbTr').addEventListener('click', () => { if (ppLevel === 'region') ppBack(); });
  const q = ppEl('ppQ');
  q.addEventListener('input', () => ppSearch(q.value));
  q.addEventListener('keydown', e => {
    if (e.key === 'Escape' && q.value) { e.preventDefault(); e.stopPropagation(); q.value = ''; ppSearch(''); return; }   // the search first, the picker after
    if (e.key === 'Enter') { const first = ppEl('ppHits').querySelector('button[data-slug]'); if (first) ppPick(first.dataset.slug); } });
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); ppBack(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('pp-p')) { e.preventDefault(); ppActivate(e.target.dataset.slug); }
  });
  /* the province's data starts loading on finger-down: the worker keeps it, so the reload finds it warm */
  root.addEventListener('pointerdown', e => {
    const t = e.target && e.target.closest && e.target.closest('[data-slug]');
    if (t && t.dataset.slug !== CITY_ID) fetch('transit_data/city-' + t.dataset.slug + '.json?v=' + BUILD + '&pre=1').catch(() => {});
  });
  ppZoomControls();
  root.addEventListener('click', e => {
    if (ppDragged) { ppDragged = false; return; }   // the end of a drag, not a tap
    const t = e.target && e.target.closest && e.target.closest('[data-slug],[data-region-pick]');
    if (!t) return;
    if (t.dataset.regionPick) ppShowRegion(t.dataset.regionPick);
    else if (t.classList.contains('pp-p')) ppActivate(t.dataset.slug);
    else ppPick(t.dataset.slug);
  });
}

/* the words, in the app's language (again on every open: the language may have changed) */
function ppWords() {
  ppEl('ppTitle').textContent = t('provPickTitle');
  ppEl('ppCrumbTr').textContent = t('provCountry');
  ppEl('ppClose').setAttribute('aria-label', t('provClose'));
  ppEl('ppQ').setAttribute('placeholder', t('provSearch'));
  ppEl('ppQ').setAttribute('aria-label', t('provSearch'));
  for (const [id, k] of [['ppZin', 'provZoomIn'], ['ppZout', 'provZoomOut'], ['ppZreset', 'provZoomReset']]) { ppEl(id).setAttribute('aria-label', t(k)); ppEl(id).title = t(k); }
  /* V6.0.1: what the green province is, and what the dots mean */
  const first = (ppEl('provPicker').dataset.reason === 'first');
  ppEl('ppSub').textContent = first ? t('ppSubFirst') : t('ppSubCurrent').replace('{p}', ppName(CITY_ID));
  ppEl('ppLegend').innerHTML = [1, 2, 3, 4].map(n => '<span><i aria-hidden="true" style="background:' + PP_TIER_COLOR[n] + '"></i>' + svgEsc(t('ppLegend' + n)) + '</span>').join('');
}

/* V6.0.1 (final review): each province's label point, worked out by build.cjs with 24c's provLabelPoint (it took about a second of
   the A02's main thread when the picker first opened) */
const PROV_LABELS = __PROV_LABELS_JSON__;
function ppDraw(topo) {
  const svg = ppEl('ppSvg');
  if (svg.dataset.drawn) return;
  svg.setAttribute('viewBox', topo.viewBox);
  let prov = '', out = '', dots = '', labels = '';
  const lp = {};   // V6.0.1: each province's visual centre, worked out once
  for (const slug of Object.keys(topo.provinces)) {
    const m = topo.meta[slug] || {}, region = m.region || (CITIES[slug] && CITIES[slug].region);
    prov += '<path class="pp-p' + (slug === CITY_ID ? ' pp-cur' : '') + '" data-slug="' + slug + '" data-region="' + region + '" role="button" tabindex="-1" ' +
      'style="' + ppColours(region) + '" d="' + provPath(topo, slug) + '"></path>';
    if (m.center) {
      const c = (lp[slug] = PROV_LABELS[slug] || provLabelPoint(provRings(topo, slug))), tier = (CITIES[slug] && CITIES[slug].tier) || 4;   // V6.0.1: the visual centre, not the capital
      dots += '<circle class="pp-dot" data-region="' + region + '" cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="3" fill="' + PP_TIER_COLOR[tier] + '"></circle>';
      labels += '<text class="pp-pl" data-region="' + region + '" data-for="' + slug + '" x="' + c[0].toFixed(1) + '" y="' + (c[1] - 5).toFixed(1) + '"></text>';
    }
  }
  for (const r of PROV_REGIONS) {
    out += '<path class="pp-ro" data-region="' + r + '" style="' + ppColours(r) + '" d="' + provPath(topo, topo.regions[r] || []) + '"></path>';
    const [cx, cy] = provRegionLabelAt(topo, r, lp);   // V6.0.1: always inside the region
    labels += '<text class="pp-rl" data-region-label="' + r + '" x="' + cx.toFixed(1) + '" y="' + cy.toFixed(1) + '"></text>';
  }
  ppEl('ppProv').innerHTML = prov; ppEl('ppOut').innerHTML = out; ppEl('ppDots').innerHTML = dots; ppEl('ppLabels').innerHTML = labels;
  const vb = topo.viewBox.split(' ').map(Number);
  ppExtent = [vb[0], vb[1], vb[0] + vb[2], vb[1] + vb[3]];       // Türkiye in map units
  ppFitView();
  svg.dataset.drawn = '1';
}
function ppLabelWords() {
  document.querySelectorAll('#ppLabels .pp-pl').forEach(el => { el.textContent = ppName(el.dataset.for); });
  document.querySelectorAll('#ppLabels .pp-rl').forEach(el => { el.textContent = t(PROV_REGION_KEY[el.dataset.regionLabel]); });
  document.querySelectorAll('#ppProv .pp-p').forEach(el => {
    el.setAttribute('aria-label', ppName(el.dataset.slug) + (el.dataset.slug === CITY_ID ? ' · ' + t('provHere') : ''));
  });
}

/* the drawing area in map units, the shape of the stage on screen: 1000 wide, as tall as the stage is (so a zoom fills it) */
function ppFitView() {
  const svg = ppEl('ppSvg'), b = svg.getBoundingClientRect();
  const h = b.width > 0 && b.height > 0 ? Math.round(1000 * b.height / b.width) : 427;
  svg.setAttribute('viewBox', '0 0 1000 ' + h);
  if (b.width > 0) svg.style.setProperty('--pp-u', (1000 / b.width).toFixed(4));
  ppBox = [0, 0, 1000, h];
}
/* one transform on the map group: the whole country, or a region's box with a little room around it */
function ppZoomTo(box, ms) {
  const world = ppEl('ppWorld');
  if (!ppBox || !world) return;
  const W = ppBox[2] - ppBox[0], H = ppBox[3] - ppBox[1];
  const w = (box[2] - box[0]) * 1.15, h = (box[3] - box[1]) * 1.15;
  const s = Math.min(W / w, H / h), cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
  const tx = W / 2 - cx * s, ty = H / 2 - cy * s;
  const to = 'translate(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px) scale(' + s.toFixed(4) + ')';
  world.style.setProperty('--pp-s', s.toFixed(4));
  world.style.transition = ppMotionTransition(ms) + (ppReduce() ? '' : ', --pp-s ' + ms + 'ms cubic-bezier(.2,.7,.2,1)');
  if (ppReduce() && ms > 0) {            // a short cross-fade instead of a zoom: fade out, jump, fade in
    world.style.opacity = '0';
    requestAnimationFrame(() => { world.style.transform = to; world.style.opacity = '1'; });
  } else world.style.transform = to;
}
/* the transform's transition (Task 6 makes this a short cross-fade under reduce-motion) */
function ppMotionTransition(ms) { return provTransition(ms, ppReduce()); }

function ppShowCountry() {
  const root = ppEl('provPicker');
  ppLevel = 'country'; ppRegion = null;   // first: ppUserReset reads the level for the − and ⤢ buttons (V6.0.1, as in ppShowRegion)
  ppUserReset();
  root.dataset.level = 'country';
  root.classList.remove('pp-region');
  ppEl('ppCrumbReg').textContent = '';
  if (ppExtent) ppZoomTo(ppExtent, 500);
  document.querySelectorAll('#ppProv .pp-p').forEach(el => el.setAttribute('tabindex', '-1'));
  ppRegionStrip();
  ppChips();
}
/* the regions as a list too: the keyboard and screen-reader way in, and the way in when the map could not load */
function ppRegionStrip() {
  ppEl('ppStrip').innerHTML = PROV_REGIONS.map(r => '<button type="button" class="pp-chip pp-reg" role="listitem" data-region-pick="' + r + '" style="' + ppColours(r) + '">' +
    '<span class="pp-rdot" aria-hidden="true"></span>' + svgEsc(t(PROV_REGION_KEY[r])) + '</button>').join('');
}
/* V6.0.3: an open picker follows a language change */
function ppRelocalise() {
  if (!ppEl('ppTitle')) return;
  ppWords(); ppLabelWords(); ppChips();
  if (ppLevel === 'country') ppRegionStrip();
  else if (ppLevel === 'region') ppEl('ppCrumbReg').textContent = t(PROV_REGION_KEY[ppRegion]);
}
function ppShowRegion(region) {
  const root = ppEl('provPicker');
  ppLevel = 'region'; ppRegion = region;   // first: ppUserReset reads the level for the − and ⤢ buttons (V6.0.1)
  ppUserReset();
  root.dataset.level = 'region'; root.dataset.region = region;
  root.classList.add('pp-region');
  ppEl('ppCrumbReg').textContent = t(PROV_REGION_KEY[region]);
  if (ppTopo) ppZoomTo(provBox(ppTopo, Object.keys(ppTopo.provinces).filter(s => (ppTopo.meta[s] || {}).region === region)), 500);
  document.querySelectorAll('#ppProv .pp-p').forEach(el => el.setAttribute('tabindex', el.dataset.region === region ? '0' : '-1'));
  const strip = regionStrip(CITIES, region, trCmp);
  ppEl('ppStrip').innerHTML = strip.map(s => '<button type="button" class="pp-chip pp-prov' + (s === CITY_ID ? ' pp-cur' : '') + '" role="listitem" data-slug="' + s + '">' +
    '<span class="pp-tier" style="background:' + PP_TIER_COLOR[CITIES[s].tier || 4] + '"></span>' + svgEsc(ppName(s)) + '<span class="pp-plate">' + svgEsc(CITIES[s].plate || '') + '</span></button>').join('');
  ppDeclutter(ppReduce() ? 150 : 560);   // V6.0.1: after the zoom has landed
}
/* V6.0.1: names that would overlap on screen (Ankara and Kırıkkale, Nevşehir and Kayseri): the bigger province keeps its name, the
   smaller one shows only its dot (and stays in the list below). Measured on screen, so it follows the zoom. */
function ppDeclutter(after) {
  clearTimeout(ppDeclutter.t);
  ppDeclutter.t = setTimeout(() => {
    const els = [...document.querySelectorAll('#ppLabels .pp-pl')];
    els.forEach(el => el.classList.remove('pp-hide'));
    if (ppLevel !== 'region' || !ppTopo) return;
    const mine = els.filter(el => el.dataset.region === ppRegion);
    const area = el => { const b = provBox(ppTopo, [el.dataset.for]); return (b[2] - b[0]) * (b[3] - b[1]); };
    mine.sort((a, b) => area(b) - area(a));
    const boxes = mine.map(el => { const r = el.getBoundingClientRect(); return { x0: r.left - 2, y0: r.top - 1, x1: r.right + 2, y1: r.bottom + 1 }; });
    for (const i of provDeclutter(boxes)) mine[i].classList.add('pp-hide');
  }, after || 0);
}
/* a tap on the map: at country level a province stands for its region; at region level it opens */
function ppActivate(slug) {
  const region = CITIES[slug] && CITIES[slug].region;
  if (ppLevel === 'country' || region !== ppRegion) { ppShowRegion(region); return; }
  ppPick(slug);
}
function ppBack() {
  if (provBackStep(ppLevel) === 'country') ppShowCountry(); else closeProvincePicker();
}

function ppChips() {
  const chips = [], home = ppHome();
  if (home) chips.push('<button type="button" class="pp-chip pp-home" data-slug="' + home + '">⌂ ' + svgEsc(t('provHome')) + ' · ' + svgEsc(ppName(home)) + '</button>');
  const rec = ppRecent().filter(s => s !== CITY_ID && s !== home).slice(0, 4);
  if (rec.length) chips.push('<span class="pp-chips-lbl">' + svgEsc(t('provRecent')) + '</span>' +
    rec.map(s => '<button type="button" class="pp-chip" data-slug="' + s + '">' + svgEsc(ppName(s)) + '</button>').join(''));
  ppEl('ppChips').innerHTML = chips.join('');
}

function ppSearch(q) {
  const hits = ppEl('ppHits');
  if (!String(q).trim()) { hits.innerHTML = ''; return; }
  const meta = (ppTopo && ppTopo.meta) || {};
  const rows = Object.keys(CITIES).map(s => ({ slug: s, plate: CITIES[s].plate, names: (meta[s] && meta[s].names) || { tr: CITIES[s].label }, alt: (meta[s] && meta[s].alt) || [] }));
  const found = provSearch(q, rows);
  hits.innerHTML = found.length
    ? found.map(s => '<li role="option"><button type="button" data-slug="' + s + '">' + svgEsc(ppName(s)) +
        '<span class="pp-hit-meta">' + svgEsc(t(PROV_REGION_KEY[CITIES[s].region]) + ' · ' + (CITIES[s].plate || '')) + '</span></button></li>').join('')
    : '<li class="pp-nohit">' + svgEsc(t('provNoMatch')) + '</li>';
}

/* open a province: the one already open just closes the picker; another reloads the app on it */
function ppPick(slug) {
  if (!cityKnown(slug)) return;
  if (slug === CITY_ID) { closeProvincePicker(); return; }
  ppRemember(slug);
  const root = ppEl('provPicker');
  if (ppTopo) ppZoomTo(provBox(ppTopo, [slug]), 250);
  root.classList.add('leaving');
  /* the picker's own Back steps (21-history.js) are unwound first, so Back from the new province goes straight to the old one */
  setTimeout(() => {
    if (typeof NAV !== 'undefined' && NAV.ready && NAV.depth > 0) {
      ppSwitchTo = slug; history.go(-NAV.depth);
      setTimeout(() => { if (ppSwitchTo) { const s = ppSwitchTo; ppSwitchTo = null; switchCity(s); } }, 700);
    } else switchCity(slug);
  }, ppLeaveMs());
}
function ppLeaveMs() { return ppReduce() ? 120 : 250; }
/* Recent: the provinces opened from the picker, newest first, at most four, never the one open now (Task 6 pins Home) */
function ppRemember(slug) {
  const list = provRecentAfter(ppRecent(), slug, CITY_ID, 4);
  try { localStorage.setItem('irn_recent_prov', JSON.stringify(list)); } catch (e) {}
}

/* a page the browser brings back from its back/forward cache must not come back under a leaving (invisible) picker */
window.addEventListener('pageshow', e => {
  if (!e.persisted) return;
  const r = ppEl('provPicker'); if (r) r.classList.remove('leaving');
  ppSwitchTo = null;
  if (ppLevel !== 'closed') closeProvincePicker();
});
/* ---- V6.0 Wave 1a.2: zoom in and out to see the regions better (owner, 12 Dec 2026) ---- */
function ppUserApply(ms) {
  const g = ppEl('ppUser');
  if (!g) return;
  g.style.transition = ms && !ppReduce() ? ['transform', '--pp-z', '--pp-zl'].map(p => p + ' ' + ms + 'ms ease-out').join(', ') : 'none';
  g.style.transform = 'translate(' + ppZ.x.toFixed(2) + 'px,' + ppZ.y.toFixed(2) + 'px) scale(' + ppZ.k.toFixed(4) + ')';
  g.style.setProperty('--pp-z', ppZ.k.toFixed(4));
  g.style.setProperty('--pp-zl', provLabelZoom(ppZ.k).toFixed(4));
  /* V6.0.1: at region level − and ⤢ stay usable: they step back out to the whole of Türkiye */
  const r = ppEl('ppZreset'); if (r) r.disabled = ppZ.k <= 1 && ppLevel !== 'region';
  const o = ppEl('ppZout'); if (o) o.disabled = ppZ.k <= 1 && ppLevel !== 'region';
  if (ppLevel === 'region') ppDeclutter(ms ? ms + 60 : 60);
  const i = ppEl('ppZin'); if (i) i.disabled = ppZ.k >= 8;
}
function ppUserReset() { ppZ = { k: 1, x: 0, y: 0 }; ppUserApply(0); }
const ppView = () => (ppBox ? [ppBox[2] - ppBox[0], ppBox[3] - ppBox[1]] : [1000, 427]);
/* a point on the screen in drawing-area units */
function ppSvgPoint(clientX, clientY) {
  const svg = ppEl('ppSvg'), b = svg.getBoundingClientRect(), v = ppView();
  return [(clientX - b.left) * v[0] / b.width, (clientY - b.top) * v[1] / b.height];
}
function ppZoomBy(f, at, ms) {
  const v = ppView(), c = at || [v[0] / 2, v[1] / 2];
  ppZ = provUserZoom(ppZ, f, c[0], c[1], v[0], v[1]);
  ppUserApply(ms === undefined ? 200 : ms);
}
function ppZoomControls() {
  ppEl('ppZin').addEventListener('click', e => { e.stopPropagation(); ppZoomBy(1.6); });
  ppEl('ppZout').addEventListener('click', e => { e.stopPropagation(); if (ppZ.k <= 1 && ppLevel === 'region') { ppShowCountry(); return; } ppZoomBy(1 / 1.6); });
  ppEl('ppZreset').addEventListener('click', e => { e.stopPropagation(); if (ppZ.k <= 1 && ppLevel === 'region') { ppShowCountry(); return; } ppZ = { k: 1, x: 0, y: 0 }; ppUserApply(200); });
  const stage = ppEl('ppStage'), svg = ppEl('ppSvg');
  /* the wheel zooms around the pointer */
  stage.addEventListener('wheel', e => { e.preventDefault(); ppZoomBy(e.deltaY < 0 ? 1.25 : 0.8, ppSvgPoint(e.clientX, e.clientY), 120); }, { passive: false });
  /* + and - on the keyboard */
  ppEl('provPicker').addEventListener('keydown', e => {
    if (e.target && e.target.id === 'ppQ') return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); ppZoomBy(1.6); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); ppZoomBy(1 / 1.6); }
  });
  /* one finger (or the mouse) drags a zoomed map; a move of more than 6 px is a drag, not a tap */
  let drag = null;
  svg.addEventListener('pointerdown', e => { if (e.isPrimary && ppZ.k > 1) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }; });
  svg.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id || pinch) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true; ppDragged = true;
    const b = svg.getBoundingClientRect(), v = ppView();
    ppZ = provUserPan(ppZ, dx * v[0] / b.width, dy * v[1] / b.height, v[0], v[1]);
    drag.x = e.clientX; drag.y = e.clientY;
    ppUserApply(0);
  });
  const end = () => { drag = null; setTimeout(() => { ppDragged = false; }, 0); };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  /* two fingers pinch-zoom around their middle */
  let pinch = null;
  const two = t => [t[0].clientX, t[0].clientY, t[1].clientX, t[1].clientY];
  stage.addEventListener('touchstart', e => {
    if (e.touches.length === 2) { const p = two(e.touches); pinch = { d: Math.hypot(p[0] - p[2], p[1] - p[3]), mid: ppSvgPoint((p[0] + p[2]) / 2, (p[1] + p[3]) / 2), z: ppZ }; drag = null; }
  }, { passive: true });
  stage.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();   // the picker's own zoom, not the page's
    const p = two(e.touches), v = ppView();
    ppZ = provUserZoom(pinch.z, Math.hypot(p[0] - p[2], p[1] - p[3]) / pinch.d, pinch.mid[0], pinch.mid[1], v[0], v[1]);
    ppDragged = true;
    ppUserApply(0);
  }, { passive: false });
  stage.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; }, { passive: true });
}
/* turning the phone: fit the drawing area to the new shape and show the level again */
window.addEventListener('resize', () => {
  if (ppLevel === 'closed' || !ppTopo || !ppExtent) return;
  ppFitView(); ppUserReset();
  if (ppLevel === 'region' && ppRegion) ppZoomTo(provBox(ppTopo, Object.keys(ppTopo.provinces).filter(s => (ppTopo.meta[s] || {}).region === ppRegion)), 0);
  else ppZoomTo(ppExtent, 0);
});

function ppShowFail() {
  const f = ppEl('ppFail');
  f.textContent = t('provLoadFail'); f.hidden = false;
  ppEl('ppSvg').style.display = 'none';
}

function openProvincePicker(opts) {
  opts = opts || {};
  const root = ppEl('provPicker');
  if (!root) return;
  if (!root.dataset.built) ppBuild(root);
  if (ppLevel === 'closed') ppOpener = document.activeElement;
  ppWords();
  root.hidden = false;
  root.dataset.reason = opts.reason || 'pill';
  root.classList.remove('leaving');
  document.body.classList.add('pp-open');
  ppEl('ppQ').value = ''; ppEl('ppHits').innerHTML = '';
  ppShowCountry();
  root.classList.add('show');
  try { root.focus({ preventScroll: true }); } catch (e) {}
  ppLoad().then(topo => {
    ppEl('ppFail').hidden = true; ppEl('ppSvg').style.display = '';
    ppDraw(topo); ppLabelWords(); ppChips(); ppPinHome();
    if (opts.level === 'region' && opts.region) ppShowRegion(opts.region); else ppZoomTo(ppExtent, 0);
  }).catch(() => ppShowFail());
}
function closeProvincePicker() {
  const root = ppEl('provPicker');
  if (!root || ppLevel === 'closed') return;
  ppLevel = 'closed'; ppRegion = null;
  root.classList.remove('show', 'leaving', 'pp-region');
  root.hidden = true;
  document.body.classList.remove('pp-open');
  if (ppOpener && ppOpener.focus) { try { ppOpener.focus({ preventScroll: true }); } catch (e) {} }
  ppOpener = null;
  if (ppSwitchTo) { const s = ppSwitchTo; ppSwitchTo = null; switchCity(s); return; }   // Back has unwound the picker: now open the province
  /* the first visit ends here: remember the province on screen, so the picker does not come back on every visit */
  if (ppFirst) { try { if (!localStorage.getItem('irn_city')) localStorage.setItem('irn_city', CITY_ID); } catch (e) {} }
  if (ppFirst) { ppFirst = false; const wc = document.getElementById('wcOverlay'); try { if (wc && !localStorage.getItem('irn_welcomed')) wc.classList.add('show'); } catch (e) {} }
}

/* the worker keeps the Home province however many others are opened (raynet-recent-v1) */
function ppPinHome() {
  const home = ppHome();
  try { if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage({ type: 'recentPins', slugs: home ? [home] : [] }); } catch (e) {}
}

/* V6.0.1 (owner, 12 Dec 2026): zooming out no longer opens the picker; the city name and the second Map tap do */

/* a tap while the map is moving finishes the move at once */
document.addEventListener('pointerdown', e => {
  const w = ppEl('ppWorld');
  if (ppLevel !== 'closed' && w && e.target && e.target.closest && e.target.closest('#ppStage')) { w.style.transition = 'none'; w.style.opacity = '1'; }
}, true);

/* once, for everyone, after the update (owner, 11 Dec 2026), never over a shared link: the picker first, the welcome after it */
let ppFirst = false;
try {
  if (provFirstRun(location.search, location.hash, localStorage.getItem('irn_provpick'))) {
    ppFirst = true;
    localStorage.setItem('irn_provpick', '1');   // shown once, to everyone (owner, 11 Dec 2026)
    const wc = document.getElementById('wcOverlay'); if (wc) wc.classList.remove('show');
    openProvincePicker({ reason: 'first' });
  }
} catch (e) {}
