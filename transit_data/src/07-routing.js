/* ===========================================================================
   3. ROUTING GRAPH (Dijkstra over per-line station nodes + transfers)
   =========================================================================== */
const G = {};            // nodeKey -> [{to,w}]
const nodeMeta = {};     // nodeKey -> {ref, idx, name, lat, lng}
const nameNodes = {};    // folded name -> [nodeKey]
const nkey = (ref,idx) => ref+"#"+idx;

liveLines.forEach(line => {
  /* Route planner B (C1): the line's COMMERCIAL speed (routeRideSpeed, 03-data.js), stops included, so no dwell is added.
     Not the KIND table's speed: that is the map's animation speed (metro 70, Marmaray 95 km/h) and made every rail ride too short. */
  const sp = routeRideSpeed(line.ref, line.kind);
  line.stations.forEach((st,idx) => {
    const k = nkey(line.ref, idx);
    // kind: the line's mode (subway, marmaray, tram...). The route rules need it for station access and hub change minutes.
    /* routeXY also keeps its per-search fields (_ss, _sd, _sr, _sp, _sx, _k) on these shared objects. _sp points at another node,
       and the chains left by different searches can form cycles: never serialise a node object (JSON.stringify would throw). */
    G[k] = []; nodeMeta[k] = { ref:line.ref, idx, name:st.name, lat:st.lat, lng:st.lng, s:st._s, kind:line.kind };
    (nameNodes[fold(st.name)] = nameNodes[fold(st.name)]||[]).push(k);
  });
  for(let i=0;i<line.stations.length-1;i++){
    const a=nkey(line.ref,i), b=nkey(line.ref,i+1);
    const dist = Math.abs(line.stations[i+1]._s - line.stations[i]._s);
    const w = (dist/1000)/sp*60;     // minutes; the commercial speed already holds the stops
    G[a].push({to:b,w}); G[b].push({to:a,w});
  }
});
// transfer edges: ANY two stations on different lines within walking distance.
// Purely distance-gated, so same-named-but-distant stations never link (no
// Bosphorus teleports via name collisions like "Göztepe" / "Bahariye").
/* Route planner B: a change edge keeps its METRES (xm). The planner times it at search time with changeMin at the rider's
   own pace (edgeMin below), because the pace is a setting and a hub change is not a street walk. `w` keeps the old
   TRANSFER_MIN + metres/80 for older readers (dijkstra). p/m are edgeMin's per-pace cache, created here so every change
   edge has one shape. */
const allKeys = Object.keys(nodeMeta);
for(let i=0;i<allKeys.length;i++){
  for(let j=i+1;j<allKeys.length;j++){
    const a=nodeMeta[allKeys[i]], b=nodeMeta[allKeys[j]];
    if(a.ref===b.ref) continue;
    const d = metersBetween([a.lat,a.lng],[b.lat,b.lng]);
    if(d < TRANSFER_M){
      const w = TRANSFER_MIN + d/80;  // base penalty + walking minutes (~80 m/min)
      G[allKeys[i]].push({to:allKeys[j], w, xm:d, p:0, m:0}); G[allKeys[j]].push({to:allKeys[i], w, xm:d, p:0, m:0});
    }
  }
}

// ---- buses in the routing graph (multimodal planning) ----
// Runs once when the lazy bus data arrives (loadBusData in the boot section). Until then the
// planner is rail/ferry-only; afterwards bus nodes + walking transfers join the same graph.
const BUS_SPEED = 18;     // km/h commercial city-bus average
const BUS_DWELL = 0.45;   // minutes per stop
/* The walking links the buses make (V5.2 D3: one place for the limits every list uses). A stop, a pole or a station links to at
   most WALK_LINKS_PER_STOP others within WALK_LINK_M metres, by walkLink: a two-way change edge of the REAL metres (xm), which the
   planner times at search time (edgeMin / changeMin); w = TRANSFER_MIN + metres/80 for older readers; p/m are edgeMin's per-pace
   cache, so every change edge has one shape. */
const WALK_LINK_M = 170, WALK_LINKS_PER_STOP = 5;
/* V5.2 (D3, fix round 1): the station kinds that make their own walking list (integrateBuses). Surface stops only: subway,
   Marmaray, funicular, suburban and cable-car stations keep the links the bus stops and poles give them. With every metro
   station on a long ride opening five bus lines, the search widened (G17 2.28x V5.0, measured); the target (the Metrobüs
   stations' street buses) is met by these three. */
const STATION_LIST_KINDS = new Set(['metrobus', 'tram', 'ferry']);
function walkLink(a, b, dd){ const w = TRANSFER_MIN + dd/80; G[a].push({to:b,w,xm:dd,p:0,m:0}); G[b].push({to:a,w,xm:dd,p:0,m:0}); }
/* Route planner B (C2): the İETT Metrobüs routes sit in the İstanbul bus data as ordinary buses (18 km/h + dwell), but the real
   Metrobüs is already in the graph as the trunk line "Metrobüs". Routed as buses they only made phantom "34AS, 1 stop" cards that
   duplicate or beat the real one. Task 7d: the İETT data also has a bus "T2" (TAKSİM MEYDAN ↔ BEYOĞLU TÜNEL), which is the
   nostalgic tram, already routed as the T2 tram; as a bus it ran at 18 km/h, faster than the real tram.
   This list is read ONLY by the routing layer, through routeSkipsBus: integrateBuses (the graph) and siblingBuses (the planner's
   "or ..." lines and its same-street merge: these lines stop only at Metrobüs stations in the D-100 median, so "or 34AS" beside a
   street bus would mislead). BUS_GRAPH itself, the bus panels, lists and live-bus features still show these lines. Keyed by city
   id, so another city's line named "34" or "T2" is never touched. */
