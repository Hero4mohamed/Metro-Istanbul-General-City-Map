/* ===========================================================================
   V6.0 Wave 1a: the Türkiye picker's pure parts (no DOM, so test/wave1a.test.cjs runs this file as it is):
   - searching the 81 provinces by name in any of the four languages, old name or plate code, with or without
     Turkish letters ("63", "urfa", "Sanliurfa", "Elâzığ", "igdir");
   - each region's province list, in Turkish order;
   - reading province-map.json (the shared-edge topology made by transit_data/province-geo.cjs: keep the two decoders
     in step; the test checks they agree on every province).
   =========================================================================== */
const PROV_REGIONS = ['marmara', 'ege', 'akdeniz', 'ic_anadolu', 'karadeniz', 'dogu_anadolu', 'guneydogu_anadolu'];
const PROV_REGION_KEY = { marmara: 'regionMarmara', ege: 'regionEge', akdeniz: 'regionAkdeniz', ic_anadolu: 'regionIcAnadolu',
  karadeniz: 'regionKaradeniz', dogu_anadolu: 'regionDoguAnadolu', guneydogu_anadolu: 'regionGuneydoguAnadolu' };

/* lower case the Turkish way (I → ı, İ → i), then fold the letters a rider may not type: "Şanlıurfa" → "sanliurfa" */
function normTr(s) {
  return String(s == null ? '' : s).toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
    .replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').trim();
}

/* rows: [{ slug, plate, names: {tr,en,ar,fr}, alt: [] }] -> up to 8 slugs: plate, then a name that starts with the query,
   then an old name that does, then any name that contains it */
function provSearch(q, rows) {
  const n = normTr(q);
  if (!n) return [];
  const rank = r => {
    if (/^\d{1,2}$/.test(n) && r.plate === n.padStart(2, '0')) return 0;
    const names = Object.values(r.names || {}).map(normTr), alts = (r.alt || []).map(normTr);
    if (names.some(x => x.startsWith(n))) return 1;
    if (alts.some(x => x.startsWith(n))) return 2;
    if (names.some(x => x.includes(n)) || alts.some(x => x.includes(n))) return 3;
    return -1;
  };
  return rows.map(r => [r, rank(r)]).filter(x => x[1] >= 0)
    .sort((a, b) => a[1] - b[1] || (a[0].names.tr < b[0].names.tr ? -1 : a[0].names.tr > b[0].names.tr ? 1 : 0))
    .slice(0, 8).map(x => x[0].slug);
}

/* the provinces of one region, from the page's city stubs, in Turkish order (cmp: a collator's compare) */
function regionStrip(stubs, region, cmp) {
  return Object.keys(stubs).filter(id => stubs[id].region === region).sort((a, b) => cmp(stubs[a].label, stubs[b].label));
}

/* ---- province-map.json ---- */
function provDecodeArc(arc) { let x = 0, y = 0; return arc.map(d => { x += d[0]; y += d[1]; return [x / 10, y / 10]; }); }
function provRings(topo, slug) {
  return (topo.provinces[slug] || []).map(ring => {
    const out = [];
    for (const s of ring) {
      let pts = provDecodeArc(topo.arcs[s < 0 ? ~s : s]);
      if (s < 0) pts = pts.slice().reverse();
      for (const p of (out.length ? pts.slice(1) : pts)) out.push(p);
    }
    if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
    return out;
  });
}
function provFmt(v) { return String(+v.toFixed(1)); }
/* an SVG path: a province (closed rings), or a list of arc indices (open strokes: a region's outline) */
function provPath(topo, what) {
  if (typeof what === 'string') return provRings(topo, what).map(r => r.map((p, i) => (i ? 'L' : 'M') + provFmt(p[0]) + ' ' + provFmt(p[1])).join('') + 'Z').join('');
  return what.map(i => provDecodeArc(topo.arcs[i]).map((p, j) => (j ? 'L' : 'M') + provFmt(p[0]) + ' ' + provFmt(p[1])).join('')).join('');
}
/* the same projection as province-geo.cjs: equirectangular, x scaled by cos 39°, Türkiye's box into a 1000-wide viewBox */
function provProject(ll) {
  const K = Math.cos(39 * Math.PI / 180), S = 1000 / ((44.9 - 25.6) * K);
  return [(ll[1] - 25.6) * K * S, (42.2 - ll[0]) * S];
}
/* V6.0.1: the way back, viewBox units to [lat, lng] (the borders overlay draws the picker's polygons on the real map) */
function provUnproject(xy) {
  const K = Math.cos(39 * Math.PI / 180), S = 1000 / ((44.9 - 25.6) * K);
  return [42.2 - xy[1] / S, xy[0] / (K * S) + 25.6];
}
/* the provinces that share an edge with `slug` (the polygons are administrative: an edge out at sea counts) */
function provNeighbours(topo, slug) {
  const arcs = s => new Set((topo.provinces[s] || []).flat().map(a => (a < 0 ? ~a : a)));
  const mine = arcs(slug);
  return Object.keys(topo.provinces).filter(s => s !== slug && [...arcs(s)].some(a => mine.has(a)));
}
/* how dark the world outside Türkiye is drawn at a zoom: clear at country scale, gone by street scale (the polygons are
   simplified to about a kilometre, so they step aside where that would show) */
