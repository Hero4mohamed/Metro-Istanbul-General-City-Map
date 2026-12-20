/* V6.1.1 TurkMaps AI facts: what the operators and the ministry themselves publish about each line, for the AI's
 * transit_facts tool ("how long is the M2", "when did Marmaray open", "how many km of rail does İstanbul have").
 *
 *   node transit_data/fetch-transit-facts.cjs
 *
 * Writes transit_data/transit-facts.json (committed: small, and its diffs are the changelog of what the sources say).
 *
 * OFFICIAL SOURCES ONLY (the owner's ruling, 21 Dec 2026): Metro İstanbul's own line pages (HatDetay) and its "about"
 * page, the Ministry of Transport's AYGM project pages, and Metro İstanbul's project pages (planned-facts-mi.json, which
 * fetch-planned-facts.cjs already keeps). Nothing from the news or Wikipedia, even where they are probably right: a
 * question with no official answer gets "no official figure is published", never a guess. Every fact keeps the page it
 * came from and the day it was read.
 *
 * Polite client: about 22 small pages, a plain User-Agent, a pause between requests.
 */
const https = require('https');
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const OUT = path.join(DIR, 'transit-facts.json');
const UA = 'TurkMaps-data-check/1.0';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function get(url, hops = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': UA, Accept: 'text/html' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 3) {
        res.resume(); return resolve(get(new URL(res.headers.location, url).href, hops + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode + ' for ' + url)); }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', reject);
    req.setTimeout(45000, () => { req.destroy(); reject(new Error('timeout for ' + url)); });
  });
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ccedil: 'ç', Ccedil: 'Ç', ouml: 'ö', Ouml: 'Ö',
  uuml: 'ü', Uuml: 'Ü', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: '–', mdash: '—', bull: '•' };
function decode(s) {
  return s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENT[n] !== undefined ? ENT[n] : m));
}
function textLines(html) {
  const t = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr|\/td|\/span)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ');
  return decode(decode(t)).split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/* Turkish number text -> a plain number: "23,49" -> 23.49, "500.000" -> 500000, "1.700.000" -> 1700000 */
