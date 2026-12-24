/* ==TOUR-START== */
/* Tourist mode (V6.5, İstanbul): the part the page always has. The mode itself is tourist.js + tourist.css + tourist.json, with the walk's files,
   fetched the first time it is switched on. `tourist` is a var and tmShown() / tmSync() are plain functions because setTab(), openSheet() and
   the map's labels ask about the mode while the app starts, before this file has run. */
var tourist = { on: false, code: null };
function tmShown(){ return !!(tourist && tourist.on); }
function tmSync(){ if(tmShown()) tmDraw(); }                          // the map was rebuilt: put the mode's lines and places back on it
function renderTourist(){ if(tmShown()) tmPaint(); }                  // called by a language or unit change
async function touristMode(on){
  if(!on){ if(tmShown()) tmLeave(); return; }
  try{ await (tourist.code = tourist.code || (async () => {
    await twParts(); const v = '?v=' + BUILD, r = await fetch('transit_data/tourist.json' + v); if(!r.ok) throw 0; tourist.data = await r.json();
    await twPart('link', { rel:'stylesheet', href:'transit_data/tourist.css' + v }); await twPart('script', { src:'transit_data/tourist.js' + v });
  })()); }catch(e){ tourist.code = null; showToast(t('tmFail'), 'err'); return; }
  if(!tmShown()) tmEnter();
}
(function(){
  const at = id => document.getElementById(id), wc = at('wcOverlay');
  if(CITY_ID !== 'istanbul'){ at('tourBtn').remove(); at('tourRow').remove(); if(modeAsked === 'tourist') switchCity('istanbul', { mode: modeAsked }); return; }
  ['tourBtn', 'swTourist'].forEach(id => at(id).addEventListener('click', () => touristMode(!tmShown())));
  /* asked once, in the first welcome: "Visiting İstanbul?" */
  let first = false; try{ first = !localStorage.getItem('irn_welcomed'); }catch(e){}
  const go = at('wcGo'), ask = show => { at('wcAsk').hidden = !show; const k = show ? 'tmNo' : 'wcGo'; go.setAttribute('data-i18n', k); go.textContent = t(k); };
  if(first){ ask(true); go.addEventListener('click', () => ask(false)); at('wcTour').addEventListener('click', () => { go.click(); touristMode(true); }); }
  if(modeAsked === 'tourist') wc.classList.remove('show');
  if(modeAsked === 'tourist' || lsStr('irn_tourist') === '1') touristMode(true);
})();
/* ==TOUR-END== */