function provMaskOpacity(z) {
  if (z >= 12) return 0;
  if (z <= 6) return 0.42;
  return Math.round(0.42 * (12 - z) / 6 * 100) / 100;
}
/* where a neighbour's name goes: inside the neighbour, a few km from the middle of the longest shared edge, as [lat, lng] */
function provNeighbourLabelAt(topo, slug, nb) {
  const mineArcs = new Set((topo.provinces[slug] || []).flat().map(a => (a < 0 ? ~a : a)));
  let best = null;
  for (const a of new Set((topo.provinces[nb] || []).flat().map(x => (x < 0 ? ~x : x)))) {
    if (!mineArcs.has(a)) continue;
    const pts = provDecodeArc(topo.arcs[a]);
    if (!best || pts.length > best.length) best = pts;
  }
  if (!best) return null;
  const mid = best[best.length >> 1], meta = topo.meta && topo.meta[nb];
  const rings = provRings(topo, nb);
  const toward = meta && meta.center ? provProject(meta.center) : mid;
  const dx = toward[0] - mid[0], dy = toward[1] - mid[1], d = Math.hypot(dx, dy) || 1;
  for (const f of [5 / d, 0.15, 0.3, 0.5, 0.75, 1]) {
    const k = Math.min(1, f), p = [mid[0] + dx * k, mid[1] + dy * k];
    if (provInRings(rings, p)) return provUnproject(p);
  }
  return meta && meta.center ? meta.center.slice() : provUnproject(mid);
}
function provInRings(rings, pt) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/* V6.0.1: a province's visual centre, the point inside it farthest from its edges ("pole of inaccessibility", after
   Agafonkin's polylabel, 2016): names and dots sit there, not on the capital (Kayseri's capital is on its western edge) */
function provLabelPoint(rings, precision) {
  precision = precision || 0.5;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const p of r) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; }
  const w = x1 - x0, h = y1 - y0, size = Math.min(w, h);
  if (!isFinite(size) || size <= 0) return [x0, y0];
  const segDist = (x, y) => {
    let best = Infinity;
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const ax = r[j][0], ay = r[j][1], bx = r[i][0], by = r[i][1], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const tt = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      const ex = x - (ax + tt * dx), ey = y - (ay + tt * dy), d = ex * ex + ey * ey;
      if (d < best) best = d;
    }
    return Math.sqrt(best) * (provInRings(rings, [x, y]) ? 1 : -1);
  };
  const cell = (x, y, half) => { const d = segDist(x, y); return { x, y, half, d, max: d + half * Math.SQRT2 }; };
  const q = [];
  let half = size / 2;
  for (let x = x0; x < x1; x += size) for (let y = y0; y < y1; y += size) q.push(cell(x + half, y + half, half));
  let best = cell(x0 + w / 2, y0 + h / 2, 0);
  while (q.length) {
    let mi = 0; for (let i = 1; i < q.length; i++) if (q[i].max > q[mi].max) mi = i;
    const c = q.splice(mi, 1)[0];
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) continue;
    half = c.half / 2;
    q.push(cell(c.x - half, c.y - half, half), cell(c.x + half, c.y - half, half), cell(c.x - half, c.y + half, half), cell(c.x + half, c.y + half, half));
  }
  return [best.x, best.y];
}
/* a region's name: on the visual centre of its most central province, so it always lies inside the region (the Mediterranean's
   capitals average out into Central Anatolia) */