function trNumber(s) {
  const m = String(s || '').match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/);
  if (!m) return null;
  const n = Number(m[0].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
/* "16.09.2000" or "15 Aralık 2017" -> ISO date */
const TR_MONTHS = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
const DATE_RE = /(\d{1,2})\.(\d{1,2})\.(\d{4})|(\d{1,2}) (Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık) (\d{4})/i;
function trDate(s) {
  const m = String(s || '').match(DATE_RE);
  if (!m) return null;
  if (m[1]) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  const mo = TR_MONTHS.indexOf(m[5].toLocaleLowerCase('tr')) + 1;
  return m[6] + '-' + String(mo).padStart(2, '0') + '-' + m[4].padStart(2, '0');
}

/* One Metro İstanbul line page: the "İşletme Bilgileri" block (length, stations, vehicles, trip time, hours, riders,
   trips, frequency), the dated milestones under "Hizmete Açılış Tarihleri", the opening paragraph, and the
   interchanges under "Entegrasyon". The page has no structure to select on, so it is read by its labels. */
function parseMiLine(code, html, titles) {
  const L = textLines(html);
  const out = { ref: code, title: titles[code] || null, operator: 'Metro İstanbul',
    source: 'https://www.metro.istanbul/Hatlarimiz/HatDetay?hat=' + code };
  const iOps = L.findIndex(l => /^İşletme Bilgileri$/i.test(l));
  const iOpen = L.findIndex(l => /^Hizmete Açılış Tarihi?(leri)?$/i.test(l));
  const iInt = L.findIndex(l => /^Entegrasyon$/i.test(l));
  /* the description: the long paragraphs just before the dates (after the station facility list, which ends in "(0)" counts) */
  if (iOpen > 0) {
    const about = [];
    for (let i = iOpen - 1; i > 0 && i > iOpen - 6; i--) { if (L[i].length < 60 || /\(\d+\)$/.test(L[i])) break; about.unshift(L[i]); }
    if (about.length) out.about = about.join(' ');
  }
  if (iOpen >= 0) {
    out.milestones = [];
    for (let i = iOpen + 1; i < L.length && i < iOpen + 40; i++) {
      if (/^İşletme Bilgileri$/i.test(L[i])) break;
      const d = trDate(L[i]);
      if (d) out.milestones.push({ date: d, what: L[i].replace(DATE_RE, '').replace(/^[•\s]+|[:\s]+$/g, '').trim() || 'opened' });
    }
  }
  if (iOps >= 0) {
    out.operating = [];
    for (let i = iOps + 1; i < L.length && i < iOps + 25; i++) {
      const l = L[i];
      if (!/:/.test(l) || l.length > 160) break;
      out.operating.push(l);
      const [k, ...rest] = l.split(':'); const v = rest.join(':').trim();
      if (/Hat Uzunlu/i.test(k)) out.length_km = trNumber(v);
      else if (/İstasyon Sayısı/i.test(k)) out.stations = trNumber(v);
      else if (/Araç Sayısı/i.test(k)) out.vehicles = trNumber(v);
      else if (/Sefer Süresi/i.test(k)) out.end_to_end_minutes = trNumber(v);
      else if (/İşletme Saatleri/i.test(k)) out.operating_hours = v;
      else if (/Günlük Yolcu/i.test(k)) out.daily_passengers = trNumber(v);
      else if (/Günlük Sefer/i.test(k)) out.daily_trips = v;   // kept as written: some pages count one direction, some both
      else if (/Sefer Sıklığı/i.test(k)) (out.frequency = out.frequency || []).push(v);
    }
  }
  if (iInt >= 0) {
    out.interchanges = [];
    for (let i = iInt + 1; i < L.length && i < iInt + 20; i++) {
      if (/^(M\d+[AB]?|T\d|F\d|TF\d)$/.test(L[i])) break;
      out.interchanges.push(L[i]);
    }
  }
  const first = (out.milestones || []).find(m => /hizmete|açıl|etap|opened/i.test(m.what));
  if (first) out.first_section_opened = first.date;   // the line's own first stage as the page lists it (M1A/M1B share the 1989 light-metro history)
  return out;
}

async function main() {
  const fetched = new Date().toISOString();
  const home = await get('https://www.metro.istanbul/');
  const codes = [...new Set([...home.matchAll(/HatDetay\?hat=([A-Z0-9]+)/g)].map(m => m[1]))].sort();
  /* the line names as the site lists them: "M2" followed by "Yenikapı-Seyrantepe-Hacıosman Metro Hattı" */
  const titles = {};
  const HL = textLines(home);
  HL.forEach((l, i) => { if (codes.includes(l) && HL[i + 1] && /Hatt?ı|Füniküler|Teleferik|Tramvay/i.test(HL[i + 1])) titles[l] = HL[i + 1]; });

  const lines = [];
  for (const c of codes) {
    await sleep(1500);
    try { lines.push(parseMiLine(c, await get('https://www.metro.istanbul/Hatlarimiz/HatDetay?hat=' + c), titles)); console.log('ok', c); }
    catch (e) { console.warn('skip', c, e.message); }
  }

  await sleep(1500);
  const network = {};
  try {
    const about = textLines(await get('https://www.metro.istanbul/icerik/hakkimizda')).find(l => /km\. uzunluğunda kent içi raylı sistem/i.test(l));
    if (about) {
      const kms = about.match(/\d+(?:,\d+)? km/g) || [];
      const nLines = about.match(/(\d+) hat ile/);
      network.istanbul_urban_rail_km = trNumber(kms[0]);
      network.metro_istanbul_km = trNumber(kms[1]);
      network.metro_istanbul_lines = nLines ? Number(nLines[1]) : null;
      network.text = about;
      network.source = 'https://www.metro.istanbul/icerik/hakkimizda';
      network.note = 'as stated on the page when read; the page carries no date of its own';
    }
  } catch (e) { console.warn('skip about page', e.message); }

  /* Marmaray: the ministry's own project pages (AYGM). They give the tube section, the dates, the end-to-end time and the
     design capacity; they do not give the whole line's length or station count, so the app's map supplies those, labelled. */
  const ministry = [];
  for (const [ref, slug] of [['Marmaray', 'marmaray'], ['Marmaray', 'gebze-halkali-banliyo-hatlarinin-iyilestirilmesi']]) {
    await sleep(1500);
    const url = 'https://aygm.uab.gov.tr/projeler/' + slug + '/';
    try {
      const L = textLines(await get(url));
      const at = label => { const i = L.findIndex(l => l.replace(/:$/, '').toLocaleLowerCase('tr') === label.toLocaleLowerCase('tr')); return i >= 0 ? L[i + 1] : null; };
      const iKon = L.findIndex(l => /^Konum$/i.test(l));
      let iStart = L.findIndex(l => /^Projenin Kazandırdıkları$/i.test(l));
      const title = iStart > 0 ? L[iStart - 1] : L[iKon - 1];
      if (iStart < 0) iStart = iKon - 1;
      const text = L.slice(iStart + 1, iKon).filter(l => l.length > 60).join(' ') || null;
      ministry.push({ ref, project: title, owner: 'T.C. Ulaştırma ve Altyapı Bakanlığı (AYGM)', location: at('Konum'), status: at('Güncel Durum'),
        completed: trDate(at('Tamamlanma Tarihi')) || at('Tamamlanma Tarihi'), text, source: url });
      console.log('ok ministry', slug);
    } catch (e) { console.warn('skip', slug, e.message); }
  }

  /* projects under construction: Metro İstanbul's contract values and lengths, already kept by fetch-planned-facts.cjs */
  let projects = [];
  try {
    const p = JSON.parse(fs.readFileSync(path.join(DIR, 'planned-facts-mi.json'), 'utf8'));
    projects = (p.projects || []).map(x => ({ title: x.title, phase: x.phase, contractor: x.contractor || null, works_started: x.startDate || null,
      contract_value_try: x.contractValue ? trNumber(x.contractValue) : null, contract_value_text: x.contractValue ? x.contractValue + ' TL' : null, length_km: x.lengthKm != null ? x.lengthKm : null,
      stations: Array.isArray(x.stations) ? x.stations.length : null, source: x.url, read: p.fetched }));
  } catch (e) { console.warn('no planned-facts-mi.json', e.message); }

  const doc = {
    fetched,
    rule: 'Official sources only (operators, the Ministry of Transport, municipalities). No news or Wikipedia figures. A fact not here is not published officially as far as TurkMaps knows.',
    cities: { istanbul: { network, lines, ministry, projects } },
  };
  fs.writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n');
  console.log('wrote', OUT, lines.length, 'lines,', ministry.length, 'ministry pages,', projects.length, 'projects');
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { parseMiLine, trNumber, trDate, textLines };