const ROUTE_SKIP_BUS_REFS = { istanbul: new Set(['34', '34A', '34AS', '34B', '34BZ', '34C', '34G', '34Z', 'T2']) };
function routeSkipsBus(ref){ const s = ROUTE_SKIP_BUS_REFS[CITY_ID]; return !!(s && s.has(ref)); }
function integrateBuses(){
/* The skipped lines' stops are kept as walk-only POLES (G6 fix): never a node, so never a ride, an "or" line or a start. An İETT
   Metrobüs pole stands inside its station, and its walking links were what joined the street stops to the Metrobüs station: a
   street pole carries a node per line (19 lines at "BEYLİKDÜZÜ BELEDİYE METROBÜS"), so a street stop's 5 nearest other lines are
   all 0 m away and the station 101 m off never makes its list, and a station makes no list of its own. The poles' links are worked
   out as when they were nodes, and bridgeStations (below) turns them into one direct walk from each street stop a pole linked to
   each station it linked, as long as the real metres between the two. */
const poles = [];
BUS_GRAPH.forEach((line, li) => {
  if(routeSkipsBus(line.ref)){ for(const s of line.stops) poles.push({ lat:s[0], lng:s[1], ref:line.ref }); return; }   // the Metrobüs trunk line (or the T2 tram) stands for these
  const st = line.stops;
  for(let i=0;i<st.length;i++){
    G['b'+li+'_'+i] = [];
    // li: which BUS_GRAPH line (one DIRECTION of the ref) the stop is on; nearbyNodes keeps a candidate per direction
    // (routeXY's per-search fields live on this object too, as on the rail nodes above: never serialise it)
    nodeMeta['b'+li+'_'+i] = { ref:line.ref, idx:i, name: st[i][2] || ((typeof CITY !== 'undefined' && CITY.osm) ? t('busStopUnnamed') : line.ref+' durağı'), unnamed: !st[i][2], lat:st[i][0], lng:st[i][1], kind:'bus', li };   // V6.0 Wave 2: an OSM province's unnamed stop is "Stop", translated
  }
  for(let i=0;i<st.length-1;i++){
    const a='b'+li+'_'+i, b='b'+li+'_'+(i+1);
    const dm = metersBetween([st[i][0],st[i][1]],[st[i+1][0],st[i+1][1]]);
    const w = (dm/1000)/BUS_SPEED*60 + BUS_DWELL;
    G[a].push({to:b,w}); G[b].push({to:a,w});
  }
});
// walking transfers involving buses (bus↔bus & bus↔rail) via a spatial grid, capped per stop
  const CELL = 0.0022, grid = new Map(), all = Object.keys(nodeMeta);
  for(const k of all){ const m=nodeMeta[k]; const ck=Math.round(m.lat/CELL)+'_'+Math.round(m.lng/CELL);
    let arr=grid.get(ck); if(!arr){ arr=[]; grid.set(ck,arr); } arr.push(k); }
  const pgrid = new Map();   // the poles, in the same cells
  poles.forEach((p, pi) => { const ck=Math.round(p.lat/CELL)+'_'+Math.round(p.lng/CELL); let arr=pgrid.get(ck); if(!arr){ arr=[]; pgrid.set(ck,arr); } arr.push(pi); });
  const poleLinks = [];      // [pole, nodeKey or null, otherPole or -1]: the walking links a pole made when it was a node (task 7a)
  for(const k of all){
    const m=nodeMeta[k]; if(m.kind!=='bus') continue;
    const ci=Math.round(m.lat/CELL), cj=Math.round(m.lng/CELL), cands=[];
    for(let di=-1;di<=1;di++) for(let dj=-1;dj<=1;dj++){
      const arr=grid.get((ci+di)+'_'+(cj+dj)); if(!arr) continue;
      for(const k2 of arr){ if(k2===k) continue; const m2=nodeMeta[k2]; if(m2.ref===m.ref) continue;
        const dd=metersBetween([m.lat,m.lng],[m2.lat,m2.lng]); if(dd<WALK_LINK_M) cands.push([dd,k2]); }
    }
    cands.sort((a,b)=>a[0]-b[0]);
    for(let n=0;n<Math.min(cands.length,WALK_LINKS_PER_STOP);n++) walkLink(k, cands[n][1], cands[n][0]);
    if(poles.length) poleNear(m, k, cands);
  }
  /* each pole's own WALK_LINKS_PER_STOP nearest (nodes of any kind, and poles of another line), as when it was a node */
  poles.forEach((p, pi) => { const c = [];
    nearCells(grid, p, k2 => { const m2=nodeMeta[k2]; if(m2.ref===p.ref) return; const dd=metersBetween([p.lat,p.lng],[m2.lat,m2.lng]); if(dd<WALK_LINK_M) c.push([dd,k2,-1]); });
    nearCells(pgrid, p, qi => { const q=poles[qi]; if(q.ref===p.ref) return; const dd=metersBetween([p.lat,p.lng],[q.lat,q.lng]); if(dd<WALK_LINK_M) c.push([dd,null,qi]); });
    c.sort((a,b)=>a[0]-b[0]);
    for(let n=0;n<Math.min(c.length,WALK_LINKS_PER_STOP);n++) poleLinks.push([pi, c[n][1], c[n][2]]);
  });
  bridgeStations(poles, poleLinks);
  /* V5.2 (D3): every SURFACE station (STATION_LIST_KINDS: the Metrobüs, trams, ferries) makes its own list too: its
     WALK_LINKS_PER_STOP nearest bus stops of DISTINCT refs (the nearest stop of each) within WALK_LINK_M. A busy street pole fills
     its own list with the other lines standing at it, 0 m away, so before this 18 Metrobüs stations (Mecidiyeköy, Bahçelievler,
     Şirinevler, Söğütlüçeşme ...) had no walk to a street bus. A pair already joined (by the stop's own list or the poles'
     bridge) is not joined twice. Added last, so every earlier edge keeps its place in its list. */
  for(const k of all){
    const m=nodeMeta[k]; if(!STATION_LIST_KINDS.has(m.kind)) continue;
    const c=[];
    nearCells(grid, m, k2 => { const m2=nodeMeta[k2]; if(m2.kind!=='bus' || m2.ref===m.ref) return; const dd=metersBetween([m.lat,m.lng],[m2.lat,m2.lng]); if(dd<WALK_LINK_M) c.push([dd,k2]); });
    if(!c.length) continue;
    c.sort((a,b)=>a[0]-b[0]);
    const refs=new Set();
    for(const [dd,k2] of c){ const r=nodeMeta[k2].ref; if(refs.has(r)) continue; refs.add(r);
      if(!G[k].some(e => e.to===k2)) walkLink(k, k2, dd);
      if(refs.size>=WALK_LINKS_PER_STOP) break; }
  }
  registerBusPlaces();   // late bus stops join place search + the door-to-door spatial grid

  function nearCells(g, p, f){ const ci=Math.round(p.lat/CELL), cj=Math.round(p.lng/CELL);
    for(let di=-1;di<=1;di++) for(let dj=-1;dj<=1;dj++){ const arr=g.get((ci+di)+'_'+(cj+dj)); if(arr) for(const x of arr) f(x); } }
  /* a pole is linked to street stop k when it would have been among k's WALK_LINKS_PER_STOP nearest other lines (k's own links,
     above, are kept as they are: the poles do not take their places) */
  function poleNear(m, k, cands){ const pc = [];
    nearCells(pgrid, m, pi => { const p=poles[pi]; if(p.ref===m.ref) return; const dd=metersBetween([m.lat,m.lng],[p.lat,p.lng]); if(dd<WALK_LINK_M) pc.push([dd,pi]); });
    if(!pc.length) return;
    pc.sort((a,b)=>a[0]-b[0]);
    let i=0, j=0;
    for(let n=0;n<WALK_LINKS_PER_STOP;n++){   // the first WALK_LINKS_PER_STOP of the two lists merged, a node first on a tie
      if(j>=pc.length) break;
      if(i<cands.length && cands[i][0]<=pc[j][0]) i++; else poleLinks.push([pc[j++][1], k, -1]);
    }
  }
}
/* G6 fix: the walk-only poles' links, made into direct change edges. Poles linked to each other (the 34B and 34BZ poles at one
   spot) are one group; every street-bus stop the group touched gets ONE edge to every station (a non-bus node) the group
   touched, its length the real metres between the two, so the planner times and shows that walk, not two changes via a pole.
   Street stop to street stop through a pole is not added: those stops have their own links. */
function bridgeStations(poles, links){
  const up = poles.map((_, i) => i), root = i => { while(up[i]!==i){ up[i]=up[up[i]]; i=up[i]; } return i; };
  for(const [p, , q] of links) if(q >= 0) up[root(p)] = root(q);
  const groups = new Map();
  for(const [p, k] of links){ if(k == null) continue; const r=root(p); let g=groups.get(r); if(!g){ g={ bus:new Set(), st:new Set() }; groups.set(r,g); }
    (nodeMeta[k].kind==='bus' ? g.bus : g.st).add(k); }
  for(const g of groups.values()) for(const s of g.st) for(const b of g.bus){
    if(G[b].some(e => e.to===s)) continue;   // already linked (its own list, or another group)
    const a=nodeMeta[b], c=nodeMeta[s];
    walkLink(b, s, metersBetween([a.lat,a.lng],[c.lat,c.lng]));
  }
}

// binary min-heap (graph is now ~15k nodes → linear-scan Dijkstra too slow)
function MinHeap(){ this.a=[]; }
MinHeap.prototype.push=function(k,p){ const a=this.a; a.push([p,k]); let i=a.length-1;
  while(i>0){ const par=(i-1)>>1; if(a[par][0]<=a[i][0]) break; const t=a[par];a[par]=a[i];a[i]=t; i=par; } };
MinHeap.prototype.pop=function(){ const a=this.a; if(!a.length) return null; const top=a[0], last=a.pop();
  if(a.length){ a[0]=last; let i=0; const n=a.length; while(true){ let l=2*i+1,r=2*i+2,s=i;
    if(l<n&&a[l][0]<a[s][0])s=l; if(r<n&&a[r][0]<a[s][0])s=r; if(s===i)break; const t=a[s];a[s]=a[i];a[i]=t; i=s; } }
  return top; };

function dijkstra(oName, dName){
  if(fold(oName)===fold(dName)) return null;
  const dest = new Set(nameNodes[fold(dName)]||[]);
  if(!dest.size) return null;
  const dist={}, prev={}, done={}, h=new MinHeap();
  (nameNodes[fold(oName)]||[]).forEach(k=>{ dist[k]=0; prev[k]=null; h.push(k,0); });
  let end=null;
  while(true){
    const top=h.pop(); if(!top) break;
    const du=top[0], u=top[1];
    if(done[u]) continue; done[u]=true;
    if(dest.has(u)){ end=u; break; }
    const adj=G[u]||[];
    for(const e of adj){ if(done[e.to]) continue; const nd=du+e.w;
      if(dist[e.to]===undefined || nd<dist[e.to]){ dist[e.to]=nd; prev[e.to]=u; h.push(e.to,nd); } }
  }
  if(end===null) return null;
  const path=[]; let cur=end; while(cur!=null){ path.unshift(cur); cur=prev[cur]; }
  return { path, total:dist[end] };
}

