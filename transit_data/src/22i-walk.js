/* ==WALK-START== */
/* The tourist walk (V6.3; Layers › Walks): the part the page always has. The walk itself is walk.js + walk.css + walks.json, with day-money.js, fetched the
   first time one is opened. `tourWalk` is a var and twShown() / twOff() are plain functions because openSheet(), setTab() and the map's
   labels ask about the walk while the app starts, before this file has run. */
var tourWalk = { on: false, code: null, data: null, w: null, p: null, sel: null, armed: false, back: null, layer: null, way: null };
function twShown(){ return !!(tourWalk && tourWalk.on); }
function twOff(byTab){ if(twShown()) twEnd(byTab); }
function renderTourWalk(){ if(twShown()) twPaint(); }                 // called by a language or unit change
/* the sights with a "Walk here" button, and their stop */
const TW_AT = {'Hagia Sophia':'hag','Blue Mosque':'blue','Topkapı Palace':'top','Basilica Cistern':'cis','Hippodrome (Sultanahmet Sq.)':'hip','Grand Bazaar':'baz','Spice Bazaar':'spi','Gülhane Park':'gul'};
const twPart = (tag, o) => new Promise((ok, no) => { const e = document.createElement(tag); Object.assign(e, o); e.onload = ok; e.onerror = () => { e.remove(); no(); }; document.head.appendChild(e); });
async function openTourWalk(id, stop){
  const v = '?v=' + BUILD;
  try{
    /* one load, however often it is tapped: a script that ran twice would stop on its own names */
    await (tourWalk.code = tourWalk.code || (async () => {
      const r = await fetch('transit_data/walks.json' + v); if(!r.ok) throw 0; tourWalk.data = await r.json();
      await twPart('link', { rel:'stylesheet', href:'transit_data/walk.css' + v }); for(const f of ['day-money', 'walk']) await twPart('script', { src:'transit_data/' + f + '.js' + v });
    })());
  }catch(e){ tourWalk.code = null; showToast(t('walkFail'), 'err'); return; }
  twOpen(id, stop);
}
/* "Walk here" on a sight, and the row in Layers */
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-walk-at]'); if(b) openTourWalk('old-city', b.getAttribute('data-walk-at')); });
if(CITY_ID !== 'istanbul') document.getElementById('cardWalks').remove(); else document.getElementById('walkRow').addEventListener('click', () => openTourWalk());
/* "closes in n min" and midnight: once a minute while the walk is open */
setInterval(() => { if(twShown() && !document.hidden) renderTourWalk(); }, 60000);
/* a link or QR code: ?city=istanbul&walk=old-city, read by navStartUrl() (21-history.js) */
function twFromLink(){
  const id = twAsked; if(!id) return;
  if(CITY_ID !== 'istanbul'){ switchCity('istanbul', { walk: id }); return; }
  if(id !== 'old-city') return;
  const wc = document.getElementById('wcOverlay'); if(wc) wc.classList.remove('show');      // not marked as read: it greets them the next time
  openTourWalk(id);
}
twFromLink();
/* ==WALK-END== */
