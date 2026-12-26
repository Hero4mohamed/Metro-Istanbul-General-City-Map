/* ==WALK-START== */
/* The tourist walks (V6.3): the part the page always has. The walks are walk.js + walk.css + walks.json, with day-money.js, fetched the
   first time one is opened. `tourWalk` is a var and twShown() / twOff() are plain functions because openSheet(), setTab() and the map's
   labels ask about the walk while the app starts, before this file has run. */
var tourWalk = { on: false, code: null, data: null, w: null, p: null, sel: null, armed: false, back: null, layer: null, way: null };
function twShown(){ return !!(tourWalk && tourWalk.on); }
function twOff(byTab){ if(twShown()) twEnd(byTab); }
function renderTourWalk(){ if(twShown()) twPaint(); }                 // called by a language or unit change
/* the sights with a "Walk here" button, and their stop */
const TW_AT = {'Hagia Sophia':'hag','Blue Mosque':'blue','Topkapı Palace':'top','Basilica Cistern':'cis','Hippodrome (Sultanahmet Sq.)':'hip','Grand Bazaar':'baz','Spice Bazaar':'spi','Gülhane Park':'gul',
  'Taksim Square':'tak','İstiklal Avenue':'ist','St. Anthony of Padua Church':'ant','Galata Mevlevi Lodge Museum':'mev','Galata Tower':'gal','Camondo Stairs':'kam','Galata Bridge':'brg',
  'Süleymaniye Mosque':'sul','Book Bazaar (Sahaflar)':'sah','Rüstem Paşa Mosque':'rus'};
const twPart = (tag, o) => new Promise((ok, no) => { const e = document.createElement(tag); Object.assign(e, o); e.onload = ok; e.onerror = () => { e.remove(); no(); }; document.head.appendChild(e); });
/* one load, however often it is asked for: a script that ran twice would stop on its own names */
function twParts(){
  const v = '?v=' + BUILD;
  return tourWalk.code = tourWalk.code || (async () => {
    const r = await fetch('transit_data/walks.json' + v); if(!r.ok) throw 0; tourWalk.data = await r.json();
    await twPart('link', { rel:'stylesheet', href:'transit_data/walk.css' + v }); for(const f of ['day-money', 'walk']) await twPart('script', { src:'transit_data/' + f + '.js' + v });
  })().catch(e => { tourWalk.code = null; throw e; });
}
async function openTourWalk(id, stop){
  try{ await twParts(); }catch(e){ showToast(t('walkFail'), 'err'); return; }
  twOpen(id, stop);
}
/* "Walk here" on a sight; the row in Layers opens the list of walks, which is in Tourist mode (22j) */
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-walk-at]'); if(b) openTourWalk(null, b.getAttribute('data-walk-at')); });
if(CITY_ID !== 'istanbul') document.getElementById('cardWalks').remove(); else document.getElementById('walkRow').addEventListener('click', () => touristMode(true).then(() => { if(tmShown()) tmTab('walks'); }));
/* "closes in n min" and midnight: once a minute while the walk is open */
setInterval(() => { if(!document.hidden){ renderTourWalk(); renderTourist(); } }, 60000);
/* a link or QR code: ?city=istanbul&walk=old-city, read by navStartUrl() (21-history.js) */
function twFromLink(){
  const id = twAsked; if(!id) return;
  if(CITY_ID !== 'istanbul'){ switchCity('istanbul', { walk: id }); return; }
  if(['old-city', 'beyoglu', 'bazaars'].indexOf(id) < 0) return;
  const wc = document.getElementById('wcOverlay'); if(wc) wc.classList.remove('show');      // not marked as read: it greets them the next time
  openTourWalk(id);
}
twFromLink();
/* ==WALK-END== */
