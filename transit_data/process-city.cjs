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
                   kayseri:'raw/rail-geom-wave1b.json', samsun:'raw/rail-geom-wave1b.json', bilecik:'raw/rail-geom-wave1b.json',
                   /* V6.0.2c: fetch-city-rail.cjs v602c */
                   adana:'raw/rail-geom-v602c.json', sakarya:'raw/rail-geom-v602c.json', eskisehir:'raw/rail-geom-v602c.json' };
const RL = require('./rail-lines.cjs');
/* V6.0.2c: the line options
     officialStops: 'adana-portal'   the stations Adana Büyükşehir's transport portal lists (raw/adana-metro-stations.json, from
                                     fetch-adana-metro.cjs), in id order 1000001 Hastane … 1000013 Akıncılar, each placed at the
                                     OSM relation's stop it pairs with (within PLACE_M of the portal's own, rounded, position)
                    [{label, node}]  the operator's station labels as its page prints them, each placed at the named OSM node
     stops: 'near'                   the OSM tram stop points within NEAR_M of the line's route from ends[0] to ends[1] through its
                                     ways (rail-lines.cjs routeLine), one per name, in ride order; ring: true comes back round the loop
     track: 'railBox'                the track: the way over the fetched railway=rail ways from the first stop to the last
     ends: [a, b]                    the operator's two ends (OSM's spelling); the build stops if the line's stops end elsewhere */
