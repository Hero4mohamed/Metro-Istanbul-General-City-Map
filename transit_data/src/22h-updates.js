/* ===========================================================================
   UPDATES (Settings › App & data › Updates): what changed in each version, newest first
   The notes are transit_data/updates.json, and its first entry is also the app's version number (build.cjs). A release marked dev is
   shown only in developer mode; NEW stays lit until the page has been opened on this device (irn_upd_seen).
   =========================================================================== */
const UPD_KINDS = ['new', 'changed', 'fixed', 'data', 'removed'];
let updList = null, updFailed = false;
const updNewest = () => devOn() ? '__APP_VERSION__' : '__APP_PUBLIC_VERSION__';
function updMark(){
  const seen = lsStr('irn_upd_seen') === updNewest();
  ['updBadge', 'updDot'].forEach(id => { const e = document.getElementById(id); if(e) e.hidden = seen; });
}
function renderUpdates(){
  const body = document.getElementById('updBody'); if(!body) return;
  document.getElementById('updNote').textContent = t('updHave') + ' ' + updNewest();
  if(!updList){ body.innerHTML = '<p class="sp-hint">' + svgEsc(t(updFailed ? 'updFail' : 'updLoading')) + '</p>'; return; }
  const say = o => svgEsc(o[lang] || o.en), fmt = new Intl.DateTimeFormat(LOCALE[lang] || 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  body.innerHTML = updList.filter(v => !v.dev || devOn()).map((v, i) => {
    const kinds = UPD_KINDS.filter(k => v.items.some(it => it.k === k));
    return '<details class="upd-v"' + (i ? '' : ' open') + '><summary><span class="upd-h"><bdi class="upd-n">' + svgEsc(v.v) + '</bdi>' +
      (i ? '' : '<span class="upd-tag">' + svgEsc(t('updLatest')) + '</span>') + (v.dev ? '<span class="upd-tag dev">' + svgEsc(t('updDev')) + '</span>' : '') +
      '<span class="upd-d">' + svgEsc(fmt.format(new Date(v.d + 'T00:00:00Z'))) + '</span></span><b>' + say(v.n) + '</b></summary>' +
      '<p class="upd-s">' + say(v.s) + '</p>' +
      kinds.map(k => '<div class="upd-k upd-' + k + '">' + svgEsc(t('updK_' + k)) + '</div><ul>' +
        v.items.filter(it => it.k === k).map(it => '<li><b>' + say(it.t) + '</b>' + say(it.x) + '</li>').join('') + '</ul>').join('') + '</details>';
  }).join('');
}
async function openUpdates(){
  closeSettings();
  const p = document.getElementById('updPanel');
  p.classList.add('open'); p.scrollTop = 0; document.getElementById('updOverlay').classList.add('on');
  updFailed = false; renderUpdates();
  if(!updList){
    try{ const r = await fetch('transit_data/updates.json?v=' + BUILD); if(!r.ok) throw 0; updList = (await r.json()).versions; }catch(e){ updFailed = true; }
    renderUpdates();
  }
  if(updList){ try{ localStorage.setItem('irn_upd_seen', updNewest()); }catch(e){} updMark(); }
}
function closeUpdates(){ document.getElementById('updPanel').classList.remove('open'); document.getElementById('updOverlay').classList.remove('on'); }
document.getElementById('updOpen').addEventListener('click', openUpdates);
document.getElementById('updX').addEventListener('click', closeUpdates);
document.getElementById('updOverlay').addEventListener('click', closeUpdates);
updMark(); renderUpdates();
