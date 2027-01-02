/* ===========================================================================
   6b. LINE INFRASTRUCTURE PANEL  (İBB / Metro İstanbul aligned metadata)
   =========================================================================== */
/* Names and first years only. What a line is being extended to comes from the sourced planned lines
   (lineExtensionsHTML, 11a-planned-panel.js): notes typed here went out of date and contradicted them. */
const LINE_META = {
  'M1A':{official:'Yenikapı – Atatürk Havalimanı', opened:'1989'},
  'M1B':{official:'Yenikapı – Kirazlı', opened:'2013'},
  'M2':{official:'Yenikapı – Hacıosman', opened:'2000'},
  'M2S':{official:'Sanayi Mahallesi – Seyrantepe Shuttle Spur', opened:'2010'},
  'M3':{official:'Bakırköy Sahil – Kirazlı – Kayaşehir Merkez', opened:'2013'},
  'M4':{official:'Kadıköy – Sabiha Gökçen Havalimanı', opened:'2012'},
  'M5':{official:'Üsküdar – Sultanbeyli', opened:'2017'},
  'M6':{official:'Levent – Boğaziçi Ü. / Hisarüstü', opened:'2015'},
  'M7':{official:'Mahmutbey – Yıldız', opened:'2020'},
  'M8':{official:'Bostancı – Parseller', opened:'2023'},
  'M9':{official:'Ataköy – İkitelli (Olimpiyat)', opened:'2021'},
  'M11':{official:'Gayrettepe – İstanbul Havalimanı – Halkalı', opened:'2023'},
  'Marmaray':{official:'Halkalı – Gebze (intercontinental)', opened:'2013 tube · 2019 full'},
  'T1':{official:'Bağcılar – Kabataş', opened:'1992'},
  'T3':{official:'Kadıköy – Moda (heritage loop)', opened:'2003'},
  'T4':{official:'Topkapı – Mescid-i Selam', opened:'2007'},
  'T5':{official:'Eminönü – Alibeyköy Cep Otogarı', opened:'2021'},
  'F1':{official:'Taksim – Kabataş Funicular (TF1)', opened:'2006'},
  'F2':{official:'Karaköy – Beyoğlu (Tünel, since 1875)', opened:'1875'},
  'F3':{official:'Seyrantepe – Vadistanbul Funicular', opened:'2022'},
  'F4':{official:'Hisarüstü – Aşiyan Funicular', opened:'2022'},
  'Metrobüs':{official:'Beylikdüzü Sondurak – Söğütlüçeşme (BRT)', opened:'2007'}
};
function clusterFor(ref, idx){ return stationList.find(c => c.nodes.some(n=>n.ref===ref && n.idx===idx)); }
function fmtLaunch(d){
  if(!d) return '';
  const M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const p=d.split('-'); return `${+p[2]} ${M[+p[1]-1]} ${p[0]}`;
}
function lineTooltip(line){
  if(!isLive(line) && line.scope!=='intercity' && typeof phaseLabel==='function'){
    const km = distStr(((line.km || (line._lenAll||line._len)/1000)));
    const tg = planTargetText(line.target);
    return `<b>${svgEsc(line.ref)}</b> · ${svgEsc(phaseLabel(phaseOf(line)))} · ${km}${tg ? ' · '+svgEsc(t('vTarget'))+' '+svgEsc(tg) : ''}`;
  }
  const km=distStr(line._len/1000);
  const dref = line.partOf || line.ref;
  if(isLive(line)) return `<b>${dref}</b> · ${km} · ${line.stations.length||'–'} stops`;
  const when = line.launch ? ('opens '+fmtLaunch(line.launch)) : (line.status||'planned');
  return `<b>${dref}</b> ◇ ${when} · ${km} km`;
}
