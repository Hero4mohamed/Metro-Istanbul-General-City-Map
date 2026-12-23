/* Data and translation invariants.
 *
 * These are the defects that reach users as WRONG CONTENT rather than as a crash: a raw i18n
 * key printed in the UI, another province's buses in a city's directory, a disruption that
 * cannot be drawn. Every check below corresponds to something that actually shipped.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const H = require('../testkit/helpers.cjs');

/* --- i18n -------------------------------------------------------------------------
   t() falls back to English and, failing that, returns the KEY ITSELF. A key that exists
   in no dictionary is therefore printed to the user verbatim — the empty search panel once
   read "omniHint" in production for exactly this reason. English is the fallback of record,
   so every key the code or markup asks for must exist there. */
test('every translation key the app asks for exists in English', () => {
  const dicts = H.i18n();
  assert.ok(dicts.en && dicts.en.size > 50, 'English dictionary not found or implausibly small');

  const script = H.codeOnly(H.appScript());
  const html = H.html();

  const asked = new Set();
  for (const m of H.appScript().matchAll(/\bt\(\s*['"]([A-Za-z_][\w]*)['"]\s*\)/g)) asked.add(m[1]);
  for (const m of html.matchAll(/data-i18n(?:-html|-ph|-title)?="([A-Za-z_][\w]*)"/g)) asked.add(m[1]);

  const missing = [...asked].filter(k => !dicts.en.has(k)).sort();
  assert.deepStrictEqual(missing, [], 'asked for but absent from English: ' + missing.join(', '));
});

/* Every language, not just the two the tests used to watch.
   ar and fr were treated as optional here — "they legitimately fall back to English" — and
   under that exemption they drifted 101 keys behind, so about a fifth of the interface came
   out in English for a reader who had chosen Arabic or French: the whole trip-planner
   interchange vocabulary, the whole assistant, provenance and diagnostics. A fallback is a
   safety net for the moment between adding a key and translating it, not a resting state. */
test('every language covers the keys English defines', () => {
  const d = H.i18n();
  const gaps = [];
  for (const lang of ['tr', 'ar', 'fr']) {
    assert.ok(d[lang] && d[lang].size > 50, lang + ' dictionary not found or implausibly small');
    const missing = [...d.en].filter(k => !d[lang].has(k)).sort();
    if (missing.length)
      gaps.push(lang + ' is missing ' + missing.length + ' key(s): ' + missing.slice(0, 8).join(', '));
  }
  assert.deepStrictEqual(gaps, [], gaps.join(' | '));
});

/* Placeholders are substituted with a plain .replace(), so they are part of the contract of the
   string and not decoration. A translation that drops {n} prints a sentence with the number
   silently missing ("about every  min"); one that renames it prints the braces raw. Neither
   looks like a translation bug from the outside, which is what makes it worth a check. */
test('a translated string keeps every placeholder its English original has', () => {
  const V = H.i18nValues();
  const marksOf = s => (String(s).match(/\{[A-Za-z]+\}/g) || []).sort();
  const marks = s => marksOf(s).join(',');
  /* One exception, and only for {n}, and only in the three plural categories that name a small
     count: a language that inflects for them usually says the number in words rather than
     digits. Arabic's liveBus_one is "مباشر: حافلة واحدة على هذا الخط" — "one bus", not "1 bus";
     printing the digit as well would read as "1 one bus". Every other category still has to
     carry {n}, because 3 and 47 are never spelled out, and every other placeholder still has to
     match everywhere: a missing {time} is a sentence with a hole in it whatever the language. */
  const SMALL_COUNT = /_(zero|one|two)$/;
  const bad = [];
  for (const lang of ['tr', 'ar', 'fr']) {
    for (const k of Object.keys(V.en)) {
      if (V[lang][k] === undefined) continue;         // absence is the previous test's business
      if (marks(V[lang][k]) === marks(V.en[k])) continue;
      if (SMALL_COUNT.test(k)) {
        const drop = s => marksOf(s).filter(p => p !== '{n}').join(',');
        if (drop(V[lang][k]) === drop(V.en[k]) && !marksOf(V[lang][k]).includes('{n}')) continue;
      }
      bad.push(lang + '.' + k + ': en has [' + marks(V.en[k]) + '], ' +
               lang + ' has [' + marks(V[lang][k]) + ']');
    }
  }
  assert.deepStrictEqual(bad, [], bad.join(' | '));
});

/* A dictionary entry that is still the English string is a translation nobody did. Latin script
   in the Arabic dictionary is normal — brand names, line codes, "OpenStreetMap" — so the test
   is not "contains Latin" but "contains no Arabic at all while the English says something a
   language would translate". Short entries are exempt: "M2", "km", "±" are the same everywhere. */
test('the Arabic dictionary is in Arabic', () => {
  const V = H.i18nValues();
  const ARABIC = /[؀-ۿ]/;
  const untranslated = Object.keys(V.en).filter(k => {
    const ar = V.ar[k], en = V.en[k];
    if (typeof ar !== 'string' || typeof en !== 'string') return false;
    if (!/[A-Za-z]{4}/.test(en)) return false;        // not a word anyone would translate
    return !ARABIC.test(ar);
  });
  assert.deepStrictEqual(untranslated, [],
    untranslated.length + ' Arabic entries carry no Arabic: ' + untranslated.slice(0, 10).join(', '));
});

/* Arabic reads right to left. applyI18n set documentElement.lang and nothing else, so an Arabic
   reader got Arabic sentences in an English layout — and, worse, the bidi algorithm takes its
   base direction from exactly this attribute, so mixed runs like "M2 إلى Kadıköy" came out with
   their parts in the wrong order. The behaviour is checked in the browser suite, where there is
   a document to set it on; this only catches the line being deleted. */
/* --- a language change has to reach every panel -------------------------------------------
 * relocalise repaints the panels that render functions wrote, because applyI18n only reaches
 * the fixed text in the markup. It used to name those functions in a hand-written list, and the
 * list fell behind: 35 zero-argument render functions existed and 17 were named, so switching to
 * Arabic left 68 pieces of English on screen — the sign-in form, the reminders list, the travel
 * passport, the friends card, every ferry route's "2 piers". Reloading in Arabic showed all of
 * it correctly, which is what makes the gap so quiet: the strings were translated and only the
 * repaint was missing.
 *
 * The list is now a sweep, so a new panel is reached without anyone remembering it. The two ways
 * that can still break are a function dropping out of the sweep, and the opt-out list rotting,
 * and this holds both. */
test('every panel that paints translated text is reached when the language changes', () => {
  const app = H.appScript();
  const reloc = /function relocalise\(\)\{[\s\S]*?\n\}/.exec(app);
  assert.ok(reloc, 'relocalise is not in the shipped page');
  assert.ok(/languageRenderers\(\)/.test(reloc[0]),
    'relocalise no longer sweeps the render functions — every panel added from now on will keep the old language');

  const zeroArg = [...app.matchAll(/\bfunction (render[A-Z]\w*)\(\s*\)/g)].map(m => m[1]);
  assert.ok(zeroArg.length > 20, 'found only ' + zeroArg.length + ' zero-argument render functions; the scan is wrong');

  const skipBlock = /const RELOCALISE_SKIP = new Set\(\[([\s\S]*?)\]\);/.exec(app);
  assert.ok(skipBlock, 'the sweep has no opt-out list');
  // comments first: the reasons in that list are prose, and prose has apostrophes in it
  const skipped = [...skipBlock[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
                     .matchAll(/'([^']+)'/g)].map(m => m[1]);

  /* Every opt-out has to be a real zero-argument render function — otherwise the list is naming
     something that no longer exists and is quietly protecting nothing — and it has to be called
     somewhere in relocalise under whatever condition made it an exception, or the panel it draws
     simply never follows the language. */
  for (const name of skipped) {
    assert.ok(zeroArg.includes(name),
      'RELOCALISE_SKIP names ' + name + ', which is not a zero-argument render function any more');
    assert.ok(reloc[0].includes(name + '('),
      'RELOCALISE_SKIP skips ' + name + ' but relocalise never calls it under a condition either, so its panel keeps the old language');
  }
});

/* --- counted things ------------------------------------------------------------------------
 * "{n} lines" is one string per plural category, and which categories a language has is a fact
 * about the language. The dictionary used to carry one form per key, so each was right for one
 * count and wrong for the rest — and the keys disagreed with each other about which count that
 * was: boatCount said "{n} خطًّا" (the 11-and-up form) while provOsmBusN said "{n} خطوط حافلات"
 * (the 3-to-10 form) for the same noun. French shipped "1 embarcadères".
 *
 * tn() asks Intl.PluralRules which category a number falls into and looks up key_<category>,
 * falling back to key_other. The fallback is what makes a missing form invisible: Arabic would
 * quietly print the wrong grammar rather than fail. So the forms are checked here instead. */
const LOCALES = { en: 'en-GB', tr: 'tr-TR', ar: 'ar-u-nu-latn', fr: 'fr-FR' };
/* The categories a language really uses for the counts this app can show. Bounded deliberately:
   French has a `many` category, but it needs numbers in the millions, and no panel here counts
   piers in millions. Arabic's six all fire inside this range — 0, 1, 2, 3, 11, 100 — which is
   exactly why Arabic is the language a single form fails hardest. */
const catsUpTo200 = loc => {
  const pr = new Intl.PluralRules(loc), s = new Set();
  for (let n = 0; n <= 200; n++) s.add(pr.select(n));
  return [...s];
};
test('every plural family covers the categories its language really uses', () => {
  const V = H.i18nValues();
  const seen = new Map();
  for (const k of Object.keys(V.en)) {
    const m = /^(.+)_(zero|one|two|few|many|other)$/.exec(k);
    if (m) seen.set(m[1], (seen.get(m[1]) || 0) + 1);
  }
  /* One form is not a family: gt_other is the gazetteer's word for a place, not the `other`
     form of anything. A family is a key that carries at least two categories. */
  const families = new Set([...seen].filter(([, n]) => n > 1).map(([f]) => f));
  assert.ok(families.size >= 5, 'found only ' + families.size + ' plural families; the scan is wrong');

  const gaps = [];
  for (const lang of Object.keys(LOCALES)) {
    const need = catsUpTo200(LOCALES[lang]);
    for (const fam of families) {
      for (const cat of need) {
        if (V[lang][fam + '_' + cat] === undefined) gaps.push(lang + ': ' + fam + '_' + cat);
      }
    }
  }
  assert.deepStrictEqual(gaps, [], gaps.length + ' plural form(s) missing, so those counts fall back to the wrong grammar: ' + gaps.slice(0, 8).join(', '));
});

test('the counted strings are picked by CLDR, not by a hand-written one-or-many test', () => {
  const app = H.appScript();
  assert.ok(/new Intl\.PluralRules\(/.test(app), 'nothing asks Intl.PluralRules which plural form to use');
  assert.ok(/function tn\(/.test(app), 'there is no tn() to look up a counted string');
  /* The shape that was wrong everywhere: a ternary on the count choosing between two keys. It
     cannot be right in Arabic, which needs six forms, and it is wrong in French at zero. */
  /* Two counted strings have not been converted yet. They are listed, not excluded by a
     pattern, so this reads as the work that is left: both are wrong in Arabic for 3-10 and for
     11 and up, in the same way every other one was before tn(). geoDenied/geoUnavailable is not
     a count at all — it branches on a geolocation error code that happens to be 1. */
  const NOT_YET = ['lineNotice1/lineNoticeN', 'direction1/directionN', 'geoDenied/geoUnavailable'];
  const handRolled = [...app.matchAll(/===\s*1\s*\?\s*t\('(\w+)'\)\s*:\s*t\('(\w+)'\)/g)]
    .map(m => m[1] + '/' + m[2]).filter(p => !NOT_YET.includes(p));
  assert.deepStrictEqual(handRolled, [],
    'a counted string picks its form with a one-or-many ternary instead of tn(): ' + handRolled.join(', '));
});

test('the page sets a text direction, not just a language', () => {
  const script = H.codeOnly(H.appScript());
  assert.ok(/documentElement\s*\.\s*dir\s*=/.test(script),
    'nothing in the shipped page ever sets document direction — Arabic will render left-to-right');
});
/* --- network geometry --------------------------------------------------------------
   A bounding box does not respect a city boundary. İzmir's box covers Manisa, and an OSM
   pull once put 22 Manisa co-operative routes into İzmir's bus directory. Coordinates that
   fall outside the city's own box are the cheapest possible detector for that whole class. */
test('every station sits inside its city bounding box', () => {
  const cities = H.cities();
  const strays = [];
  for (const [name, city] of Object.entries(cities)) {
    const b = city.box;
    if (!b) continue;
    for (const line of city.lines || []) {
      for (const st of line.stations || []) {
        if (!Number.isFinite(st.lat) || !Number.isFinite(st.lng)) {
          strays.push(name + '/' + line.ref + '/' + st.name + ' (non-finite)');
          continue;
        }
        // a small margin: a terminus can legitimately sit just past a rounded box edge
        const m = 0.05;
        if (st.lat < b.s - m || st.lat > b.n + m || st.lng < b.w - m || st.lng > b.e + m) {
          strays.push(name + '/' + line.ref + '/' + st.name);
        }
      }
    }
  }
  assert.deepStrictEqual(strays.slice(0, 15), [], strays.length + ' station(s) outside their city box');
});

test('line refs are unique within each city', () => {
  const dupes = [];
  for (const [name, city] of Object.entries(H.cities())) {
    const seen = new Set();
    for (const line of city.lines || []) {
      if (seen.has(line.ref)) dupes.push(name + '/' + line.ref);
      seen.add(line.ref);
    }
  }
  assert.deepStrictEqual(dupes, [], 'duplicate line refs: ' + dupes.join(', '));
});

test('every city can price a journey', () => {
  const broken = [];
  for (const [name, city] of Object.entries(H.cities())) {
    /* V6.0 Wave 1b: a city whose operator publishes no fare says so (noFare: who, where, when) instead of a made-up one */
    if (typeof city.noFare === 'string' && city.noFare.length > 20 && !city.fare) continue;
    if (city.osm && city.noFare === 'unchecked' && !city.fare) continue;   // V6.0 Wave 2: "Fares for … aren't in TurkMaps yet"
    if (!city.card) broken.push(name + ' (no fare card)');
    if (!city.fare || typeof city.fare.base !== 'number') broken.push(name + ' (no base fare)');
  }
  assert.deepStrictEqual(broken, [], 'fare data missing: ' + broken.join(', '));
});

/* --- disruptions -------------------------------------------------------------------
   A "segment" whose two ends are the SAME station is zero-length: it draws no caution band,
   and the warning marker falls through to the line's midpoint, pointing at track that is not
   affected. M7 shipped in exactly that state. */
test('no disruption describes a zero-length segment', () => {
  const bad = H.json('disruptions.json')
    .filter(d => d.scope === 'segment' && d.from && d.to && d.from.trim() === d.to.trim())
    .map(d => d.ref);
  assert.deepStrictEqual(bad, [],
    'segment disruptions with identical endpoints (use scope "stations"): ' + bad.join(', '));
});

test('disruption scope and severity are values the renderer understands', () => {
  // 'note' is a notice that is not about a stretch of one rail line: a ferry operator's timetable announcement
  const SCOPES = new Set(['line', 'segment', 'stations', 'note']);
  const SEVS = new Set(['major', 'partial', 'minor']);
  const bad = [];
  for (const d of H.json('disruptions.json')) {
    if (!SCOPES.has(d.scope)) bad.push(d.ref + ': scope "' + d.scope + '"');
    if (!SEVS.has(d.severity)) bad.push(d.ref + ': severity "' + d.severity + '"');
    if (d.scope === 'stations' && !(Array.isArray(d.stations) && d.stations.length))
      bad.push(d.ref + ': scope "stations" with no stations listed');
  }
  assert.deepStrictEqual(bad, [], bad.join('; '));
});

/* --- translated operator text -------------------------------------------------------
   The phrase translator once produced "Hava muhalefeti due to services cannot operate." —
   half Turkish, half English. One coherent language beats half of each. */
test('no disruption message is a Turkish-English hybrid', () => {
  const TURKISH = /\b(nedeniyle|sebebiyle|muhalefeti|seferler|yapılamamaktadır|istasyonları|çalışması|arızası)\b/i;
  const ENGLISH = /\b(due to|services|cannot|operate|between|maintenance|station|works)\b/i;
  const hybrids = H.json('disruptions.json')
    .filter(d => d.message && TURKISH.test(d.message) && ENGLISH.test(d.message))
    .map(d => d.ref + ': ' + d.message.slice(0, 60));
  assert.deepStrictEqual(hybrids, [], 'half-translated message(s):\n  ' + hybrids.join('\n  '));
});

/* --- bus datasets ------------------------------------------------------------------- */
/* Was a ratchet at 65; now a clean assertion, because the gap is closed.
 *
 * The directory and the graph come from different sources — İETT's published line list and the
 * GTFS feed — and disagreed by 40 refs (14E, 19FB, 29Ş, 34A …) that had full stops and
 * timetables but no directory row. The planner would route you onto a bus the Buses list could
 * neither show nor search. build.cjs now reconstructs those rows from the graph.
 *
 * This checks the DIRECTORY THE APP RECEIVES, not the raw file: the merge happens at build
 * time, so testing the source files would report a gap that no user experiences, and testing
 * the built page is what the question was actually about.
 */
test('every bus route the planner can use is in the directory the app ships', () => {
  // V6.0: each city's bus directory ships in its data file (transit_data/city-<id>.json), which the loader hands the app as BUS_ALL
  const shipped = Object.fromEntries(Object.keys(H.cities()).map(id => [id, H.bootData(id).bus]));

  const GRAPHS = {
    istanbul: 'bus-graph.json',
    kocaeli: 'kocaeli-bus-graph.json',
    ankara: 'ankara-bus-graph.json',
  };
  const orphans = [];
  for (const [city, graphFile] of Object.entries(GRAPHS)) {
    if (!H.exists('transit_data/' + graphFile) || !shipped[city]) continue;
    const refs = new Set(shipped[city].map(d => String(d.ref)));
    for (const g of H.json(graphFile)) {
      // the raw İstanbul file writes ten codes as "Ş" + an invisible U+009E; the build removes it everywhere (V4.5.1), so the
      // code the app holds is the clean one
      const ref = String(g.ref).replace(/[\u0080-\u009f]/g, '');
      if (!refs.has(ref)) orphans.push(city + '/' + ref);
    }
  }
  assert.deepStrictEqual([...new Set(orphans)].slice(0, 10), [],
    orphans.length + ' route(s) routable but absent from the directory');
});

test('bus stops carry usable coordinates', () => {
  const bad = [];
  for (const f of ['bus-graph.json', 'kocaeli-bus-graph.json', 'ankara-bus-graph.json']) {
    if (!H.exists('transit_data/' + f)) continue;
    for (const g of H.json(f)) {
      for (const s of g.stops || []) {
        if (!Number.isFinite(s[0]) || !Number.isFinite(s[1])) { bad.push(f + '/' + g.ref); break; }
        // Turkey, generously bounded — catches a swapped lat/lng pair immediately
        if (s[0] < 35 || s[0] > 43 || s[1] < 25 || s[1] > 45) { bad.push(f + '/' + g.ref + ' @' + s[0] + ',' + s[1]); break; }
      }
    }
  }
  assert.deepStrictEqual(bad.slice(0, 10), [], bad.length + ' bus route(s) with bad coordinates');
});

/* --- provenance ---------------------------------------------------------------------
   The app refuses to invent data; this makes the same honesty enforceable. Every dataset the
   build reads must declare where it came from and how far it can be trusted, or a new source
   can slip in unlabelled and be presented with the same confidence as an operator timetable. */
test('every dataset the build consumes declares its provenance', () => {
  const prov = H.json('provenance.json');
  assert.ok(prov.datasets && prov.kinds, 'provenance.json is malformed');

  const build = H.readData('build.cjs');
  // every .json the build reads by name, minus provenance.json itself
  const consumed = new Set(
    [...build.matchAll(/['"]([a-z0-9-]+\.json)['"]/g)].map(m => m[1])
      .filter(f => f !== 'provenance.json' && f !== 'roadmap.json' && f !== 'legal-config.json' && f !== 'firebase-config.json' && f !== 'updates.json')   // updates.json is the app's own update notes; legal-config.json is who runs the app (V4.3), firebase-config.json the public Firebase project name (V4.6.3): settings, not data
  );
  const undeclared = [...consumed].filter(f => !prov.datasets[f]).sort();
  assert.deepStrictEqual(undeclared, [],
    'read by build.cjs but absent from provenance.json: ' + undeclared.join(', '));
});

test('every provenance entry uses a defined confidence kind', () => {
  const prov = H.json('provenance.json');
  const kinds = new Set(Object.keys(prov.kinds));
  const bad = Object.entries(prov.datasets)
    .filter(([, m]) => !kinds.has(m.kind))
    .map(([f, m]) => f + ': "' + m.kind + '"');
  assert.deepStrictEqual(bad, [], 'unknown kind(s): ' + bad.join(', '));
});

test('provenance reaches the shipped page with measured timestamps', () => {
  const html = H.html();
  // CRLF: match the terminator with a regex rather than assuming a bare newline
  const m = /const PROVENANCE = (\{[\s\S]*?\});\r?\n/.exec(html);
  assert.ok(m, 'PROVENANCE is not in the built page');
  const shipped = JSON.parse(m[1]);
  const present = Object.entries(shipped.datasets).filter(([, m]) => m.present);
  assert.ok(present.length >= 20, 'only ' + present.length + ' datasets marked present');
  const undated = present.filter(([, m]) => !m.updated).map(([f]) => f);
  assert.deepStrictEqual(undated, [],
    'present but with no measured timestamp: ' + undated.join(', '));
});

/* --- search aliases ---------------------------------------------------------------
   The curated landmarks are stored under their English names, so PLACE_ALIASES is the only
   way a Turkish speaker reaches them — typing "Ayasofya" found bus stops and not Hagia Sophia
   until that table existed. The table is keyed by the landmark's exact English name, which
   makes it silently rot: rename an attraction in attractions.json and its Turkish names stop
   resolving, with nothing failing and no error anywhere. */
test('every search alias points at a landmark that still exists', () => {
  const src = H.appScript();
  const block = /const PLACE_ALIASES\s*=\s*\{([\s\S]*?)\n\};/.exec(src);
  assert.ok(block, 'PLACE_ALIASES table not found in the shipped script');

  const keys = [...block[1].matchAll(/^\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*:/gm)]
    .map(m => (m[1] !== undefined ? m[1] : m[2]).replace(/\\(['"])/g, '$1'));
  assert.ok(keys.length >= 20, 'implausibly few aliases parsed: ' + keys.length);

  const names = new Set(H.json('attractions.json').map(a => a.name));
  const orphans = keys.filter(k => !names.has(k)).sort();
  assert.deepStrictEqual(orphans, [],
    'alias keys naming no attraction (renamed or removed): ' + orphans.join(' | '));
});

/* Aliases exist to be typed. One that duplicates the English name it points at adds a row that
   can never change an outcome, and usually means a Turkish name was meant and forgotten. */
test('no search alias merely repeats the name it points at', () => {
  const src = H.appScript();
  const block = /const PLACE_ALIASES\s*=\s*\{([\s\S]*?)\n\};/.exec(src);
  assert.ok(block, 'PLACE_ALIASES table not found');
  const dupes = [];
  for (const m of block[1].matchAll(/^\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*:\s*\[([^\]]*)\]/gm)) {
    const key = (m[1] !== undefined ? m[1] : m[2]).replace(/\\(['"])/g, '$1');
    const vals = [...m[3].matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)]
      .map(v => (v[1] !== undefined ? v[1] : v[2]).replace(/\\(['"])/g, '$1'));
    for (const v of vals) if (v.toLocaleLowerCase('tr') === key.toLocaleLowerCase('tr')) dupes.push(key);
  }
  assert.deepStrictEqual(dupes, [], 'alias repeats its own key: ' + dupes.join(' | '));
});