// ---- spatial index for arbitrary-point (door-to-door) routing + place search ----
const GCELL = 0.0022, nodeGrid = new Map();
for(const k in nodeMeta){ const m=nodeMeta[k]; const ck=Math.round(m.lat/GCELL)+'_'+Math.round(m.lng/GCELL);
  let a=nodeGrid.get(ck); if(!a){ a=[]; nodeGrid.set(ck,a); } a.push(k); }
function nearbyNodes(lat,lng,radius,cap){
  const ci=Math.round(lat/GCELL), cj=Math.round(lng/GCELL), rings=Math.ceil(radius/180)+1, out=[];
  /* Task 7e: a flat-earth pre-test before the haversine. The square of 17 x 17 cells around a busy hub holds thousands of stops
     and most are outside the circle; the flat distance at this latitude is within a fraction of a percent of the haversine at
     these ranges, so with a 2% margin it rejects only stops the haversine would reject too, and the answer is unchanged. */
  const kLat = 111195, kLng = kLat*Math.cos(lat*Math.PI/180), far2 = (radius*1.02)*(radius*1.02);
  for(let di=-rings;di<=rings;di++) for(let dj=-rings;dj<=rings;dj++){
    const a=nodeGrid.get((ci+di)+'_'+(cj+dj)); if(!a) continue;
    for(const k of a){ const m=nodeMeta[k], dy=(m.lat-lat)*kLat, dx=(m.lng-lng)*kLng; if(dy*dy+dx*dx > far2) continue;
      const d=metersBetween([lat,lng],[m.lat,m.lng]); if(d<=radius) out.push([k,d]); }
  }
  out.sort((a,b)=>a[1]-b[1]);
  // Keep the nearest node PER LINE, not simply the nearest N nodes. A busy stop carries a
  // separate node for every line serving it, so a plain "12 nearest" was filled entirely with
  // duplicate bus nodes 50 m away and silently excluded the Metrobüs stop 750 m down the road —
  // the router could then never even consider the one-vehicle ride. One node per ref keeps every
  // MODE reachable while staying the same size for the search.
  /* Route planner B (C3): "per line" means per GRAPH line. A rail ref is one graph line (both directions share its nodes), but a
     bus ref is one BUS_GRAPH line PER DIRECTION (li), and nothing joins them: no ride edge, and no change edge or seeding between
     two nodes of the same ref. Keeping one node per bus REF kept the 99A stop nearest Eminönü (its ring) and the one nearest Eyüp
     (its other direction) and no 99A ride could join the two, so the direct 99A was never offered (G13). A bus keeps one node per
     direction; rail and bus keys are kept apart, so a bus that shares a rail line's name no longer hides it. */
  const seen=new Set(), rail=[], bus=[];
  for(const e of out){ const m=nodeMeta[e[0]], bus1 = m.kind==='bus';
    const key = bus1 ? (m.li != null ? 'L' + m.li : 'b:' + m.ref) : 'r:' + m.ref;
    if(seen.has(key)) continue; seen.add(key);
    (bus1 ? bus : rail).push(e);
  }
  // Rail/BRT/ferry lines are few, so take ALL of them — a hub like Avcılar has 40+ bus lines
  // within walking distance, and capping by distance alone pushed the Metrobüs stop 750 m away
  // out of the candidate set entirely, hiding the obvious one-vehicle ride. Only buses beyond
  // 400 m are capped (below).
  /* Every bus line DIRECTION (C3, above) whose nearest stop is within 400 m of the door is a candidate; `cap` only
     limits the directions BEYOND that. The old plain cap of 12 dropped a line standing 60 m away
     behind 12 other lines at the same stop, so the search boarded one of those, rode 0 stops
     and changed onto the one it wanted: two waits and a change for what is a walk. */
  const NEAR_BUS = 400;
  let nNear = 0; while(nNear < bus.length && bus[nNear][1] <= NEAR_BUS) nNear++;
  return rail.concat(bus.slice(0, nNear + (cap||12)));
}
// query-side folding: ALSO strips Turkish diacritics, so a visitor without a Turkish
// keyboard can type "sisli" / "uskudar" / "kadikoy" and still find Şişli / Üsküdar / Kadıköy.
// (fold() itself must stay diacritic-preserving — station clustering & routing key on it.)
const _foldQMemo = new Map();
const foldQ = s => {
  if(!s) return "";
  let v = _foldQMemo.get(s);
  if(v === undefined){
    v = fold(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\u0131/g,'i');
    if(_foldQMemo.size > 40000) _foldQMemo.clear();
    _foldQMemo.set(s, v);
  }
  return v;
};
/* The curated landmarks are stored under their ENGLISH names, which means a Turkish speaker —
   most of this map's audience — could not find one of them by the name they actually use.
   "Ayasofya", "Kapalıçarşı", "Kız Kulesi", "Sultanahmet Camii" all returned bus stops instead.
   These are the real Turkish names for those same places, not translations invented here; a
   landmark keeps every name it is genuinely known by, in both directions. */
const PLACE_ALIASES = {
  'Hagia Sophia':                 ['Ayasofya', 'Ayasofya Camii', 'Ayasofya Müzesi'],
  'Blue Mosque':                  ['Sultanahmet Camii', 'Sultan Ahmet Camii'],
  'Topkapı Palace':               ['Topkapı Sarayı'],
  'Basilica Cistern':             ['Yerebatan Sarnıcı', 'Bazilika Sarnıcı'],
  'Hippodrome (Sultanahmet Sq.)': ['Sultanahmet Meydanı', 'At Meydanı', 'Hipodrom'],
  'Gülhane Park':                 ['Gülhane Parkı'],
  'Grand Bazaar':                 ['Kapalıçarşı', 'Kapalı Çarşı'],
  'Spice Bazaar':                 ['Mısır Çarşısı'],
  'Süleymaniye Mosque':           ['Süleymaniye Camii'],
  'Book Bazaar (Sahaflar)':       ['Sahaflar Çarşısı', 'Second-hand Book Bazaar'],
  'Rüstem Paşa Mosque':           ['Rüstem Paşa Camii', 'Rustem Pasha Mosque'],
  'Galata Bridge':                ['Galata Köprüsü'],
  'Galata Tower':                 ['Galata Kulesi'],
  'İstiklal Avenue':              ['İstiklal Caddesi', 'İstiklal Cad'],
  'Taksim Square':                ['Taksim Meydanı'],
  'St. Anthony of Padua Church':  ['Sent Antuan Kilisesi', 'St Antoine', 'Saint Antoine'],
  'Galata Mevlevi Lodge Museum':  ['Galata Mevlevihanesi Müzesi', 'Whirling Dervish Museum'],
  'Camondo Stairs':               ['Kamondo Merdivenleri', 'Camondo Steps'],
  'Dolmabahçe Palace':            ['Dolmabahçe Sarayı'],
  'Yıldız Park':                  ['Yıldız Parkı'],
  'Ortaköy Mosque':               ['Ortaköy Camii', 'Büyük Mecidiye Camii'],
  'Bebek Bay':                    ['Bebek Koyu'],
  'Rumeli Fortress':              ['Rumeli Hisarı'],
  'Emirgan Park':                 ['Emirgan Korusu'],
  "Maiden's Tower":               ['Kız Kulesi'],
  'Beylerbeyi Palace':            ['Beylerbeyi Sarayı'],
  'Büyük Çamlıca Hill':           ['Büyük Çamlıca Tepesi', 'Çamlıca Tepesi'],
  'Çamlıca Mosque':               ['Çamlıca Camii'],
  'Üsküdar Waterfront':           ['Üsküdar Sahili'],
  'Chora (Kariye) Mosque':        ['Kariye Camii', 'Kariye Müzesi', 'Chora Church'],
  'Eyüp Sultan Mosque':           ['Eyüp Sultan Camii', 'Eyüpsultan Camii'],
  'Pierre Loti Hill':             ['Piyer Loti Tepesi', 'Piyerloti'],
  'Panorama 1453':                ['Panorama 1453 Tarih Müzesi'],
  "Princes' Islands (ferry)":     ['Adalar', 'Büyükada', 'Prens Adaları'],
};
/* Category words, so "müze" lists the museums and "cami" the mosques instead of matching
   whichever bus stop happens to carry the word. Both languages, since the UI ships both. */