function provRegionLabelAt(topo, region, known) {   // known: { slug: point } already worked out (the picker draws them first)
  const pts = Object.keys(topo.provinces).filter(s => (topo.meta[s] || {}).region === region).map(s => (known && known[s]) || provLabelPoint(provRings(topo, s)));
  if (!pts.length) return [0, 0];
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let best = pts[0], bd = Infinity;
  for (const p of pts) { const d = (p[0] - mx) ** 2 + (p[1] - my) ** 2; if (d < bd) { bd = d; best = p; } }
  return best;
}
/* which names to hide so none overlaps: boxes in priority order (most important first); returns the indices to hide */
function provDeclutter(boxes) {
  const kept = [], hide = new Set();
  boxes.forEach((b, i) => {
    if (kept.some(k => b.x0 < k.x1 && b.x1 > k.x0 && b.y0 < k.y1 && b.y1 > k.y0)) hide.add(i); else kept.push(b);
  });
  return hide;
}
/* the province a [lat, lng] lies in, or null (the Home chip: which province the saved Home place is in) */
function provAt(topo, ll) {
  const pt = provProject(ll);
  for (const slug of Object.keys(topo.provinces)) if (provInRings(provRings(topo, slug), pt)) return slug;
  return null;
}
/* a province's or region's box in viewBox units: [x0, y0, x1, y1] */
function provBox(topo, slugs) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of slugs) for (const r of provRings(topo, s)) for (const p of r) {
    if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1];
  }
  return [x0, y0, x1, y1];
}

/* ---- Task 6: the picker's decisions, kept apart from the page so they can be tested ---- */
/* Recent after opening `slug`: newest first, at most `max`, never the province open now */
function provRecentAfter(list, slug, current, max) {
  return [slug].concat((list || []).filter(s => s !== slug)).filter(s => s !== current).slice(0, max || 4);
}
/* the picker opens by itself once, for everyone (owner, 11 Dec 2026: new visitors and everyone after the update), and never over a
   link someone opened on purpose: a city (?city=), a favourite (?fav=), a shared trip (#go=) or a friend link (#invite=) */
