// Build ANKARA and İZMİR urban rail networks from OSM route relations (city-geom.json)
// → ankara-lines.json / izmir-lines.json, same shape as İstanbul's lines.json so the app can
// reuse project()/openLine()/the routing graph unchanged when the user switches city.
const fs = require('fs'); const path = require('path');
const DIR = __dirname;

const Rm = 6371000, toRad = d => d * Math.PI / 180;
function meters(a, b) {
  const dLat = toRad(b[0] - a[0]), dLng = toRad(b[1] - a[1]), la1 = toRad(a[0]), la2 = toRad(b[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * Rm * Math.asin(Math.sqrt(h));
}
const chainLen = c => { let s = 0; for (let i = 1; i < c.length; i++) s += meters(c[i - 1], c[i]); return s; };
function buildChains(ways, tol) {
  let ch = ways.map(w => w.slice()); let merged = 1;
  while (merged) {
    merged = 0;
    for (let i = 0; i < ch.length && !merged; i++) for (let j = i + 1; j < ch.length; j++) {
      const A = ch[i], B = ch[j], a0 = A[0], a1 = A[A.length - 1], b0 = B[0], b1 = B[B.length - 1];
      let nc = null;
      if (meters(a1, b0) < tol) nc = A.concat(B.slice(1));
      else if (meters(a1, b1) < tol) nc = A.concat(B.slice().reverse().slice(1));
      else if (meters(a0, b1) < tol) nc = B.concat(A.slice(1));
      else if (meters(a0, b0) < tol) nc = B.slice().reverse().concat(A.slice(1));
      if (nc) { ch[i] = nc; ch.splice(j, 1); merged = 1; break; }
    }
  }
  return ch;
}
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const sq = eps * eps, keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const st = [[0, pts.length - 1]];
  const sd = (p, a, b) => { const x = a[0], y = a[1]; let dx = b[0] - x, dy = b[1] - y;
    if (dx || dy) { const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) { dx = p[0] - b[0]; dy = p[1] - b[1]; }
      else if (t > 0) { dx = p[0] - (x + dx * t); dy = p[1] - (y + dy * t); }
      else { dx = p[0] - x; dy = p[1] - y; } }
    else { dx = p[0] - x; dy = p[1] - y; }
    return dx * dx + dy * dy; };
  while (st.length) {
    const [s, e] = st.pop(); let md = 0, idx = -1;
    for (let i = s + 1; i < e; i++) { const dd = sd(pts[i], pts[s], pts[e]); if (dd > md) { md = dd; idx = i; } }
    if (md > sq && idx !== -1) { keep[idx] = true; st.push([s, idx], [idx, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// order stations along the path (member order is usually travel order, but verify by projection
// for these city relations — unlike the gapped intercity ones these are single clean chains)
function orderAlong(stations, path) {
  if (!path || path.length < 2) return stations;
  const cum = [0]; for (let i = 1; i < path.length; i++) cum[i] = cum[i - 1] + meters(path[i - 1], path[i]);
  return stations.map(st => {
    let best = Infinity, s = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      let t = L2 ? ((st.lat - a[0]) * dx + (st.lng - a[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
      const px = a[0] + dx * t, py = a[1] + dy * t, d = (st.lat - px) ** 2 + (st.lng - py) ** 2;
      if (d < best) { best = d; s = cum[i] + meters(a, [px, py]); }
    }
    return { st, s };
  }).sort((x, y) => x.s - y.s).map(x => x.st);
}
/* Two Akçaray stops whose raw OSM name does not survive cleaning. Keyed on the exact raw
   string, so if OSM is corrected upstream the entry simply stops matching rather than
   silently re-imposing a stale name.
     "Tren Garı"            → stripping the "Garı" suffix leaves a bare "Tren" ("train").
                              UlaşımPark's own station list calls the stop "Gar".
     "Seka Devlet Hatanesi" → typo for "Hastanesi"; the M2 relation spells the same
                              station correctly, so this is an upstream slip, not a variant. */
const NAME_FIX = {
  'Tren Garı': 'Gar',
  'Seka Devlet Hatanesi': 'Seka Devlet Hastanesi'
};
function cleanName(raw) {
  const fixed = NAME_FIX[String(raw || '').trim()];
  if (fixed) return fixed;
  // Bursa's tram stops are tagged "T1-Gazcılar" / "T3-Kayhan" — drop the line-ref prefix
  let nm = String(raw || '').trim().replace(/^[A-ZİĞÜŞÖÇ]{1,2}\d[A-Z]?\s*[-–]\s*/i, '');
  let prev;
  do { prev = nm;
    nm = nm.replace(/[\s,]+(Metro\s+İstasyonu|Metro\s+Istasyonu|İstasyonu|Istasyonu|Metro|Gar[ıi]|Tramvay\s+Dura[ğg][ıi]|Dura[ğg][ıi])$/i, '').trim();
  } while (nm !== prev && nm.length > 2);
  return nm;
}

// colour sources: OSM `colour` where the relation carries a real per-line value (A1/M4/B1/T1/T2),
// otherwise the published EGO / İzmir Metro map convention. Colours are cosmetic — geometry,
// stations and fares are the data that must be right.
/* Each *-geom.json is raw Overpass `out geom` output. kocaeli-geom.json came from:
     [out:json][timeout:240];
     ( relation(13772560); relation(19531211); relation(19531294); relation(19531295);
       relation(19531296); relation(19697950); relation(19675921); relation(19664874);
       relation(19675941); relation(19676169); )->.r;
     .r out geom; node(r.r); out;
   Fetch it to a FILE, not through a shell string. Overpass sends no charset, so Windows
   PowerShell decodes the body as Latin-1 and every Turkish name silently becomes mojibake
   ("Kuruçeşme" → "KuruÃ§eÅme"). Invoke-WebRequest -OutFile writes the raw bytes. */
const CITY_SRC = { ankara:'city-geom.json', izmir:'city-geom.json',
                   bursa:'city2-geom.json', antalya:'city2-geom.json',
                   kocaeli:'kocaeli-geom.json',
                   /* V6.0 Wave 1b: fetched by fetch-city-rail.cjs (Overpass, out geom + the stop nodes), git-ignored like the others */
                   adana:'raw/rail-geom-wave1b.json', eskisehir:'raw/rail-geom-wave1b.json', kayseri:'raw/rail-geom-wave1b.json',
                   samsun:'raw/rail-geom-wave1b.json', bilecik:'raw/rail-geom-wave1b.json' };
const CITY_LINES = {
  /* ---- V6.0 Wave 1b (12 Dec 2026): one direction of each line; each checked against the operator's own page (see verifiedBy) ----
     Kayseri, kayseri.bel.tr/rayli-sistem-sube-mudurlugu: T1 Organize–İldem 43 stations, T2 Cumhuriyet Meydanı–Talas 18,
     T3 Kumsmall–İldem 49, T4 Cumhuriyet Meydanı–Anayurt 17. Colours: OSM carries one grey for all four, so the four are told
     apart by the colours below (cosmetic). */
  kayseri: [
    { rel:11641755, ref:'T1', kind:'tram', color:'#D62828', official:'Kayseray T1 · Organize Sanayi – İldem', verifiedBy:'https://www.kayseri.bel.tr/rayli-sistem-sube-mudurlugu' },
    /* V6.0.2a (13 Dec 2026): T2, checked stop by stop against the operator's own line page (kayseriulasim.com/hatlar/tramvay →
       HatDetay/3: 18 stops, Talas Cemil Baba … Cumhuriyet Meydanı, with a published timetable). OSM 11644048 carries the whole
       track (way 1493407444 reaches Cemil Baba) and 17 of the stops in the operator's order; the 18th, Talas Cemil Baba, is
       mapped (node 7919972625, tram_stop, ref D55) but not a member of the relation, so it is added as an extra stop. */
    { rel:11644048, ref:'T2', kind:'tram', color:'#7B2CBF', official:'Kayseray T2 · Cumhuriyet Meydanı – Talas Cemil Baba', extraStops:[7919972625], verifiedBy:'https://www.kayseriulasim.com/hatlar/tramvay' },
    { rel:15568057, ref:'T3', kind:'tram', color:'#2A9D8F', official:'Kayseray T3 · İldem – Kumsmall', verifiedBy:'https://www.kayseri.bel.tr/rayli-sistem-sube-mudurlugu' },
    { rel:16623971, ref:'T4', kind:'tram', color:'#E9A23B', official:'Kayseray T4 · Cumhuriyet Meydanı – Anayurt', verifiedBy:'https://www.kayseri.bel.tr/rayli-sistem-sube-mudurlugu' }
  ],
  /* Bozüyük (Bilecik), bozuyuk.bel.tr/proje/boztram: Adliye – Eczacıbaşı Fabrikası, 20 stations, 12 km */
  bilecik: [
    { rel:19044154, ref:'Boztram', kind:'tram', color:'#C1121F', official:'Boztram · Adliye – Eczacıbaşı (Bozüyük)', district:'bozuyuk', verifiedBy:'https://www.bozuyuk.bel.tr/proje/boztram' }
  ],
  /* Samsun, samulas.com.tr/tramvay: 43 stations in three stages (21 + 15 + 7), Yurtlar – Tekkeköy; the operator names no line numbers */
  samsun: [
    { rel:15378703, ref:'1', kind:'tram', color:'#2E7D32', official:'SAMULAŞ 1 · Gar – OMÜ Rektörlük', verifiedBy:'https://www.samulas.com.tr/tramvay' },
    { rel:15351429, ref:'2', kind:'tram', color:'#C62828', official:'SAMULAŞ 2 · Gar – Stadyum', verifiedBy:'https://www.samulas.com.tr/tramvay' },
    { rel:15360948, ref:'3', kind:'tram', color:'#EF6C00', official:'SAMULAŞ 3 · OMÜ Rektörlük – Yurtlar', verifiedBy:'https://www.samulas.com.tr/tramvay' }
  ],
  // Bursa — BursaRay light metro (B1/B2) + city trams. Burulaş's T2 (Kent Meydanı–Terminal)
  // is omitted: its OSM relation carries no station nodes, and a line you can see but cannot
  // route on would be worse than leaving it out.
  bursa: [
    { rel:7868620,  ref:'B1', kind:'subway', color:'#E30613', official:'BursaRay B1 · Geçit/Balat – Arabayatağı' },
    { rel:7869620,  ref:'B2', kind:'subway', color:'#8A90A0', official:'BursaRay B2 · Üniversite – Kestel' },
    { rel:11322581, ref:'T1', kind:'tram',   color:'#A0522D', official:'T1 · Bursa Tramvayı (nostaljik ring)' },
    { rel:19781239, ref:'T3', kind:'tram',   color:'#0EA5A5', official:'T3 · Bursa Tramvayı' }
  ],
  // Antalya — AntRay light rail. T1A is the airport branch, T1B the Expo branch.
  antalya: [
    { rel:11813037, ref:'T1A', kind:'tram', color:'#E4032E', official:'AntRay T1A · Fatih – Havalimanı' },
    { rel:11813036, ref:'T1B', kind:'tram', color:'#F5871F', official:'AntRay T1B · Fatih – Expo' },
    { rel:11813041, ref:'T2',  kind:'tram', color:'#2E7D32', official:'T2 · Müze – Zerdalilik (nostaljik)' },
    { rel:10651839, ref:'T3',  kind:'tram', color:'#0072BC', official:'AntRay T3 · Müze – Varsak' }
  ],
  // Kocaeli — Akçaray tram (UlaşımPark) plus the metro projects. Station counts cross-check
  // exactly against UlaşımPark's published lines: T1=16, T2=18, T3=7.
  kocaeli: [
    { rel:13772560, ref:'T1', kind:'tram', color:'#1E9E48', official:'Akçaray T1 · Otogar – Kuruçeşme', order:'members' },
    { rel:19531294, ref:'T2', kind:'tram', color:'#00A0C6', official:'Akçaray T2 · Mehmet Ali Paşa – Şehir Hastanesi (via Kuruçeşme)', order:'members' },
    // OSM tags this relation ref=T1, but it ends at Kocaelispor (the stadium) over 7 stations,
    // which is UlaşımPark's T3 exactly. Labelled by what it actually serves, not by the tag.
    { rel:19531296, ref:'T3', kind:'tram', color:'#E8A33D', official:'Akçaray T3 · Otogar – Kocaeli Stadyumu', order:'members' },
    // Kocaeli's first metro: 11 stations over 15.4 km, ~87% built, council target 29 Oct 2026.
    // Ships as planned and flips live by itself on that date via isLive()'s launch hook.
    { rel:19675921, ref:'M1', kind:'subway', color:'#C2185B', official:'M1 · Darıca Sahil – Gebze OSB',
      scope:'planned', status:'Under construction', launch:'2026-10-29', order:'members' },
    // Körfezray has no published opening date, and its OSM geometry is one schematic way rather
    // than surveyed track — flagged as an approximate alignment so the map does not overstate it.
    { rel:19664874, ref:'M2', kind:'subway', color:'#7E57C2', official:'M2 Körfezray · Derince – İzmit Doğu',
      scope:'planned', status:'Approximate alignment' }
    // Omitted deliberately: M3 Gebze–Sabiha Gökçen (rel 19675941), M4 İzmit–Gölcük (rel 19676169)
    // and the T3 Kartepe extension (rel 19697950). All three carry ZERO station nodes in OSM, so
    // they would draw as a line you can see but cannot route on — worse than leaving them out.
  ],
  ankara: [
    { rel:456707,   ref:'M1', kind:'subway',   color:'#BF0E1C', official:'M1 · Kızılay – Batıkent' },
    { rel:3604162,  ref:'M2', kind:'subway',   color:'#0B4EA2', official:'M2 · Kızılay – Koru' },
    { rel:7878077,  ref:'M3', kind:'subway',   color:'#00A3E0', official:'M3 · Batıkent – OSB Törekent' },
    { rel:7981739,  ref:'M4', kind:'subway',   color:'#EDAF2E', official:'M4 · Kızılay – Keçiören' },
    { rel:456693,   ref:'A1', kind:'subway',   color:'#056D2E', official:'Ankaray · AŞTİ – Dikimevi' },
    { rel:14118633, ref:'B1', kind:'suburban', color:'#00A49F', official:'Başkentray · Sincan – Kayaş' }
  ],
  izmir: [
    { rel:2707717,  ref:'M1',    kind:'subway',   color:'#005BAA', official:'M1 · Fahrettin Altay – Evka 3' },
    { rel:15423228, ref:'İZBAN', kind:'suburban', color:'#D6001C', official:'İZBAN · Aliağa – Tepeköy' },
    { rel:12342705, ref:'T2',    kind:'tram',     color:'#50AB43', official:'T2 · Konak Tramvayı' },
    { rel:12378469, ref:'T1',    kind:'tram',     color:'#508243', official:'T1 · Karşıyaka Tramvayı' },
    { rel:16998062, ref:'T3',    kind:'tram',     color:'#2E9E8F', official:'T3 · Çiğli Tramvayı' }
  ]
};

const SRC_CACHE = {};
function loadSrc(file){
  if (SRC_CACHE[file]) return SRC_CACHE[file];
  const raw = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
  const relById = {}, nodeById = {};
  for (const e of raw.elements) { if (e.type === 'relation') relById[e.id] = e; else if (e.type === 'node') nodeById[e.id] = e; }
  return (SRC_CACHE[file] = { relById, nodeById });
}

const ONLY = require.main === module ? process.argv.slice(2) : ['--required: build nothing'];
for (const city of Object.keys(CITY_LINES).filter(c => !ONLY.length || ONLY.includes(c))) {
  const { relById, nodeById } = loadSrc(CITY_SRC[city] || 'city-geom.json');
  const out = [];
  for (const cfg of CITY_LINES[city]) {
    const rel = relById[cfg.rel];
    if (!rel) { console.warn('  ! missing relation', cfg.rel, cfg.ref); continue; }
    const ways = (rel.members || []).filter(m => m.type === 'way' && m.geometry)
                                    .map(m => m.geometry.map(g => [g.lat, g.lon]));
    if (!ways.length) { console.warn('  ! no geometry', cfg.ref); continue; }
    const chains = buildChains(ways, 60).sort((a, b) => chainLen(b) - chainLen(a));
    const paths = chains.filter(c => c.length > 1 && chainLen(c) > 300)
                        .map(c => simplify(c, 0.00004).map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]));
    if (!paths.length) { console.warn('  ! no usable chain', cfg.ref); continue; }

    const seen = new Set(); let stations = [];
    for (const m of (rel.members || [])) {
      if (m.type !== 'node') continue;
      const n = nodeById[m.ref]; if (!n || !n.tags || !n.tags.name) continue;
      const nm = cleanName(n.tags.name);
      const f = nm.toLocaleLowerCase('tr');
      if (!nm || seen.has(f)) continue; seen.add(f);
      stations.push({ name: nm, lat: +n.lat.toFixed(5), lng: +n.lon.toFixed(5) });
    }
    /* V6.0.2a: a stop the operator lists and OSM maps, but not as a member of the line's relation (Kayseri T2's Talas Cemil Baba) */
    for (const id of cfg.extraStops || []) {
      const n = nodeById[id];
      if (!n || !n.tags || !n.tags.name) { console.error('  ! extra stop ' + id + ' of ' + cfg.ref + ' is not in the fetched data'); process.exit(1); }
      const nm = cleanName(n.tags.name), f = nm.toLocaleLowerCase('tr');
      if (!seen.has(f)) { seen.add(f); stations.push({ name: nm, lat: +n.lat.toFixed(5), lng: +n.lon.toFixed(5) }); }
    }
    // A fragmented relation (İZBAN stitches into 41 chains) means chains[0] covers only part of
    // the corridor, so projecting onto it mis-sorts the rest. For those, order along the axis
    // between the two farthest-apart stations — correct for a linear commuter corridor.
    if (cfg.order === 'members') {
      /* keep OSM member order verbatim */
    } else if (paths.length > 3 && stations.length > 2) {
      let a = 0, b = 1, far = -1;
      for (let i = 0; i < stations.length; i++) for (let j = i + 1; j < stations.length; j++) {
        const d = (stations[i].lat - stations[j].lat) ** 2 + (stations[i].lng - stations[j].lng) ** 2;
        if (d > far) { far = d; a = i; b = j; }
      }
      const A = stations[a], B = stations[b], vx = B.lat - A.lat, vy = B.lng - A.lng, L2 = vx * vx + vy * vy || 1;
      stations = stations.map(st => ({ st, s: ((st.lat - A.lat) * vx + (st.lng - A.lng) * vy) / L2 }))
                         .sort((x, y) => x.s - y.s).map(x => x.st);
    } else {
      stations = orderAlong(stations, chains[0]);
    }
    out.push({ ref: cfg.ref, kind: cfg.kind, color: cfg.color, paths, stations,
               scope: cfg.scope || 'active', official: cfg.official, city,
               status: cfg.status || undefined, launch: cfg.launch || undefined,
               district: cfg.district || undefined, verifiedBy: cfg.verifiedBy || undefined });
  }
  const file = path.join(DIR, city + '-lines.json');
  fs.writeFileSync(file, JSON.stringify(out));
  const km = out.reduce((s, l) => s + chainLen(l.paths[0]) / 1000, 0);
  console.log(city.toUpperCase().padEnd(8), out.length, 'lines,',
              out.reduce((s, l) => s + l.stations.length, 0), 'stations,',
              km.toFixed(1), 'km,', (fs.statSync(file).size / 1024).toFixed(1), 'KB');
  for (const l of out)
    console.log('   ', l.ref.padEnd(6), (l.scope==='active'?'    ':'plan'), String(l.stations.length).padStart(2), 'stops  ',
                (l.stations[0] ? l.stations[0].name : '?'), '→', (l.stations.length ? l.stations[l.stations.length - 1].name : '?'));
}

/* V6.0 Wave 1b: written down for the later operator check, never built (CITY_LINES is what process-city.cjs builds) */
const NOT_SHIPPED = {
  /* Eskişehir, estram.com.tr: "9 hatta" (Tarihçe); the per-line scheme is an image only. NOT SHIPPED in Wave 1b: in OSM, T1 and
     T3 carry 1 stop and T8 and T9 none (12 Dec 2026), and no line can be checked against the operator in text. */
  eskisehir: [
    { rel:16464065, ref:'T1',  kind:'tram', color:'#E63946', official:'EsTram T1 · SSK – Otogar', verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:16464070, ref:'T3',  kind:'tram', color:'#F4A261', official:'EsTram T3 · SSK – OGÜ', verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:6800375,  ref:'T4',  kind:'tram', color:'#00B4D8', official:'EsTram T4 · OGÜ – Otogar', verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:6799070,  ref:'7',   kind:'tram', color:'#FB8500', official:'EsTram 7 · Çankaya – OGÜ (ring)', verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:15354959, ref:'T8',  kind:'tram', color:'#6A4C93', official:'EsTram T8 · SSK – Batıkent', verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:15354960, ref:'T9',  kind:'tram', color:'#8AC926', official:'EsTram T9 · SSK – Çamlıca', verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:6800876,  ref:'T10', kind:'tram', color:'#FFCA3A', official:'EsTram T10 · Şehir Hastanesi – Kumlubel', verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:6800648,  ref:'12',  kind:'tram', color:'#1982C4', official:'EsTram 12 · Osmangazi – 75. Yıl', verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:19766622, ref:'36',  kind:'tram', color:'#9B5DE5', official:'EsTram 36 · Otogar – Opera – OGÜ', verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=10' }
  ],
  /* Adana: the operator's metro page answers 404 (12 Dec 2026); M1 is built here but not shipped until it can be checked */
  adana: [
    { rel:7838816, ref:'M1', kind:'subway', color:'#F28C28', official:'Adana Metro M1 · Akıncılar – Hastane', verifiedBy:null }
  ],
};
module.exports = { CITY_LINES, CITY_SRC, NOT_SHIPPED };