const CAT_WORDS = {
  museum:     ['müze', 'muze', 'museum', 'müzesi'],
  mosque:     ['cami', 'camii', 'mosque', 'camisi'],
  palace:     ['saray', 'sarayı', 'palace'],
  market:     ['çarşı', 'carsi', 'çarşısı', 'pazar', 'bazaar', 'market'],
  park:       ['park', 'parkı', 'korusu', 'bahçe'],
  viewpoint:  ['manzara', 'tepe', 'tepesi', 'seyir', 'viewpoint', 'kule', 'kulesi'],
  waterfront: ['sahil', 'sahili', 'kıyı', 'waterfront', 'koy'],
  historic:   ['tarihi', 'tarih', 'historic', 'antik'],
  landmark:   ['landmark', 'simge'],
};
// folded category word -> [cat], built once
const CAT_LOOKUP = (()=>{ const m=new Map();
  for(const cat in CAT_WORDS) for(const w of CAT_WORDS[cat]){
    const f=foldQ(w); if(!m.has(f)) m.set(f,[]); if(!m.get(f).includes(cat)) m.get(f).push(cat); }
  return m; })();
// searchable places: unique named stops across rail + ferry + bus (rail wins name clashes)
const PLACES = (()=>{ const seen=new Set(), arr=[];
  for(const k in nodeMeta){ const m=nodeMeta[k]; if(!m.name) continue;
    if(m.kind==='bus' && (m.unnamed || m.name===m.ref+' durağı')) continue;       // skip auto-named placeholder stops
    const f=fold(m.name); if(seen.has(f)) continue; seen.add(f);
    arr.push({ name:m.name, lat:m.lat, lng:m.lng, ref:m.ref, bus:m.kind==='bus', _f:f, _q:foldQ(m.name) }); }
  // curated landmarks so "Hagia Sophia", "Galata Tower", "Grand Bazaar" resolve instantly & offline
  ATTRACTIONS.forEach(a=>{ const f=fold(a.name); if(seen.has(f)) return; seen.add(f);
    arr.push({ name:a.name, lat:a.lat, lng:a.lng, poi:true, cat:a.cat, _f:f, _q:foldQ(a.name),
               _alias:(PLACE_ALIASES[a.name]||[]).map(foldQ) }); });
  arr.sort((a,b)=>trCmp(a.name,b.name)); return arr; })();
/* How many distinct line-nodes share a stop name — an interchange is a more likely search
   target than a single-line halt with the same word in it. Counted from nodeMeta rather than
   guessed, and only for rail: every bus line serving a street produces its own node, so the
   same count would just measure how busy the road is. */
const PLACE_DEGREE = (()=>{ const m=new Map();
  for(const k in nodeMeta){ const n=nodeMeta[k]; if(!n.name || n.kind==='bus') continue;
    const f=fold(n.name); if(!f) continue;
    let s=m.get(f); if(!s){ s=new Set(); m.set(f,s); } s.add(n.ref); }
  const out=new Map(); m.forEach((s,f)=>out.set(f,s.size)); return out; })();
// bus stops arrive AFTER first paint (lazy bus-data-<city>.json) → register them into the search
// list + the door-to-door spatial grid once integrateBuses has built their nodes
function registerBusPlaces(){
  const seen=new Set(PLACES.map(p=>p._f));
  for(const k in nodeMeta){ const m=nodeMeta[k]; if(m.kind!=='bus') continue;
    // EVERY bus node joins the routing grid (same stop name is served by many line-nodes)
    const ck=Math.round(m.lat/GCELL)+'_'+Math.round(m.lng/GCELL);
    let a=nodeGrid.get(ck); if(!a){ a=[]; nodeGrid.set(ck,a); } a.push(k);
    // …but the search list only wants one entry per unique real name
    if(!m.name || m.unnamed || m.name===m.ref+' durağı') continue;
    const f=fold(m.name); if(seen.has(f)) continue; seen.add(f);
    PLACES.push({ name:m.name, lat:m.lat, lng:m.lng, ref:m.ref, bus:true, _f:f, _q:foldQ(m.name) });
  }
  PLACES.sort((a,b)=>trCmp(a.name,b.name));
}
// banded Levenshtein, early-exit past 2 — cheap enough for a no-match fallback sweep
function editDist2(a,b){
  const n=a.length, m=b.length; if(Math.abs(n-m)>2) return 3;
  let prev=Array.from({length:m+1},(_,j)=>j), cur=new Array(m+1);
  for(let i=1;i<=n;i++){ cur[0]=i; let rowMin=i;
    for(let j=1;j<=m;j++){ cur[j]=Math.min(prev[j]+1, cur[j-1]+1, prev[j-1]+(a[i-1]===b[j-1]?0:1));
      if(cur[j]<rowMin) rowMin=cur[j]; }
    if(rowMin>2) return 3; const t2=prev; prev=cur; cur=t2; }
  return prev[m];
}
/* Where the search is measured from, so that among equally good matches the near one wins.
   The map centre is what the user is actually looking at; their own position beats it when
   they have shared it. Never a network call, and safe before the map exists. */
function searchOrigin(){
  try{ if(typeof myPos!=='undefined' && myPos && isFinite(myPos.lat)) return {lat:myPos.lat, lng:myPos.lng}; }catch(e){}
  try{ const c=map.getCenter(); if(c && isFinite(c.lat)) return {lat:c.lat, lng:c.lng}; }catch(e){}
  return { lat:CITY.center[0], lng:CITY.center[1] };
}
/* Ranking. The previous order was "every prefix match, then every substring match, each
   alphabetically". That accidentally looked right whenever a station's name was a strict
   prefix of the bus stops around it — "Kadıköy" does sort before "KADIKÖY ANADOLU…" — and
   fell over everywhere else: "sahil" buried the first rail stop at rank 15, "havalimanı" put
   a taxi rank above both airports, "marmaray" found no rail at all, and a query that hit the
   30-result cap, like "camii", returned an alphabetical slice of 30 mosques with no regard
   for which one you were standing next to. So score, and sort by the score.

   Deliberately mild on distance: someone in Beşiktaş typing "Kadıköy" still means Kadıköy, so
   proximity only settles ties between matches of similar quality — it never outranks a better
   name match. */
const _MATCH_EXACT=1000, _MATCH_ALIAS=900, _MATCH_PREFIX=700, _MATCH_WORD=500,
      _MATCH_CAT=430, _MATCH_SUB=300, _MATCH_TYPO=150;