function provFirstRun(search, hash, seen) {
  if (seen) return false;
  let p = null;
  try { p = new URLSearchParams(search || ''); } catch (e) {}
  if (p && (p.has('city') || p.has('fav'))) return false;
  if (/^#(go|invite)=/.test(hash || '')) return false;
  return true;
}
/* how the map moves: a zoom of `ms`, or under reduce-motion a 120 ms cross-fade */
/* V6.0.3: names grow √k on screen, at most 1.6× */
function provLabelZoom(k) { return k / Math.min(Math.sqrt(Math.max(1, k)), 1.6); }
function provTransition(ms, reduce) { return reduce ? 'opacity 120ms ease-out' : 'transform ' + ms + 'ms cubic-bezier(.2,.7,.2,1)'; }
/* Back: region -> country -> closed */
function provBackStep(level) { return level === 'region' ? 'country' : 'closed'; }
/* ---- Task 7: what a shell province's screen shows (24e-province-shell.js draws it) ---- */
/* the note: tier 4 has no local lines in open data at all; tiers 1–3 have some that later waves bring in; a full city has none */
function provNoteFor(city) {
  if (!city) return null;
  /* V6.0 Wave 1b: a full city from a timetable feed says how old it is and whose it is; one with no timetable says its times are
     estimates (and, without buses, that none are mapped). The six cities of V5.2 say nothing here, as before. */
  if (!city.shell) {
    /* V6.0 Wave 2: a province whose lines come from OpenStreetMap: its date and source, what it has, and how far it can be planned */
    if (city.osm && city.dataSource) return { kind: 'osm', asOf: city.dataSource.asOf, source: city.dataSource.label, counts: city.osmCounts || {}, mode: city.routingMode,
      od: city.openData || null,     // V6.0.2b: lines from the province's own open data, beside or instead of OSM's
      rail: city.rail || null };     // V6.0.2c: verified urban rail (Adana M1, ADARAY, EsTram): where it comes from
    if (city.dataSource) return { kind: 'source', asOf: city.dataSource.asOf, source: city.dataSource.label };
    if (city.routingMode === 'estimated') return { kind: 'estimated', noBus: !(city.has && city.has.bus) };
    return null;
  }
  const osmUrl = 'https://www.openstreetmap.org/#map=12/' + city.center[0] + '/' + city.center[1] + '&layers=T';
  return { kind: city.tier === 4 ? 'opendata' : 'later', osmUrl };
}
/* the note's text, in words W (one language's dictionary) and language code lang (for the date) */
/* a data date as the note writes it: "31 Mar 2026" (V6.0.2b: shared with the bus list's open-data note, 16-intercity.js) */
function provFmtDate(iso, lang) {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));
}
function provNoteLine(n, place, W, lang) {
  const asOf = () => W.provDataAsOf.replace('{d}', provFmtDate(n.asOf, lang)) + ' · ' + n.source;
  if (n.kind === 'source') return asOf();
  if (n.kind === 'osm') {
    const c = n.counts, parts = [], od = n.od;
    for (const [k, one, many] of [['bus', 'provOsmBus1', 'provOsmBusN'], ['trolleybus', 'provOsmTrolley1', 'provOsmTrolleyN'], ['ferry', 'provOsmFerry1', 'provOsmFerryN']])
      if (c[k]) parts.push(c[k] === 1 ? W[one] : W[many].replace('{n}', c[k]));
    /* V6.0.2b: the open-data lines, with their own source and date; OSM's "community-mapped" is said only of OSM's own lines */
    if (od) parts.push(W.provOdBusN.replace('{n}', od.lines).replace('{src}', od.label).replace('{d}', provFmtDate(od.asOf, lang)));
    if (!c.bus && !c.trolleybus && !od) parts.push(W.provOsmNoBus);
    const how = od ? ' ' + (od.how === 'position' ? W.provOdPosition : W.provOdNamed) : '';
    const tail = n.mode === 'map_only' ? W.provMapOnly : (c.bus || c.trolleybus || !od) ? W.provOsmEstimated : W.provOdEstimated;
    /* V6.0.2c: the rail after the buses, so "times are estimates" above stays about the buses; a timetable is claimed only for
       the line that has one */
    const r = n.rail;
    const rail = !r ? '' : ' ' + (r.timed ? W.provRailTimed.replace('{line}', r.line).replace('{src}', r.src).replace('{d}', provFmtDate(r.asOf, lang))
                                    : W.provRailChecked.replace('{n}', r.n).replace('{src}', r.src)) + (r.works ? ' ' + W.provRailAdaray : '');
    return asOf() + '. ' + parts.join(' · ') + '.' + how + ' ' + tail + rail;
  }
  if (n.kind === 'estimated') return W.provNoteEstimated.replace('{p}', place) + (n.noBus ? ' ' + W.provNoBusMapped : '');
  return (n.kind === 'opendata' ? W.provNoteOpenData : W.provNoteLater).replace('{p}', place);
}
/* V6.0.1: what a shell province's stats card counts instead of 0 lines / 0 stations / 0 carriages; null for a city with lines */
function provHubStats(city) {
  if (!city || !city.shell) return null;
  const P = city.pois || {};
  return [['hubRail', (P.rail || []).length], ['hubTerm', (P.terminals || []).length], ['hubAir', (city.airports || []).length]];
}
/* the kinds of hub a province really has, in the note's order */
function provHubKinds(city) {
  const P = (city && city.pois) || {}, out = [];
  if ((P.rail || []).length) out.push('rail');
  if ((city.airports || []).length) out.push('airport');
  if ((P.piers || []).length) out.push('pier');
  if ((P.terminals || []).length) out.push('terminal');
  return out;
}
/* "Shown here: train stations, airports and bus terminals." naming only those (no piers inland), in the language's own list form */
function provShowsLine(city, W, lang) {
  const word = { rail: W.poiRailN, airport: W.poiAirN, pier: W.poiPierN, terminal: W.poiTermN };
  const ks = provHubKinds(city).map(k => word[k]);
  if (!ks.length) return '';
  let list;
  try { list = new Intl.ListFormat(lang === 'en' ? 'en-GB' : lang, { style: 'long', type: 'conjunction' }).format(ks); } catch (e) { list = ks.join(', '); }
  return W.provNoteShowsList.replace('{list}', list);
}
/* every point a shell province draws: train stations, airports, piers, bus terminals (a full city draws its own stations) */
function provPoiList(city) {
  if (!city || !(city.shell || city.osm)) return [];   // V6.0 Wave 2: an OpenStreetMap province keeps them too
  const P = city.pois || {}, one = (kind, p) => ({ kind, name: p.name, lat: p.lat, lng: p.lng, code: p.code });
  return [].concat((P.rail || []).map(p => one('rail', p)), (city.airports || []).map(p => one('airport', p)),
    (P.piers || []).map(p => one('pier', p)), (P.terminals || []).map(p => one('terminal', p)));
}

/* ---- V6.0 Wave 1a.2 (owner, 12 Dec 2026): the rider's own zoom on the Türkiye map, on top of the level's view ----
   z = { k, x, y }: a map point u is drawn at (x + k·u). k is 1 (the whole view) to 8; the map never leaves the frame (W × H). */
function provUserPan(z, dx, dy, W, H) {
  if (z.k <= 1) return { k: 1, x: 0, y: 0 };
  const clamp = (v, lo) => Math.min(0, Math.max(lo, v));
  return { k: z.k, x: clamp(z.x + dx, W - W * z.k), y: clamp(z.y + dy, H - H * z.k) };
}
/* zoom by factor f around (cx, cy) on the drawing area: that point stays where it is */
function provUserZoom(z, f, cx, cy, W, H) {
  const k = Math.min(8, Math.max(1, z.k * f));
  const ux = (cx - z.x) / z.k, uy = (cy - z.y) / z.k;
  return provUserPan({ k, x: cx - ux * k, y: cy - uy * k }, 0, 0, W, H);
}