const NEAR_M = 30, PLACE_M = 250;
const CITY_LINES = {
  /* ---- V6.0.2c (14 Dec 2026) ----
     Adana, ulasimbilgi.adana.bel.tr/metro (the portal's API): 13 stations Hastane – Akıncılar; the owner accepted using its
     timetable (rail-timing.cjs). The portal's fares link answers 404: no fare. */
  adana: [
    { rel:7838816, ref:'M1', kind:'subway', color:'#F28C28', official:'Adana Metro M1 · Hastane – Akıncılar', officialStops:'adana-portal', ends:['Hastane', 'Akıncılar'],
      verifiedBy:'https://ulasimbilgi.adana.bel.tr/metro' }
  ],
  /* Sakarya, ulasim.sakarya.bel.tr/ulasim/adaray/a1-adaray-51 (read 14 Dec 2026): "A1 ADARAY" runs Mithatpaşa – Arifiye during
     the Ray Dönüşümü ve Yeşil Koridor works; Güzergah lists the five labels below. OSM 9111421 is the whole Adapazarı – Arifiye
     line and lacks its track at Mithatpaşa, so the track is the way over every OSM railway line in the corridor (fetch-city-rail.cjs
     railBox) from Mithatpaşa to Arifiye. The nodes: Mithatpaşa station 13526005984 (not a member of the relation), and the
     relation's own stops 32 Evler (= Otuzikievler), Terminal (= Yeni Terminal), Bahçelievler, Arifiye. */
  sakarya: [
    { rel:9111421, ref:'A1', kind:'suburban', color:'#00843D', official:'ADARAY A1 · Mithatpaşa – Arifiye', track:'railBox',
      officialStops:[{ label:'A1 - MİTHATPAŞA GAR', node:13526005984 }, { label:'A1 - OTUZİKİEVLER İSTASYONU', node:2695641021 },
                     { label:'A1 - YENİ TERMİNAL', node:2695557441 }, { label:'A1 - BAHÇELİEVLER İSTASYONU', node:6169298585 },
                     { label:'A1 - ARİFİYE GAR', node:12297310092 }],
      verifiedBy:'https://ulasim.sakarya.bel.tr/ulasim/adaray/a1-adaray-51' }
  ],
  /* Eskişehir, estram.com.tr: the nine lines its timetable page names in text (sayfalar_id=19 numbers them on the line scheme).
     Stops by position (stops:'near'): the per-line stop lists are pictures too small to read, and OSM relations carry few or no
     stop members, but OSM maps every EsTram stop as a point. Each line's ends are the operator's, OGÜ = Osmangazi Üniversitesi.
     Lines 1 and 3 end at SSK as the operator says; their relations also hold the track on to Uluönder (the next stop of 8 and 9),
     where they turn, so Uluönder is left off them (allowOff, checked 14 Dec 2026). Colours from the operator's line scheme (cosmetic). */
  eskisehir: [
    { rel:16464065, ref:'1',  kind:'tram', color:'#E63946', official:'EsTram 1 · Otogar – SSK', stops:'near', allowOff:['Uluönder'], ends:['Otogar', 'SSK'], verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:16464070, ref:'3',  kind:'tram', color:'#C77DFF', official:'EsTram 3 · OGÜ – SSK', stops:'near', allowOff:['Uluönder'], ends:['Osmangazi Üniversitesi', 'SSK'], verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:6800375,  ref:'4',  kind:'tram', color:'#00B4D8', official:'EsTram 4 · Otogar – OGÜ', stops:'near', ends:['Otogar', 'Osmangazi Üniversitesi'], verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:6799070,  ref:'7',  kind:'tram', color:'#FB8500', official:'EsTram 7 · OGÜ – Çankaya ring', stops:'near', ring:true, ends:['Osmangazi Üniversitesi', 'Çankaya'], verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:15354959, ref:'8',  kind:'tram', color:'#9D4EDD', official:'EsTram 8 · SSK – Batıkent ring', stops:'near', ring:true, ends:['SSK', 'Batıkent'], verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:15354960, ref:'9',  kind:'tram', color:'#2A9D8F', official:'EsTram 9 · SSK – Çamlıca ring', stops:'near', ring:true, ends:['SSK', 'Çamlıca'], verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:6800876,  ref:'10', kind:'tram', color:'#E9C46A', official:'EsTram 10 · Şehir Hastanesi – Kumlubel', stops:'near', ends:['Şehir Hastanesi', 'Kumlubel'], verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:6800648,  ref:'12', kind:'tram', color:'#43AA8B', official:'EsTram 12 · 75. Yıl – OGÜ', stops:'near', ends:['75.Yıl', 'Osmangazi Üniversitesi'], verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=19' },
    { rel:19766622, ref:'36', kind:'tram', color:'#ADB5BD', official:'EsTram 36 · Otogar – Opera – OGÜ', stops:'near', ends:['Otogar', 'Osmangazi Üniversitesi'], verifiedBy:'https://www.estram.com.tr/sayfalar.php?sayfalar_id=10' }
  ],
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
  const relById = {}, nodeById = {}, railWays = [];
  for (const e of raw.elements) {
    if (e.type === 'relation') relById[e.id] = e; else if (e.type === 'node') nodeById[e.id] = e;
    else if (e.type === 'way' && e.geometry && e.tags && e.tags.railway === 'rail') railWays.push(e.geometry.map(g => [g.lat, g.lon]));   // V6.0.2c railBox
  }
  return (SRC_CACHE[file] = { relById, nodeById, railWays });
}

const ONLY = require.main === module ? process.argv.slice(2) : ['--required: build nothing'];
for (const city of Object.keys(CITY_LINES).filter(c => !ONLY.length || ONLY.includes(c))) {
  const { relById, nodeById, railWays } = loadSrc(CITY_SRC[city] || 'city-geom.json');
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
    /* V6.0.2c: the stops from the operator's own list, or by position; the track cut to them; their ends checked */
    let paths2 = paths;
    if (cfg.officialStops || cfg.stops === 'near') {
      if (cfg.officialStops === 'adana-portal') {
        const list = JSON.parse(fs.readFileSync(path.join(DIR, 'raw', 'adana-metro-stations.json'), 'utf8'));
        stations = list.filter(s => String(s.IsDeleted) === '0').sort((a, b) => +a.Id - +b.Id)
          .map(s => ({ name: RL.portalName(s.Name), lat: +(+s.Lat).toFixed(5), lng: +(+s.Lon).toFixed(5) }));
        /* the portal's positions are rounded and up to ~220 m from the track (its Hastane): each station sits at the OSM relation's
           stop of the same place instead, paired in order (13 and 13), each pair within PLACE_M or the build stops */
        const osm = (rel.members || []).filter(m => m.type === 'node' && m.role === 'stop').map(m => nodeById[m.ref]).filter(Boolean);
        if (osm.length !== stations.length) { console.error('  ! ' + cfg.ref + ': the portal lists ' + stations.length + ' stations, the OSM relation ' + osm.length + ' stops'); process.exit(1); }
        const d0 = RL.meters([osm[0].lat, osm[0].lon], [stations[0].lat, stations[0].lng]);
        const d1 = RL.meters([osm[osm.length - 1].lat, osm[osm.length - 1].lon], [stations[0].lat, stations[0].lng]);
        if (d1 < d0) osm.reverse();
        stations = stations.map((s, i) => {
          const d = RL.meters([osm[i].lat, osm[i].lon], [s.lat, s.lng]);
          if (d > PLACE_M) { console.error('  ! ' + cfg.ref + ': ' + s.name + ' is ' + d.toFixed(0) + ' m from the OSM stop paired with it'); process.exit(1); }
          return { name: s.name, lat: +osm[i].lat.toFixed(5), lng: +osm[i].lon.toFixed(5) };
        });
      } else if (Array.isArray(cfg.officialStops)) {
        stations = cfg.officialStops.map(o => {
          const n = nodeById[o.node];
          if (!n) { console.error('  ! stop node ' + o.node + ' of ' + cfg.ref + ' is not in the fetched data'); process.exit(1); }
          return { name: RL.portalName(o.label), lat: +n.lat.toFixed(5), lng: +n.lon.toFixed(5) };
        });
      } else {
        const pool = Object.values(nodeById).filter(n => n.tags && n.tags.name && (n.tags.railway === 'tram_stop' || (n.tags.public_transport === 'stop_position' && n.tags.tram === 'yes')))
          .map(n => ({ name: cleanName(n.tags.name), lat: +n.lat.toFixed(5), lng: +n.lon.toFixed(5) }));
        try {
          const rt = RL.routeLine(ways, pool, cfg.ends, { maxM: NEAR_M, ring: !!cfg.ring, allowOff: cfg.allowOff });
          stations = rt.stations;
          paths2 = [simplify(rt.track, 0.00004).map(p => [+p[0].toFixed(5), +p[1].toFixed(5)])];   // the route it rides, drawn once
        }
        catch (e) { console.error('  ! ' + cfg.ref + ': ' + e.message); process.exit(1); }
      }
      /* an official list runs in its own order: the track is turned to run the same way (the app measures rides along it) */
      if (cfg.officialStops && paths2.length === 1 && stations.length > 1) {
        const sA = RL.project(paths2[0], [stations[0].lat, stations[0].lng]).s, sB = RL.project(paths2[0], [stations[stations.length - 1].lat, stations[stations.length - 1].lng]).s;
        if (sA > sB) paths2 = [paths2[0].slice().reverse()];
      }
      if (cfg.ends) { try { RL.checkEnds(cfg.ref, stations, cfg.ends, !!cfg.ring); } catch (e) { console.error('  ! ' + e.message); process.exit(1); } }
      if (cfg.track === 'railBox') {   // the track: the way over OSM's railway lines from the first stop to the last, past every stop
        try {
          const rt = RL.routeLine(railWays, stations, [stations[0].name, stations[stations.length - 1].name], { maxM: NEAR_M, allowOff: stations.map(s => s.name) });
          const k = s => s.name.toLocaleLowerCase('tr'), got = new Set(rt.stations.map(k));
          const off = stations.filter(s => !got.has(k(s)));
          if (off.length) throw new Error(off.map(s => s.name).join(', ') + ' not on the track from ' + stations[0].name + ' to ' + stations[stations.length - 1].name);
          paths2 = [simplify(rt.track, 0.00004).map(p => [+p[0].toFixed(5), +p[1].toFixed(5)])];
        } catch (e) { console.error('  ! ' + cfg.ref + ': ' + e.message); process.exit(1); }
      }
    }
    // A fragmented relation (İZBAN stitches into 41 chains) means chains[0] covers only part of
    // the corridor, so projecting onto it mis-sorts the rest. For those, order along the axis
    // between the two farthest-apart stations — correct for a linear commuter corridor.
    if (cfg.officialStops || cfg.stops === 'near') {
      /* already in the operator's order, or in ride order along the track */
    } else if (cfg.order === 'members') {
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
    out.push({ ref: cfg.ref, kind: cfg.kind, color: cfg.color, paths: paths2, stations,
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

/* V6.0 Wave 1b wrote Eskişehir and Adana down here as not shipped; V6.0.2c ships both (CITY_LINES above) */
const NOT_SHIPPED = {};
module.exports = { CITY_LINES, CITY_SRC, NOT_SHIPPED };