const _WORD_BREAK = " -–—/().,'&";
function placeScore(pl, f, org){
  let m = 0;
  if(pl._q === f) m = _MATCH_EXACT;
  else if(pl._alias && pl._alias.length){
    for(const a of pl._alias){
      if(a === f){ m = Math.max(m, _MATCH_ALIAS); break; }
      if(a.startsWith(f)) m = Math.max(m, _MATCH_ALIAS - 60);
      else if(a.includes(f)) m = Math.max(m, _MATCH_ALIAS - 160);
    }
  }
  if(!m || m < _MATCH_PREFIX){
    /* A prefix match is scaled by how much of the name the query actually covers. Flat-scoring
       every prefix put "HAVALİMANI TAKSİ KOOPERATİFİ" — a taxi rank — above both airports,
       because a 200-point prefix-over-word-match gap outweighed everything else. Covering the
       whole name still scores the full prefix bonus; covering a third of it barely beats a
       word match, which is the honest reading of that match. */
    if(pl._q.startsWith(f))
      m = Math.max(m, _MATCH_WORD + (_MATCH_PREFIX - _MATCH_WORD) * (f.length / pl._q.length));
    else {
      // does it start a word anywhere in the name? scan occurrences — no regex is built per
      // place per keystroke, which at 6,000+ places would be felt on every character typed
      let i = pl._q.indexOf(f), best = 0;
      while(i > 0){
        best = Math.max(best, _WORD_BREAK.indexOf(pl._q.charAt(i-1)) >= 0 ? _MATCH_WORD : _MATCH_SUB);
        if(best === _MATCH_WORD) break;
        i = pl._q.indexOf(f, i + 1);
      }
      if(best) m = Math.max(m, best);
    }
  }
  if(!m) return 0;
  // kind: a rail/ferry station is a likelier destination than one of the many bus stops on a street
  m += pl.bus ? 0 : (pl.poi ? 100 : 130);
  // interchanges outrank single-line halts of the same name
  const deg = PLACE_DEGREE.get(pl._f) || 1;
  m += Math.min(48, (deg - 1) * 12);
  // the shorter of two matching names is usually the canonical one ("Levent" over "LEVENT CAMİİ").
  // Kept small: for prefix matches the coverage scaling above already carries most of this.
  m -= Math.min(20, Math.max(0, pl._q.length - f.length) * 0.4);
  // proximity, as a tie-breaker only
  if(org && isFinite(pl.lat)) m -= Math.min(45, metersBetween([org.lat,org.lng],[pl.lat,pl.lng]) / 1000 * 1.5);
  return m;
}
// shared stop search: scored over name, Turkish alias and category, with a small-typo fallback
function searchPlaces(q){
  const f=foldQ(q); if(!f) return [];
  const org=searchOrigin();
  const cats=CAT_LOOKUP.get(f);
  const scored=[];
  for(const pl of PLACES){
    let s=placeScore(pl, f, org);
    // "müze" should list the museums even though no landmark is literally called that
    if(cats && pl.poi && cats.includes(pl.cat)) s=Math.max(s, _MATCH_CAT + 100 -
      (org && isFinite(pl.lat) ? Math.min(45, metersBetween([org.lat,org.lng],[pl.lat,pl.lng])/1000*1.5) : 0));
    if(s>0) scored.push([s,pl]);
  }
  if(!scored.length && f.length>=3){                    // no direct hit → tolerate 1–2 typos
    const maxD=f.length<=5?1:2;
    for(const pl of PLACES){
      let best=3;
      for(const tok of pl._q.split(/[\s\-–—\/().]+/)){
        if(!tok || Math.abs(tok.length-f.length)>maxD) continue;
        const d=editDist2(f,tok); if(d<best) best=d;
      }
      if(best<=maxD) scored.push([_MATCH_TYPO - best*40 + (pl.bus?0:(pl.poi?100:130))
        - Math.min(35, Math.max(0, pl._q.length-f.length)*0.6), pl]);
    }
  }
  scored.sort((a,b)=> b[0]-a[0] || trCmp(a[1].name, b[1].name));
  return scored.slice(0,30).map(x=>x[1]);
}
/* ---- live place/address geocoder — lets people TYPE any destination (a landmark, a
   neighbourhood, a street) instead of pinning it on the map. Photon (photon.komoot.io) is
   keyless, CORS-open and built for search-as-you-type over OpenStreetMap; results are biased
   to İstanbul's centre and clipped to the city bounds (the door-to-door planner is city-scoped).
   Cached per query, debounced by the caller, aborts after 4.5 s, and fails silently so the
   local stop/landmark search always works offline / on file://. No API key — fits the static site. ---- */
const GEO_CACHE = new Map();
const IST_C = { lat:CITY.center[0], lng:CITY.center[1] };   // geocoder bias = active city centre
const IST_BOX = CITY.box;                                   // clip results to the active city
function geoName(p){
  const ctx = p.district || p.city || p.county || p.state;
  return [p.name, (ctx && ctx!==p.name) ? ctx : null].filter(Boolean).join(', ') || p.name || '—';
}
/* The live Photon lookup — now ONLY a top-up for what the offline places file cannot hold (a house number, a shop
   opened last week). Photon's own README says heavy use "will be throttled or completely banned" and promises no
   availability, so nothing depends on it: it is asked only when the offline search found too little, and not at all when
   the user has turned online lookup off. */
