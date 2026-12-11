/* ==========================================================================
   V6.0 Wave 0 — the pre-start loader
   The app's source sits above this in <script type="text/plain" id="tm-app">, so the browser holds it without running it. This
   loader picks the city by the app's own rules (pickCityId in 00-diagnostics.js), fetches that city's data file and the national
   intercity file, puts them on window.__TM and then runs the app by inserting its source as a normal inline script: synchronous,
   global, exactly as before. CSP allows it because the build hashes every inline script, and the inserted text is the same text.
   The file URLs carry this build's stamp, so a page only ever reads its own build's data (the service worker keeps them offline).
   If the data can't be fetched, a short message with a Retry button appears instead of a loading screen that never ends.
   ========================================================================== */
(function(){
  'use strict';
  const BUILD = "__BOOT_BUILD__";
  const FILES = __BOOT_FILES__;

  /* ==TMPICK-PURE-START== */
  /* the city to open: ?city= if it is one of ours, else the stored city if it is, else İstanbul. `known` is a list, so 'toString'
     and other Object.prototype names are never "ours" (a stored 'toString' once broke every start). */
  function tmPickCity(search, stored, known){
    const ours = id => typeof id === 'string' && known.indexOf(id) >= 0;
    let q = null;
    try{ q = new URLSearchParams(search).get('city'); }catch(e){}
    if(ours(q)) return q;
    if(ours(stored)) return stored;
    return 'istanbul';
  }
  /* ==TMPICK-PURE-END== */

  const MSG = {
    en: ["Couldn't load the map data. Check your connection and try again.", 'Try again'],
    tr: ['Harita verileri yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.', 'Tekrar dene'],
    ar: ['تعذّر تحميل بيانات الخريطة. تحقّق من اتصالك وحاول مرة أخرى.', 'أعد المحاولة'],
    fr: ['Impossible de charger les données de la carte. Vérifiez votre connexion et réessayez.', 'Réessayer'],
  };
  /* the app's language rule (01-i18n.js): the stored choice, else the phone's language, else English */
  function langOf(){
    let s = null;
    try{ s = localStorage.getItem('irn_lang'); }catch(e){}
    if(typeof s === 'string' && Object.prototype.hasOwnProperty.call(MSG, s)) return s;
    const nv = ((typeof navigator !== 'undefined' && navigator.language) || '').toLowerCase();
    for(const l of ['tr', 'ar', 'fr']) if(nv.indexOf(l) === 0) return l;
    return 'en';
  }

  const known = Object.keys(FILES.cities);
  let stored = null;
  try{ stored = localStorage.getItem('irn_city'); }catch(e){}
  const id = tmPickCity(location.search, stored, known);

  const url = p => p + '?v=' + BUILD;
  /* a fetch on a stalled connection (a tunnel, a captive portal) can hang for minutes without failing: give up after 15 s, so the
     rider gets the message and Retry instead of a blank page once the loading screen hides itself (12 s) */
  const WAIT = 15000;
  const getJSON = p => new Promise(function(ok, no){
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const t = setTimeout(function(){ if(ac) ac.abort(); no(new Error('timeout ' + p)); }, WAIT);
    fetch(url(p), ac ? { signal: ac.signal } : undefined)
      .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status + ' ' + p); return r.json(); })
      .then(function(j){ clearTimeout(t); ok(j); }, function(e){ clearTimeout(t); no(e); });
  });
  let started = false;

  function showErr(){
    if(document.getElementById('tm-boot-err')) return;
    const L = langOf(), box = document.createElement('div'), p = document.createElement('p'), b = document.createElement('button');
    box.id = 'tm-boot-err';
    box.setAttribute('role', 'alert');
    if(L === 'ar') box.setAttribute('dir', 'rtl');
    // its own layer above the loading screen (#bootSplash hides itself after 12 s, so the message can't live inside it)
    box.setAttribute('style', 'position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:24px;background:#0E2A3F;color:#fff;font:16px/1.45 system-ui,sans-serif;text-align:center;');
    p.textContent = MSG[L][0];
    p.setAttribute('style', 'margin:0;max-width:32em;');
    b.id = 'tm-boot-retry';
    b.type = 'button';
    b.textContent = MSG[L][1];
    b.setAttribute('style', 'font:inherit;font-weight:600;padding:10px 22px;border-radius:999px;border:0;background:#fff;color:#0E2A3F;cursor:pointer;');
    b.addEventListener('click', function(){ if(box.parentNode) box.parentNode.removeChild(box); load(); });
    box.appendChild(p);
    box.appendChild(b);
    document.body.appendChild(box);
  }

  function load(){
    Promise.all([getJSON(FILES.cities[id]), getJSON(FILES.intercity)]).then(function(res){
      if(started) return;
      started = true;
      /* remembered only now that it has loaded: one that failed (offline, never opened) must not become the city every later start
         is stuck on (final review, 11 Dec) */
      try{ if(new URLSearchParams(location.search).get('city') === id) localStorage.setItem('irn_city', id); }catch(e){}
      const f = res[0];
      window.__TM = { id: id, city: f.city, bus: f.bus, card: f.card, intercity: res[1] };
      const s = document.createElement('script');
      s.textContent = document.getElementById('tm-app').textContent;
      document.body.appendChild(s);
    }, showErr);
  }
  load();
})();