async function photonSearch(q){
  const key = foldQ(q);
  if(!key || key.length < 3) return [];
  if(typeof onlineSearchPref !== 'undefined' && !onlineSearchPref) return [];
  if(GEO_CACHE.has(key)) return GEO_CACHE.get(key);
  const langP = /^(en|de|fr|it)$/.test(lang) ? '&lang='+lang : '';   // Photon's supported UI languages
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=${IST_C.lat}&lon=${IST_C.lng}${langP}`;
  const ctrl = new AbortController(); const timer = setTimeout(()=>ctrl.abort(), 4500);
  try{
    const r = await fetch(url, { signal:ctrl.signal });
    clearTimeout(timer);
    if(!r.ok) throw 0;
    const gj = await r.json();
    const out = [];
    for(const f of (gj.features||[])){
      const c = f.geometry && f.geometry.coordinates; if(!c) continue;
      const lng = +c[0], lat = +c[1];
      if(lat < IST_BOX.s || lat > IST_BOX.n || lng < IST_BOX.w || lng > IST_BOX.e) continue;   // İstanbul only
      const p = f.properties || {};
      out.push({ name: geoName(p), lat, lng, geo:true, ctx: p.district || p.city || p.county || '' });
    }
    GEO_CACHE.set(key, out);
    return out;
  }catch(e){ clearTimeout(timer); GEO_CACHE.set(key, []); return []; }   // offline / blocked / timeout → local only
}
/* Where a typed destination is resolved: the planner's fields, the assistant, the alert deep-links. The offline places
   file answers first and, when it has enough, alone; only a thin answer is topped up from the network, and what the
   network adds is dropped where it repeats something the file already gave. */
async function geocode(q){
  const key = foldQ(q);
  if(!key || key.length < 2) return [];
  await gazWhen(1200);
  const local = gazFind(q, 8);
  if(!gazThin(local.length, q) || key.length < 3) return local;
  const online = await photonSearch(q);
  const fresh = online.filter(o => !local.some(l => foldQ(l.name) === foldQ(o.name) && metersBetween([l.lat,l.lng],[o.lat,o.lng]) < 400));
  return local.concat(fresh);
}
let WALK = 80;        // metres / minute (adjustable via Settings → Walking pace)
/* The fastest thing on THIS city's network, derived rather than assumed. The A* heuristic
   below divides by it, so it must never be lower than an edge's real speed: underestimating the
   remaining travel time is what keeps the heuristic admissible, and an admissible heuristic is
   what keeps the route optimal. It was hard-coded to 100 km/h, which held for metro and
   Marmaray and quietly broke for intercity rail at 200.
   Route planner B (task 7e): it reads the ROUTING speeds only, the ones the graph's edges are timed at: every live line's
   routeRideSpeed (rail, ferries, funiculars, cable cars, the Metrobüs) and the bus speed (a bus edge adds its dwell, so it is
   slower still). Walks and changes are slower than a bus (a change is at most TRANSFER_M in at least 2 minutes). The map's
   animation speeds (KIND, Marmaray 95) are not edge speeds, and a bound looser than the network made A* expand more. A test
   checks every edge of every city against it. */
const FASTEST_KMH = (() => { let m = BUS_SPEED;
  for(const l of (typeof liveLines !== 'undefined' ? liveLines : []))
    { const r = routeRideSpeed(l.ref, l.kind); if(r > m) m = r; }
  return m * 1.05;                                // a little headroom, so equality never rounds the wrong way
})();
const ACCESS = 1100;  // max access-walk to the first/last stop (m)
// route between two arbitrary points (or selected stops): walk to nearby stops → Dijkstra → walk out.
// penalty = optional Set of line refs to discourage boarding (used to surface alternative routes).
// expected wait when boarding a line = half its headway, capped so a rare service doesn't
// dominate the search. Cached per ref (headways are static); cleared when the lazy bus
// schedules arrive so bus waits stop using the fallback.
/* Waiting, as the SEARCH sees it — deliberately line-level, not station-level.

   82% of this graph's 780,000 edges are boardings: every bus line owns its own node at every
   stop it serves, so a busy street is a small clique. Asking the full departure oracle per
   relaxation would mean roughly 640,000 station lookups per search, and a search runs eight
   times per request to build the alternatives. The search only needs enough to RANK — does this
   line run at this hour, and how long is a typical wait for it. The exact per-station departure
   is applied afterwards by itinPlan, which deals in a handful of legs rather than a whole graph.

   Time-dependent, which the old version was not: it charged half a headway for every line at
   every hour, so at 01:50 a route needing a four-hour wait for the first morning bus scored the
   same as one running right now, and duly outranked it. */
const WAIT_HORIZON = 360;        // 6 h. Past this a journey is really "tomorrow", and modelling
                                 // the exact overnight gap only distorts the ranking.
/* Every node carries a numeric refId so the per-line facts below can be reached by array index
   rather than by hashing a string on each of a search's ~50,000 relaxations. */
let _refIds = null, _refCount = 0, _refsBuiltWithBuses = null;
const _waitFacts = [];   // per refId; cleared whenever the ids are rebuilt or a new request starts
function ensureRefIds(){
  const busesIn = (typeof busReady !== 'undefined') ? busReady : false;
  if(_refIds && _refsBuiltWithBuses === busesIn) return;
  _refIds = Object.create(null); _refCount = 0;
  for(const k in nodeMeta){
    const m = nodeMeta[k];
    if(!m || !m.ref) continue;
    // bus and rail are kept apart: the same ref string can name both, and they do not share a timetable
    const key = (m.kind === 'bus' ? 'b:' : 'r:') + m.ref;
    let id = _refIds[key];
    if(id === undefined) id = _refIds[key] = _refCount++;
    m.refId = id;
  }
  _refsBuiltWithBuses = busesIn;
  _waitFacts.length = 0;
}
function clearWaitCache(){ ensureRefIds(); _waitFacts.length = 0; }
/* A line's service window and its typical wait, resolved once per line.

   The bucketed table above was solving the wrong problem. Within its service hours a line's
   expected wait does not vary with the clock at all — it is half the published headway, whatever
   the time. The ONLY time-dependence that matters for ranking is whether the line is running
   yet, which is a pair of comparisons. Recomputing that per ten-minute bucket meant thousands
   of oracle calls on a night-time search, which is why 03:00 cost 394 ms against 65 ms at 09:00.

   The headway and the service window still come from the same places the timeline uses —
   lineHours() for rail, the operator's own first/last for a bus — so the search and the
   timeline cannot drift apart about when a line runs. */
/* Route planner B: rail runs at its PEAK headway in the weekday rush (isPeakRail) and its off-peak one otherwise, so a rail
   line has two sets of facts, cached apart. Buses are unchanged (peak is always false for them). */
function waitKey(refId, peak){ return refId*2 + (peak ? 1 : 0); }
/* The day type the waits use. depDayType() builds an Intl formatter, far too slow to call per relaxation, so routeXY reads it
   once per search and waitAt reuses it. */
let _routeDay = null;
/* V5.2 (B5): set the day the waits use. The wait cache (_waitFacts) holds a bus line's first/last/headway for ONE day type and is
   not keyed by day, so a different day empties it (a planned Saturday search, then an Adventure leg searched for today). */
function useRouteDay(day){
  if(day !== _routeDay){ _routeDay = day; _waitFacts.length = 0; }
  return day;
}
function waitFacts(ref, isBus, refId, peak){
  const key = waitKey(refId, peak);
  const hit = _waitFacts[key];
  if(hit) return hit;
  const h = lineHours(ref);
  let start = h.start, end = h.end, hw = null;
  if(isBus && typeof BUS_SCHED !== 'undefined' && BUS_SCHED[ref]){
    // the operator's own first/last is better than any generic hours string
    const day = _routeDay || depDayType();   // the search's own day (routeXY reads it once), not a clock read per bus line
    let bestFirst = null, bestLast = null;
    for(const dir of BUS_SCHED[ref]){
      const col = dir && dir[day];
      if(!col || !col.first) continue;
      const f = hhmmToMin(col.first), l = hhmmToMin(col.last);
      if(f != null && (bestFirst == null || f < bestFirst)) bestFirst = f;
      if(l != null && (bestLast == null || l > bestLast)) bestLast = l;
      if(col.hw && (hw == null || col.hw < hw)) hw = col.hw;
    }
    if(bestFirst != null){ start = bestFirst; end = (bestLast != null ? bestLast : null); }
  }
  if(hw == null && !isBus){
    // rail with a published timing row: the peak or the off-peak headway, not their average
    const t = (HAS.lineTiming && LINE_TIMING[ref]) || null;
    if(t && t.peak != null && t.off != null) hw = peak ? t.peak : t.off;
  }
  if(hw == null) hw = (isBus && typeof busHeadway === 'function' && busHeadway(ref)) || (lineTiming(ref).hwMin || 10);
  return _waitFacts[key] = { always: h.always, start, end, expWait: expectedWaitFor(hw) };
}
function waitAt(ref, isBus, atMin, refId){
  const now = ((atMin % 1440) + 1440) % 1440;
  const peak = !isBus && isPeakRail(now, _routeDay || (_routeDay = depDayType()));
  const f = _waitFacts[waitKey(refId, peak)] || waitFacts(ref, isBus, refId, peak);
  if(f.always || f.start == null) return f.expWait;
  const end = (f.end == null) ? f.start : f.end;
  // service windows may run past midnight, which is why this is not a simple range test
  const running = (f.start <= end) ? (now >= f.start && now < end) : (now >= f.start || now < end);
  if(running) return f.expWait;
  let until = f.start - now;
  if(until < 0) until += 1440;
  return Math.min(WAIT_HORIZON, until);
}
/* Lines a major disruption has taken out of service. Routing someone onto a suspended line is
   worse than telling them there is no route: the plan looks ordinary and cannot be travelled.
   Scope and severity are the operator's own, and an expired `until` releases the line. */
/* Which nodes this search may not use, precomputed ONTO the node objects.

   Written as a predicate first, and that cost six times the whole search: `blocked(e.to)` ran
   on all 780,000 relaxations, each one a nodeMeta hash lookup plus a Set.has. Marking the nodes
   once — 71,000 property writes — turns the inner loop into a boolean read. The signature guard
   means the eight searches behind one request share the work, since only the line penalty
   differs between them. */
let _blkSig = null;
function markBlocked(avoid, noLine, susp, nodes){
  /* V4.9: `nodes` are single stations a notice closes ('REF#index', 07b-notice-routing.js) */
  const sig = (avoid ? [...avoid].sort().join(',') : '') + '|' +
              (noLine ? [...noLine].sort().join(',') : '') + '|' +
              (susp ? [...susp].sort().join(',') : '') + '|' +
              (nodes ? [...nodes].sort().join(',') : '');
  if(sig === _blkSig) return sig !== '|||';
  for(const k in nodeMeta){
    const m = nodeMeta[k];
    m._blk = !!((avoid && avoid.has(nodeMode(k))) ||
                (susp && susp.size && susp.has(m.ref)) ||
                (noLine && noLine.has(m.ref)) ||
                (nodes && nodes.size && nodes.has(k)));
  }
  _blkSig = sig;
  return sig !== '|||';
}
function suspendedRefs(){
  const out = new Set();
  for(const d of (DISRUPTIONS || [])){
    if(d.scope !== 'line' || d.severity !== 'major') continue;
    if(!disruptionActive(d)) continue;
    if(d.ref) out.add(d.ref);
  }
  return out;
}
// when a search is anchored: the clock for "now", or the departure the traveller chose
function searchStartMin(){
  try{
    if(typeof planWhen !== 'undefined' && planWhen && planWhen.mode === 'depart' && planWhen.min != null)
      return planWhen.min;
  }catch(e){}
  return nowIstanbulMin();
}
/* V5.2 (B5): the day of searchStartMin. A chosen departure earlier than now is tomorrow's (planDayType); anything else starts now,
   today. routeOptions does not use this: it passes the whole plan's day (planDay, arrive-by included) to every search it runs. */
function searchDay(){
  try{
    if(typeof planWhen !== 'undefined' && planWhen && planWhen.mode === 'depart' && planWhen.min != null)
      return planDayType(planWhen, nowIstanbulMin(), istWeekday());
  }catch(e){}
  return depDayType();
}
/* The minutes an edge takes, as shown. A change edge carries its metres (xm) and is timed by changeMin at the rider's pace
   (WALK, a setting): the hub table time inside a big interchange, the street walk x1.35 elsewhere, never under 2 minutes.
   The answer is cached on the edge per pace, because one search relaxes the same edge many times. A ride edge keeps its
   graph minutes. */
function edgeMin(e, um, vm){
  if(e.xm == null) return e.w;
  if(e.p !== WALK){ e.m = changeMin(um.name, um.kind, um.ref, vm.name, vm.kind, vm.ref, e.xm, WALK); e.p = WALK; }
  return e.m;
}
function routeXY(o, d, penalty, startMin, near, dayType){
  /* V5.2 (B5): the day type this search's waits and rail peak use (once per search): the plan's day when routeOptions passes it,
     else the day of searchStartMin. Set first, so a search that finds no stops near an end still leaves the day it was asked for. */
  useRouteDay(dayType != null ? dayType : searchDay());
  /* Route planner B (task 7e): routeOptions runs many searches between the same two points, and the stops near each end are the
     same every time. It passes one Map (`near`) for the whole request, so the grid scan runs once per end, not twice per search
     (~1 ms each at a busy hub, measured). Without it (one search on its own) the scan runs as before. */
  const nb = p => { if(!near) return nearbyNodes(p.lat,p.lng,ACCESS,12);
    const key = p.lat + ',' + p.lng; let v = near.get(key); if(!v) near.set(key, v = nearbyNodes(p.lat,p.lng,ACCESS,12)); return v; };
  const srcs = nb(o);
  const dArr = nb(d);
  if(!srcs.length || !dArr.length) return null;
  const pen = penalty && penalty.size ? penalty : null;
  const avoid = avoidModes.size ? avoidModes : null;             // Settings → Avoid ferries/buses
  // a mode switched off for this trip, or a specific line the traveller chose to avoid
  const noLine = tripAvoidLines.size ? tripAvoidLines : null;
  ensureRefIds();
  /* V4.9: what the operators' notices close (whole lines, stations, track), under the stale rule (07b-notice-routing.js).
     Lines suspended end to end used to come from suspendedRefs() whatever the notices' age; they now follow the same rule. */
  const nr = noticeRoutingNow();
  const nrEdges = nr.edges.size ? nr.edges : null;
  const t0 = (startMin != null) ? startMin : searchStartMin();
  const anyBlocked = markBlocked(avoid, noLine, nr.lines, nr.nodes);
  const blocked = anyBlocked ? (k=>{ const m=nodeMeta[k]; return !!(m && m._blk); }) : (()=>false);
  // Settings → Prefer step-free: bias away from boarding/alighting/transferring at a
  // station we KNOW has no elevator (stepFree===false). A soft penalty, never a block.
  const SF_PEN = 10;
  const sfBad = stepFreePref ? (name=>{ const r=accFor(name); return !!(r && r.stepFree===false); }) : null;
  // ---- transfer cost. The graph only charges the WALK across an interchange (TRANSFER_MIN),
  // which made a change nearly free, so the router happily chained 4 vehicles to save a few
  // minutes. A real change also costs the WAIT for the next service (~half its headway), and
  // the "Fewest changes" preference adds a heavy weight on top so the search itself — not just
  // the final sort — hunts for a one-vehicle ride. Both are synthetic: realTotal below re-sums
  // the graph weights only, so the quoted ETA stays truthful.
  const XFER_PREF = routePref==='easy' ? 20 : 0;
  /* Route planner B, honest costs. Every straight-line walk is multiplied by WALK_DETOUR (streets are not straight), and a
     station costs its access minutes between the street and the platform (a deep Marmaray platform is not a street stop).
     Both are REAL minutes and go into the shown time. */
  const acc = m => stationAccessMin(m.ref, m.kind, m.name);
  const dsts = new Map(); dArr.forEach(([k,dist])=>{ if(blocked(k)) return; const m=nodeMeta[k];
    let w=dist*WALK_DETOUR/WALK + acc(m); if(sfBad && sfBad(m.name)) w+=SF_PEN; dsts.set(k, w); });
  if(!dsts.size) return null;
  /* A*, not plain Dijkstra. The heuristic is the straight-line distance to the destination at
     the fastest speed anything on this network travels, so it can never overestimate and the
     result stays optimal — but it points the search at the destination instead of growing a
     circle around the origin.

     It matters most at night. Once waiting dominates, every frontier node is expensive and a
     blind search expands most of the city before it reaches ANY candidate, which is what took a
     02:20 request to three and a half seconds. Reaching a candidate early gives `best` a real
     value, and `best` is what prunes everything else. */
  /* Flat-earth distance, not haversine: this runs for every relaxed edge, and over a city-sized
     search the trig was a large share of the time. The two differ by well under 0.1% at these
     distances, far inside the slack in FASTEST_KMH, so the heuristic stays a lower bound. */
  const M_LAT = 111195/1000/FASTEST_KMH*60, M_LNG = M_LAT*Math.cos(d.lat*Math.PI/180);
  /* Route planner B (task 7e): a BUS stop knows more. From a bus stop the rest of the journey either stays on buses and feet
     (never faster than BUS_SPEED: a bus edge adds its dwell, a change or a walk is slower) or changes onto a rail line, ferry
     or the Metrobüs, and that change costs the search at least the bus-to-rail penalty (xferPenalty, 4 min) on top of the
     straight line at FASTEST_KMH. The cheaper of the two is still a lower bound, and it stays consistent (each bus edge is no
     faster than BUS_SPEED, the one way off the buses pays the penalty). Most of the graph is bus stops, and the plain bound
     (75 km/h for a stop 2 km away that only a bus reaches) let A* expand them all: 17-27% fewer pops on G1, G2, G12 (task 7e,
     measured). The same idea for slow rail lines (trams, ferries) was measured too and saved under 1%, so it is not here. */
  const H_BUS = Math.max(1, FASTEST_KMH / (BUS_SPEED * 1.05)), OFF_BUS = xferPenalty('bus', 'rail');
  const hOf = m => { const dy=(m.lat-d.lat)*M_LAT, dx=(m.lng-d.lng)*M_LNG, r=Math.sqrt(dx*dx+dy*dy);
    return m.kind === 'bus' ? Math.min(r*H_BUS, r + OFF_BUS) : r; };
  /* Two clocks per node. dist = SEARCH cost: real minutes plus the synthetic penalties (a used line +45, SF_PEN, XFER_PREF,
     the mode-pair change penalty). real = REAL minutes only: walks, access, rides, change minutes and waits. Every wait is
     read on the real clock, at the moment you reach the boarding stop; reading it on the search cost (which carries the
     penalties) asked the timetable about a moment you are not there. */
  /* Task 7e: the per-search state lives ON the node objects, stamped with this search's own stamp object: _ss the stamp, _sd the search
     cost (dist), _sr the real clock, _sp the node it was reached from (null for a starting node), _sx done, _k its key. It
     used to be four string-keyed objects (dist, real, prev, done), and the loop below made about four hash lookups per relaxed
     edge; a property read on the node object is far cheaper (routeXY was ~80% of a request, measured). The stamp is a fresh
     object, so no two searches can share one; a node whose stamp is not this search's has not been reached. The heap holds
     the node objects. */
  const S = {}, h = new MinHeap();
  const reach = (m, k, w, r, from) => { m._ss = S; m._sd = w; m._sr = r; m._sp = from; m._sx = false; m._k = k; h.push(m, w + hOf(m)); };
  srcs.forEach(([k,mm])=>{ if(blocked(k)) return; const m=nodeMeta[k];
    const r0 = mm*WALK_DETOUR/WALK + acc(m);   // from the door to the platform
    /* The FIRST boarding costs a wait too. Charging it only at changes made starting a journey
       free, which is where the ranking bug bit hardest: at 01:50 a route beginning on a line
       that does not run until 06:00 opened at zero cost and won. */
    const wt = waitAt(m.ref, m.kind==='bus', t0 + r0, m.refId);
    let w = r0 + wt;
    if(pen && pen.has(m.ref)) w+=45;   // discourage starting on a used line
    if(sfBad && sfBad(m.name)) w+=SF_PEN;
    if(m._ss!==S||w<m._sd) reach(m, k, w, r0+wt, null); });
  /* A starting node may not CHANGE vehicle (that is a 0-stop ride, a walk dressed up as one). A line
     that is only a short change-walk from a starting stop (beyond the 400 m door zone, or behind
     the cap) is therefore seeded as a starting node in its own right. Skipped only when that very
     node is already a starting node: a line's other direction or branch may still need seeding, with the walk to the stop plus
     the change walk as its access cost. seedWalk keeps that walk so oWalk below reports it honestly.
     Task 4: the rider never goes down into the starting stop: they walk along the STREET past it to the seeded line's
     stop and enter there. So the seeded start costs the walk x1.35 to the starting stop, then the change edge's metres
     walked x1.35 as a street walk (no hub time, no 2-minute floor: it is not a change), then the SEEDED stop's own access
     minutes (seedAcc), and the wait is read when you reach its platform. */
  const seedWalk = {}, seedAcc = {};
  { const srcNodes = new Set(); srcs.forEach(([k])=>{ if(!blocked(k)) srcNodes.add(k); });
    srcs.forEach(([k,mm])=>{ if(blocked(k)) return; const um=nodeMeta[k], walk0 = mm*WALK_DETOUR/WALK;
      for(const e of (G[k]||[])){ const vm=nodeMeta[e.to];
        if(!vm || vm.ref===um.ref || srcNodes.has(e.to) || blocked(e.to)) continue;
        if(nrEdges && nrEdges.has(k + '>' + e.to)) continue;
        const a0 = acc(vm), walk = walk0 + (e.xm != null ? e.xm*WALK_DETOUR/WALK : e.w), r0 = walk + a0;
        const wt = waitAt(vm.ref, vm.kind==='bus', t0 + r0, vm.refId);
        let w = r0 + wt;
        if(pen && pen.has(vm.ref)) w+=45;
        if(sfBad && sfBad(vm.name)) w+=SF_PEN;
        if(vm._ss!==S||w<vm._sd){ seedWalk[e.to]=walk; seedAcc[e.to]=a0; reach(vm, e.to, w, r0+wt, null); } } }); }
  let best=Infinity, bestEnd=null;
  while(true){ const top=h.pop(); if(!top) break; const um=top[1], u=um._k;
    if(um._sx) continue; um._sx=true;
    const du=um._sd, ru=um._sr;
    if(top[0]>best) break;                       // nothing still queued can beat the best found
    if(dsts.has(u)){ const tot=du+dsts.get(u); if(tot<best){ best=tot; bestEnd=um; } }
    const adj=G[u]||[];
    for(const e of adj){
      /* One nodeMeta lookup per edge. It used to be two — once inside blocked(), once here —
         and at 780,000 relaxations a redundant hash lookup is not a rounding error. */
      const vm=nodeMeta[e.to];
      if(vm._ss===S && vm._sx) continue;
      if(anyBlocked && vm._blk) continue;
      if(nrEdges && nrEdges.has(u + '>' + e.to)) continue;           // track a notice closes (V4.9)
      let nd, rv;
      if(vm.ref!==um.ref){                       // this edge is a CHANGE of vehicle
        /* A starting node may not change vehicle: that is "board here, ride 0 stops, change", a
           walk dressed up as a ride. If the line you want is nearby it is a source in its own right. */
        if(um._sp===null) continue;
        const arr = ru + edgeMin(e, um, vm);   // the real clock at the next stop, after the change walk
        /* Task 7e: a wait is never negative and the penalties below only add, so a stop this search already reached at no
           more than the cost without them cannot improve: its wait need not be read. In a bus clique most change edges end
           here. (Rounding is monotonic, so this skips only edges the test at the bottom would reject.) */
        if(vm._ss===S && du + (arr - ru) + XFER_PREF + xferPenalty(um.kind||'rail', vm.kind||'rail') >= vm._sd) continue;
        // the wait depends on WHEN you get here, which is what makes the search time-dependent
        rv = arr + waitAt(vm.ref, vm.kind==='bus', t0 + arr, vm.refId);
        /* the search pays the real minutes plus the mode-pair change penalty (rail 2, rail-bus 4, bus-bus 7), which never
           reaches a shown time */
        nd = du + (rv - ru) + XFER_PREF + xferPenalty(um.kind||'rail', vm.kind||'rail');
        if(pen && pen.has(vm.ref)) nd+=45;       // discourage re-boarding a line used by a previous option
        if(sfBad && sfBad(vm.name)) nd+=SF_PEN;  // penalise transferring at a non-step-free station
      } else { rv = ru + e.w; nd = du + e.w; }
      if(vm._ss!==S||nd<vm._sd) reach(vm, e.to, nd, rv, um); }
  }
  if(bestEnd===null) return null;
  const path=[]; let cur=bestEnd; while(cur!=null){ path.unshift(cur._k); cur=cur._sp; }
  const first=nodeMeta[path[0]], lastN=bestEnd;
  /* Re-sum the real minutes along the chosen path, dropping the synthetic penalties so the quoted
     journey time stays truthful. It retraces the search's real clock step by step, so the two agree. Waiting is accumulated
     SEPARATELY: `total` keeps its long standing meaning of moving time (walks x1.35, station access, rides, change minutes),
     which is what the headline shows, while `waitTotal` carries what the clock costs. Ranking uses their sum — a route that
     is quick once you are moving but starts with a four-hour wait is not a good route. */
  const seeded = (path[0] in seedWalk);
  const oWalk = (path[0] in seedWalk) ? seedWalk[path[0]] : metersBetween([o.lat,o.lng],[first.lat,first.lng])*WALK_DETOUR/WALK;
  const oAcc = seeded ? seedAcc[path[0]] : acc(first);
  const dWalk = metersBetween([lastN.lat,lastN.lng],[d.lat,d.lng])*WALK_DETOUR/WALK;
  const dAcc = acc(lastN);
  let realTotal = oWalk + oAcc;
  let waitTotal = waitAt(first.ref, first.kind==='bus', t0 + realTotal, first.refId);
  for(let i=1;i<path.length;i++){ const a=path[i-1], b=path[i]; const adj=G[a]||[]; let w=Infinity;
    const am=nodeMeta[a], bm=nodeMeta[b];
    for(const e of adj) if(e.to===b){ const x=edgeMin(e, am, bm); if(x<w) w=x; }
    if(w<Infinity) realTotal+=w;
    if(am && bm && bm.ref!==am.ref)
      waitTotal += waitAt(bm.ref, bm.kind==='bus', t0 + realTotal + waitTotal, bm.refId);
  }
  realTotal += dAcc + dWalk;                     // last: platform to street, then the walk to the door
  return { path, total:realTotal, waitTotal, doorTotal: realTotal + waitTotal, startMin: t0,
           oWalk, dWalk, accessMin:[oAcc, dAcc], origin:o, dest:d };
}
// other bus lines that also connect a leg's boarding & alighting stops (direction-agnostic; routed lines only: routeSkipsBus)
function siblingBuses(b, a, exclude){
  const R=300, out=new Set();
  /* A box test before the haversine: a stop more than R/111195 degrees of latitude (or the same in longitude, widened by
     1/cos) away cannot be within R, and that rejects almost every stop in the city cheaply. The 5% margin keeps every stop
     the haversine would accept, so the answer is unchanged; it was ~30 ms per call (route planner B task 5, measured). */
  const dLat = R/111195*1.05, dLngB = dLat/Math.cos(b[0]*Math.PI/180), dLngA = dLat/Math.cos(a[0]*Math.PI/180);
  const nearB = s => Math.abs(s[0]-b[0])<=dLat && Math.abs(s[1]-b[1])<=dLngB && metersBetween([s[0],s[1]],b)<=R;
  const nearA = s => Math.abs(s[0]-a[0])<=dLat && Math.abs(s[1]-a[1])<=dLngA && metersBetween([s[0],s[1]],a)<=R;
  for(const line of BUS_GRAPH){
    if(line.ref===exclude || routeSkipsBus(line.ref)) continue;   // never "or 34AS": the Metrobüs stops only in the median
    let bi=-1, ai=-1;
    for(let i=0;i<line.stops.length;i++){ const s=line.stops[i];
      if(bi<0 && nearB(s)) bi=i;
      if(ai<0 && nearA(s)) ai=i;
      if(bi>=0 && ai>=0) break; }
    if(bi>=0 && ai>=0 && bi!==ai) out.add(line.ref);
  }
  return [...out].sort((x,y)=>(parseInt(x)||1e9)-(parseInt(y)||1e9)||trCmp(x,y));
}

