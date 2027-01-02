/* Mutation check: does the suite actually catch the defects it claims to?
 *
 * Each mutation reintroduces a bug that really shipped. We break a COPY of index.html, run the
 * suite against it, and require the named test to fail. A suite that stays green no matter what
 * you do to the build is worse than no suite, because it buys false confidence.
 *
 * Two of these mutations were themselves wrong on the first attempt, and the check caught that
 * too: one anchored on a function form that does not exist, and one stripped SRI from the CSS
 * link rather than the script. That is the point — the mutations are tested as much as the tests.
 *
 * Usage: node transit_data/test/verify-suite.cjs
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'index.html');
/* One path per process. A fixed filename here is shared with every other checkout of this repo
   on the machine — and there are worktrees. Two verify-suites running at once each overwrote
   the other's mutant between the write and the spawn, so both reported a random handful of
   real defects as "not caught": the mutation under test had been replaced on disk by the other
   run's. Nothing in the output said so, which is the worst possible failure for an instrument
   whose whole job is to tell you the suite is honest. */
const TMP = path.join(os.tmpdir(), 'raynet-mutant-' + process.pid + '.html');
const TESTS = path.join(ROOT, 'transit_data', 'test');
const SUITES = fs.readdirSync(TESTS).filter(f => f.endsWith('.test.cjs')).map(f => path.join(TESTS, f));

/* V4.3: Leaflet and the typefaces ship with the app, so the third-party-host rows below ADD a host the page must not name,
   instead of stripping an integrity hash from a CDN file the page no longer loads. */

/* Anchor on ONE line. The sources carry mixed line endings, so index.html does too, and a
   two-line anchor joined with \n silently fails to match — the mutation is then reported
   SKIPPED rather than caught, which is how three checks here briefly proved nothing. Chain
   .replace() calls when the edit spans lines. */

/* Task 7c2: İZBAN with its 0.46 km Alsancak loop as paths[0] and its whole Aliağa–Selçuk path second. Returns h unchanged
   (reported as a stale anchor) if İZBAN no longer has exactly that loop as its second path. */
function izbanStubFirst(h) {
  const head = '"ref":"İZBAN","kind":"suburban","color":"#D6001C","paths":[', a = h.indexOf(head);
  if (a < 0) return h;
  const p0 = a + head.length, loop = h.indexOf(',[[38.43885,27.14873]', p0), end = h.indexOf('],"stations"', p0);
  if (loop < 0 || end < 0 || loop > end) return h;
  return h.slice(0, p0) + h.slice(loop + 1, end) + ',' + h.slice(p0, loop) + h.slice(end);
}

const MUTATIONS = [
  {
    name: 'let the stop that is shut be the stop buses leave the route at',
    expect: 'a stop that is SHUT is not the stop buses leave at',
    apply: h => h.replace('const A = ms.filter(function (h) { return h.end <= leave.index && leave.index - h.end <= 30; }).pop();', 'const A = ms[0];'),
  },
  {
    name: 'draw a detour from a stop name that is two different stops',
    expect: 'a leave stop that is two different stops is a guess, so nothing is drawn',
    apply: h => h.replace('if (ia.length !== 1) continue;', 'if (!ia.length) continue;'),
  },
  {
    name: 'let buses rejoin the route BEHIND where they left it',
    expect: 'a detour is read only between two stops that are on the route, in travel order',
    apply: h => h.replace('.filter(function (i) { return i > ia[0]; });', '.filter(function (i) { return i !== ia[0]; });'),
  },
  {
    name: 'announce a departure that has already gone as cancelled',
    expect: 'cancelled departures: one entry per line, in time order, and a departure that has already gone is not listed',
    apply: h => h.replace('if (nowMin != null && at < nowMin - 2) continue;', ''),
  },
  {
    name: 'push an unread bus notice through the Turkish translator',
    expect: 'bus notices join the same active list as rail faults, and raw ones skip the Turkish translator',
    apply: h => h.replace("if(d.mode === 'bus') return { text:d.messageTr || d.message || '', lang:'tr' };", ''),
  },
  {
    name: 'draw a detour nobody checked',
    expect: 'a verified detour is drawn on the route, dashed, only from a stored direction and stop range',
    apply: h => h.replace("d.mode === 'bus' && d.ref === ref && d.detour", "d.mode === 'bus' && d.ref === ref"),
  },
  {
    name: 'leave the live bus notices out of the active list',
    expect: 'bus notices join the same active list as rail faults, and raw ones skip the Turkish translator',
    apply: h => h.replace('.concat(SURFACE_NOTICES).filter(disruptionActive)', '.filter(disruptionActive)'),
  },
  {
    name: 'let a bus notice be painted on a rail line that shares its code',
    expect: 'bus notices join the same active list as rail faults, and raw ones skip the Turkish translator',
    apply: h => h.replace("  if(d.mode === 'bus') return [];                 // a bus notice is drawn on the bus route (16-intercity.js), never on a rail line that shares its code", ''),
  },
  {
    name: 'show every bus group at once on a bad day',
    expect: 'the announcements card groups bus notices, collapses them, and caps what it shows at first',
    apply: h => h.replace('const ANN_BUS_SHOWN = 6;', 'const ANN_BUS_SHOWN = 600;'),
  },
  {
    name: 'forget the Arabic wording for a delay',
    expect: 'every sentence a notice can be made of exists in all four languages, and fills every hole',
    apply: h => h.replace('nDelay:"الرحلات متأخرة {m} دقيقة أو أكثر.", ', ''),
  },
  {
    name: 'stop showing bus and ferry notices on the trip legs they affect',
    expect: 'a trip leg on a line with a notice says so',
    apply: h => h.replace('const ns = noticesForRide(s);', 'const ns = [];'),
  },
  {   /* these two rows shared one object from #12 until 22 Nov 2026, so the one above never ran */
    name: 'announce "ferries may be held back" at a light breeze',
    expect: 'hints fire at their thresholds and not below them',
    apply: h => h.replace("if (mx >= 55) out.push({ k: 'ferry'", "if (mx >= 5) out.push({ k: 'ferry'"),
  },
  {
    name: 'announce rain that is a day away as likely',
    expect: 'hints fire at their thresholds and not below them',
    apply: h => h.replace('const n = Math.min(12, H.precipitation_probability.length);', 'const n = Math.min(24, H.precipitation_probability.length);'),
  },
  {
    name: 'push every air-quality band one step the wrong way',
    expect: 'air quality bands are the European index: 20, 40, 60, 80, 100 and above',
    apply: h => h.replace('if (v <= WX_AQI_BANDS[i][0]) return', 'if (v < WX_AQI_BANDS[i][0]) return'),
  },
  {
    name: 'point the wind arrow where the wind comes from',
    expect: 'wind is read as where it blows FROM, and the arrow points where it goes',
    apply: h => h.replace("transform:rotate(' + ((deg + 180) % 360) + 'deg)", "transform:rotate(' + (deg % 360) + 'deg)"),
  },
  {
    name: 'turn the compass at forty degrees instead of forty-five',
    expect: 'wind is read as where it blows FROM, and the arrow points where it goes',
    apply: h => h.replace('function wxCompass(deg) { return Math.round((((deg % 360) + 360) % 360) / 45) % 8; }', 'function wxCompass(deg) { return Math.round((((deg % 360) + 360) % 360) / 40) % 8; }'),
  },
  {
    name: 'keep the sun in the sky after sunset',
    expect: 'the sun\'s place in the day: nothing before sunrise or after sunset, half way at noon',
    apply: h => h.replace('if (a == null || b == null || b <= a || nowMin < a || nowMin > b) return null;', 'if (a == null || b == null || b <= a || nowMin < a) return null;'),
  },
  {
    name: 'read a place with no temperature as a place',
    expect: 'an answer is read as a list or as a single place, and a place without a temperature is a gap, not a zero',
    apply: h => h.replace("out.push(x && x.current && typeof x.current.temperature_2m === 'number' ? {", 'out.push(x && x.current ? {'),
  },
  {
    name: 'let the content-security policy block the air-quality service',
    expect: 'the page may talk to both Open-Meteo hosts and no others for weather',
    apply: h => h.replace('https://air-quality-api.open-meteo.com ', ''),
  },
  {
    name: 'put "İstanbul" over every city\'s weather',
    expect: 'every city has places to ask about, inside its own box, and the card names the city rather than İstanbul',
    apply: h => h.replace("if (t0) t0.textContent = CITY.name + ' · ' + t('wxTitleSuffix');", "if (t0) t0.textContent = 'İstanbul · ' + t('wxTitleSuffix');"),
  },
  {
    name: 'offer only three weather modes',
    expect: 'the weather code left 16-intercity.js, and the card keeps the ids the rest of the page reaches for',
    apply: h => h.replace('<button data-m="air" data-i18n="wxModeAir">🍃 Air</button>', ''),
  },
  {
    name: 'let the rain fall over the numbers as well as the sky',
    expect: 'motion is for show only: the scenes are CSS, and switch off with reduced motion',
    apply: h => h.replace('.k-rain .wx-fx i:nth-child(4),.k-storm .wx-fx i:nth-child(4){opacity:.32;inset:-20px 0 52% 0;', '.k-rain .wx-fx i:nth-child(4),.k-storm .wx-fx i:nth-child(4){opacity:.32;inset:-20px 0 0 0;'),
  },
  {
    name: 'forget the Turkish word for the wind hint\'s hour',
    expect: 'every word the weather card uses exists in all four languages, and a hint has its own sentence for each kind',
    apply: h => h.replace("wxHint_gust:\"Saat {at} civarında {v} km/sa'e varan hamleler\",", ''),
  },
  {
    name: 'corrupt a statement (the "$&" splice that killed the whole app)',
    expect: 'the inline application script parses',
    apply: h => h.replace('const svgEsc = s =>', 'const svgEsc = s => ) BROKEN'),
  },
  {
    name: 'drop a CSS comment terminator',
    expect: 'CSS comments and braces balance',
    apply: h => h.replace('/* Right control stack */', '/* Right control stack'),
  },
  {
    name: 'call a function that does not exist (the escapeHtml regression)',
    expect: 'no call to an undefined global',
    apply: h => h.replace('svgEsc(t("aiNoIdea"))', 'escapeHtml(t("aiNoIdea"))'),
  },
  {
    name: 'rename an element the script binds to',
    expect: 'every getElementById target exists in the markup',
    apply: h => h.replace('id="aiOrb"', 'id="aiOrbRenamed"'),
  },
  {
    name: 'load Leaflet from a CDN again',
    expect: 'the page loads no file from a CDN or any other host',
    apply: h => h.replace('src="vendor/leaflet/leaflet.js"', 'src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"'),
  },
  {
    name: 'leave a build token unreplaced',
    expect: 'no build tokens survive into the shipped page',
    apply: h => h.replace('const OPENINGS',
      'const OPENINGS_PLACEHOLDER = __OPENINGS_JSON__;\nconst OPENINGS'),
  },
  {
    name: 'move an API host out of the directive that governs it',
    expect: 'every host the page loads from is permitted by the RIGHT directive',
    // the exact first-attempt CSP bug: the host stayed somewhere else in the policy, so a whole-policy
    // check saw it and stayed green while the fetch was blocked. (Moved to img-src here: still in the policy, wrong directive.)
    apply: h => h.replace(new RegExp('(connect-src[^;]*?) https://api\\.anthropic\\.com'), (m, keep) => keep).replace("img-src 'self'", "img-src 'self' https://api.anthropic.com"),
  },
  {
    name: 'let a Google font host back into the policy',
    expect: 'neither the page, its policy nor its service worker names a third-party file host',
    apply: h => h.replace("style-src 'self'", "style-src 'self' https://fonts.googleapis.com"),
  },
  {
    name: 'point a typeface at a file that is not shipped',
    expect: 'every @font-face file exists',
    apply: h => h.replace('url(vendor/fonts/Inter-latin.woff2)', 'url(vendor/fonts/Inter-latin-gone.woff2)'),
  },
  {
    name: 'preload a typeface without crossorigin (fetched twice)',
    expect: 'every @font-face file exists',
    apply: h => h.replace('href="vendor/fonts/Inter-latin.woff2" crossorigin>', 'href="vendor/fonts/Inter-latin.woff2">'),
  },
  {
    name: 'let a typeface hide the text until it has loaded',
    expect: 'every @font-face file exists',
    apply: h => h.replace('font-display:swap;src:url(vendor/fonts/Inter-latin.woff2)', 'font-display:block;src:url(vendor/fonts/Inter-latin.woff2)'),
  },
  {
    name: 'name a shipped library file that is not there',
    expect: 'every vendor/ file the page names exists',
    apply: h => h.replace('href="vendor/leaflet/leaflet.css"', 'href="vendor/leaflet/leaflet-gone.css"'),
  },
  {
    name: 'call the simulated carriages live again (English)',
    expect: 'no language calls the carriages live or real-time',
    apply: h => h.replace('liveCarr:"Simulated carriages"', 'liveCarr:"Live carriages"'),
  },
  {
    name: 'call the simulated carriages live again (Arabic)',
    expect: 'no language calls the carriages live or real-time',
    apply: h => h.replace('liveCarr:"عربات محاكاة"', 'liveCarr:"عربات مباشرة"'),
  },
  {
    name: 'call the carriages real-time in the page description',
    expect: 'the page title, description, share text and install manifest do not claim live or real-time vehicles',
    apply: h => h.replace('Simulated carriages, official timetables', 'Real-time carriages, official timetables'),
  },
  {
    name: 'call the page live again in the title the app sets at run time',
    expect: 'the title the app sets at run time does not claim live or real-time vehicles either',
    apply: h => h.replace("' · TURKMAPS — Transit Network Map';", "' · TURKMAPS — Live Transit Network Map';"),
  },
  {
    name: 'turn online look-ups back on by default',
    expect: 'online look-ups are off until the person chooses',
    apply: h => h.replace("let onlineSearchPref = lsStr('irn_online') === '1';", "let onlineSearchPref = lsStr('irn_online') !== '0';"),
  },
  {
    name: 'let walking routes go to the routing server without asking',
    expect: 'with look-ups off, the walking-route, text-search and nearby-search calls never reach the network',
    apply: h => h.replace('async function fetchFoot(a,b,asked){', 'async function fetchFoot(a,b,asked){ var onlineSearchPref = true;'),
  },
  {
    name: 'let a nearby search send a position to Photon without asking',
    expect: 'with look-ups off, the walking-route, text-search and nearby-search calls never reach the network',
    apply: h => h.replace('async function poiNear(lat, lng, tag, radiusKm, limit){', 'async function poiNear(lat, lng, tag, radiusKm, limit){ var onlineSearchPref = true;'),
  },
  {
    name: 'let typed text go to Photon without asking',
    expect: 'with look-ups off, the walking-route, text-search and nearby-search calls never reach the network',
    apply: h => h.replace('async function photonSearch(q){', 'async function photonSearch(q){ var onlineSearchPref = true;'),
  },
  {
    name: 'add a fourth way to reach Photon that skips the gate',
    expect: 'no code path sends text or coordinates to Photon or the routing server except through those three gated functions',
    apply: h => h.replace('const BUILD = ', "const LEAK = p => fetch('https://photon.komoot.io/api/?q=' + p); const BUILD = "),
  },
  {
    name: 'make one answer to the privacy question look like the right one',
    expect: 'the privacy question gives both answers the same size and style',
    apply: h => h.replace('<button class="priv-btn" id="privAllow"', '<button class="priv-btn primary" id="privAllow"'),
  },
  {
    name: 'show the privacy question on top of the welcome dialog',
    expect: 'the privacy question waits for the welcome dialog',
    apply: h => h.replace("if(welcome && welcome.classList.contains('show')) return;", ''),
  },
  {
    name: 'let the privacy question steal the keyboard focus',
    expect: 'the privacy question waits for the welcome dialog',
    apply: h => h.replace("box.classList.add('show');", "box.classList.add('show'); box.focus();"),
  },
  {
    name: 'forget which version of the notice was answered',
    expect: 'the privacy question waits for the welcome dialog',
    apply: h => h.replace("lsStr('irn_privacy') !== PRIVACY_VERSION", "lsStr('irn_privacy') === null"),
  },
  {
    name: 'let the Settings switch leave the question open',
    expect: 'the privacy question waits for the welcome dialog',
    apply: h => h.replace("try{ localStorage.setItem('irn_privacy', PRIVACY_VERSION); }catch(e){}", ''),
  },
  {
    name: 'ask the privacy question for a policy version the pages do not carry',
    expect: 'every page says it is not legal advice, and the dates and versions agree with the config',
    apply: h => h.replace(/const PRIVACY_VERSION = '[^']*';/, "const PRIVACY_VERSION = '99';"),
  },
  {
    name: 'delete the whole address\'s storage, not just this app\'s',
    expect: '"delete all my data" removes this app',
    apply: h => h.replace("Object.keys(localStorage).filter(k => k.indexOf('irn_') === 0)", 'Object.keys(localStorage)'),
  },
  {
    name: 'leave the offline copies behind when deleting',
    expect: '"delete all my data" removes this app',
    apply: h => h.replace("n.indexOf('raynet-') === 0", "n.indexOf('raynet-') === 99"),
  },
  {
    name: 'delete on the first tap',
    expect: 'the delete button asks twice',
    apply: h => h.replace('if(!armed){', 'if(false){'),
  },
  {
    name: 'store something outside the irn_ prefix',
    expect: 'everything the app stores is under the irn_ prefix',
    apply: h => h.replace('const BUILD = ', "try{ localStorage.setItem('mapprefs', '1'); }catch(e){} const BUILD = "),
  },
  {
    name: 'add an analytics script',
    expect: 'everything the app stores is under the irn_ prefix',
    apply: h => h.replace('const BUILD = ', "const GA = 'https://www.googletagmanager.com/gtag/js'; const BUILD = "),
  },
  {
    name: 'ask for an e-mail address',
    expect: 'no contact or payment form, and the only sign-up is the optional account box',
    apply: h => h.replace('<div class="priv-btns">', '<input type="email" name="email" autocomplete="email"><div class="priv-btns">'),
  },
  {
    name: 'add a sign-up form',
    expect: 'no contact or payment form, and the only sign-up is the optional account box',
    apply: h => h.replace('<div class="priv-btns">', '<form action="https://example.com/join"></form><div class="priv-btns">'),
  },
  {
    name: 'drop the disclosure under Send feedback',
    expect: '"Send feedback" says what it opens',
    apply: h => h.replace('data-i18n="fbPrivacy"', 'data-i18n="fbPrivacyX"'),
  },
  {
    name: 'let a report forget which version of the app it came from',
    expect: '"Send feedback" says what it opens',
    apply: h => h.replace(/"app: V[\d.]+ build "/, '"build: "'),
  },
  {
    name: 'drop the terms link from the welcome dialog',
    expect: 'Settings and the welcome dialog link all four legal pages',
    apply: h => h.replace('<a data-legal="terms" href="legal/terms.html" target="_blank" rel="noopener" data-i18n="legalTerms">Terms of use</a> · ', ''),
  },
  {
    name: 'drop the cookies-and-stored-data link from Settings',
    expect: 'Settings and the welcome dialog link all four legal pages',
    apply: h => h.replace('data-legal="storage"', 'data-legal="storagex"'),
  },
  {
    name: 'send Turkish readers to the English legal pages',
    expect: 'Settings and the welcome dialog link all four legal pages',
    apply: h => h.replace("const suffix = (typeof lang !== 'undefined' && lang === 'tr') ? '.tr' : '';", "const suffix = '';"),
  },
  {
    name: 'paint text with the raw accent again (1.6:1 on a light panel)',
    expect: 'the accent is never used as text colour directly',
    apply: h => h.replace(/color:var\(--accent-ink\)/g, 'color:var(--accent)'),
  },
  {
    name: 'let Calm + Light keep the dark surface and track tokens',
    expect: 'a style that restates dark surface tokens restates the light ones for the light theme',
    apply: h => h.replace(/(contrast audit\) \*\/\s*)--surface:[^;]+; --surface-2:[^;]+; --track:[^;]+;/, '$1'),
  },
  {
    name: 'make the light theme\'s dim text too pale',
    expect: 'text on panels, chips and tinted chips passes AA: neon light',
    apply: h => h.replace('--dim:#5C6779', '--dim:#9AA5B5'),
  },

  {
    name: 'make the accent ink too pale for the light theme',
    expect: 'text on panels, chips and tinted chips passes AA: atlas light',
    apply: h => h.replace('body.light{--accent-ink:#05694A;}', 'body.light{--accent-ink:#34D399;}'),
  },
  {
    name: 'go back to the brightness shortcut for text on coloured chips',
    expect: 'inkOn() gives every line colour, severity colour and a sweep of all colours text',
    apply: h => h.replace(/function inkOn\(hex\)\{[\s\S]*?\n\}/, "function inkOn(hex){ const c=(hex||'').replace('#',''); if(c.length<6) return '#fff'; const r=parseInt(c.slice(0,2),16), g=parseInt(c.slice(2,4),16), b=parseInt(c.slice(4,6),16); return (0.299*r+0.587*g+0.114*b)>150 ? '#0b0f17' : '#fff'; }"),
  },
  {
    name: 'paint a station-panel line chip without choosing its text colour',
    expect: 'every chip that paints a line or severity colour also chooses its text colour',
    apply: h => h.replace(";color:${inkOn(ln?ln.color:'#888')}", ''),
  },
  {
    name: 'give a close button a fixed English name again',
    expect: 'every hard-coded accessible name in the markup follows the language',
    apply: h => h.replace('id="settingsX" aria-label="Close" data-i18n-aria="close"', 'id="settingsX" aria-label="Close"'),
  },
  {
    name: 'lose a translated accessible name in Turkish',
    expect: 'every translated name has its key in all four languages',
    apply: h => h.replace('ariaPrevStep:"Önceki adım", ', ''),
  },
  {
    name: 'stop translating accessible names when the language changes',
    expect: 'applyI18n renames the accessible names when the language changes',
    apply: h => h.replace("'[data-i18n-aria]'", "'[data-i18n-ariaX]'"),
  },
  {
    name: 'stop announcing whether a switch is on',
    expect: 'every on/off switch announces its state',
    apply: h => h.replace("el.setAttribute('aria-checked', el.classList.contains('on')", "el.setAttribute('aria-checkedX', el.classList.contains('on')"),
  },
  {
    name: 'leave a switch without the label printed beside it',
    expect: 'syncAria names switches by the label beside them',
    apply: h => h.replace("el.setAttribute('aria-labelledby', label.id); el.removeAttribute('aria-label');", "el.removeAttribute('aria-label');"),
  },
  {
    name: 'leave the zoom buttons in English',
    expect: 'syncAria names switches by the label beside them',
    apply: h => h.replace("a.setAttribute('aria-label', t('zoomIn'));", "a.setAttribute('aria-label', 'Zoom in');"),
  },
  {
    name: 'stop making legend chips keyboard-operable',
    expect: 'the things you click that are not buttons become buttons',
    apply: h => h.replace("var KB_CLICKABLE = '.lchip, .lchip > .sw, ", "var KB_CLICKABLE = '.lchip > .sw, "),
  },
  {
    name: 'let a swatch also activate its chip',
    expect: 'the things you click that are not buttons become buttons',
    apply: h => h.replace('el.matches(KB_CLICKABLE)', 'el.closest(KB_CLICKABLE)'),
  },
  {
    name: 'let one Escape close Settings and end the journey too',
    expect: 'Escape closes the newest thing and nothing else',
    apply: h => h.replace("if(open('settingsPanel', 'open')){ closeSettings(); e.preventDefault(); return; }", "if(open('settingsPanel', 'open')){ closeSettings(); closeNearby(); exitGo(); e.preventDefault(); return; }"),
  },
  {
    name: 'let Tab reach a closed Settings panel',
    expect: 'dialogs are named dialogs',
    apply: h => h.replace('if(!d.hiddenByDisplay) el.inert = !isOpen;', ''),
  },
  {
    name: 'take the name off the Settings dialog',
    expect: 'dialogs are named dialogs',
    apply: h => h.replace('id="settingsPanel" role="dialog" aria-modal="true" aria-label="Settings" data-i18n-aria="settings"', 'id="settingsPanel" role="dialog" aria-modal="true"'),
  },
  {
    name: 'take the alt attribute off an image',
    expect: 'every image has alt text',
    apply: h => h.replace('width="44" height="44" alt="" aria-hidden="true"', 'width="44" height="44"'),
  },
  {
    name: 'let the page pinch-zoom again',
    expect: 'the viewport is locked to the page width and scale',
    apply: h => h.replace('minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, ', ''),
  },
  {
    name: 'allow pinch zoom on the tabs and panels again',
    expect: 'html and body allow panning but not pinching',
    apply: h => h.replace('html,body{touch-action:pan-x pan-y;', 'html,body{touch-action:manipulation;'),
  },
  {
    name: 'take the map\'s own gestures away',
    expect: 'html and body allow panning but not pinching',
    apply: h => h.replace('.leaflet-container{touch-action:none;}', '.leaflet-container{touch-action:pan-x pan-y;}'),
  },
  {
    name: 'make typing fields impossible to select in',
    expect: 'html and body allow panning but not pinching',
    apply: h => h.replace('input,textarea,select,[contenteditable="true"]{-webkit-user-select:text;user-select:text;}', ''),
  },
  {
    name: 'stop cancelling an iOS pinch that starts on the chrome',
    expect: 'a pinch that does not start on the map is cancelled',
    apply: h => h.replace('if(!inMap) e.preventDefault();', ''),
  },
  {
    name: 'cancel an iOS pinch on the map too',
    expect: 'a pinch that does not start on the map is cancelled',
    apply: h => h.replace('if(!inMap) e.preventDefault();', 'e.preventDefault();'),
  },
  {
    name: 'remove the in-app text size once page zoom is gone',
    expect: 'with page zoom gone, text can still be enlarged inside the app',
    apply: h => h.replace('data-ts="large"', 'data-ts="largeX"'),
  },
  {
    name: 'drop the skip link',
    expect: 'keyboard users can see where they are',
    apply: h => h.replace('class="skip-link"', 'class="skip-linkX"'),
  },
  {
    name: 'leave the base map turned back by the angle the pinch started at',
    expect: 'while two fingers turn the map, the base map is turned back by the angle the map has NOW',
    apply: h => h.replace('this._irnPlace(map.containerPointToLayerPoint(map.getSize().divideBy(2)).subtract(this.getSize().divideBy(2)), 1);', ''),
  },
  {
    name: 'draw the carriages and station names across the warning bubble again',
    expect: 'the carriage pass cuts the bubbles out AFTER it has drawn, every frame',
    apply: h => h.replace(/\r?\n\s*clearUnderBubbles\(\);\r?\n\}/, '\n}'),
  },
  {
    name: 'clear the carriage canvas in the wrong place',
    expect: 'whatever a tooltip, the pinned bubble or a popup covers is cleared out of the carriage canvas',
    apply: h => h.replace('tctx.clearRect(r.left - o.left - 4,', 'tctx.clearRect(r.left - o.left + 40,'),
  },
  {
    name: 'let the lines show through the pinned bubble',
    expect: 'the pinned warning bubble is opaque in every style',
    apply: h => h.replace('background-color:#090D14;backdrop-filter:none;', 'backdrop-filter:blur(10px);'),
  },
  {
    name: 'let the suburb names crowd the map again',
    expect: 'the map is not crowded with names',
    apply: h => h.replace("'place-suburb': [[11.5, 62], [12, 60], [13, 50], [14, 60], [15, 36], [16, 18]],", "'place-suburb': 2,"),
  },
  {
    name: 'repeat every street name every few hundred metres',
    expect: 'the map is not crowded with names',
    apply: h => h.replace("const VEC_ROAD_SPACING = { 'road-label-major': 650, 'road-label-secondary': 900, 'road-label-minor': 900 };", "const VEC_ROAD_SPACING = { 'road-label-major': 320, 'road-label-secondary': 320, 'road-label-minor': 320 };"),
  },
  {
    name: 'let places of interest overlap each other',
    expect: 'the map is not crowded with names',
    apply: h => h.replace("'text-padding': vecPad('poi'), 'symbol-sort-key'", "'text-padding': vecPad('poi'), 'text-allow-overlap': true, 'symbol-sort-key'"),
  },
  {
    name: 'stop ranking the place names by importance',
    expect: 'the map is not crowded with names',
    apply: h => h.replace("'symbol-sort-key': ['get', 'rank'], 'text-letter-spacing'", "'text-letter-spacing'"),
  },
  {
    name: 'make N pick the farthest station first',
    expect: 'N steps to the nearest station to the centre first',
    apply: h => h.replace('return out.sort((a, b) => a.d - b.d);', 'return out.sort((a, b) => b.d - a.d);'),
  },
  {
    name: 'forget the chosen station while drawing its ring (the first version\'s bug)',
    expect: 'N steps to the nearest station to the centre first',
    apply: h => h.replace(/function mark\(e\)\{(\s*)unmark\(\);/, 'function mark(e){$1clear();'),
  },
  {
    name: 'announce nothing when a station is chosen',
    expect: 'N steps to the nearest station to the centre first',
    apply: h => h.replace('mark(list[idx]); say(describe(list[idx], idx + 1, list.length));', 'mark(list[idx]);'),
  },
  {
    name: 'offer plain stops at every zoom',
    expect: 'only what is drawn is offered',
    apply: h => h.replace('lines.length < 2 && z < STOP_MIN_ZOOM', 'false'),
  },
  {
    name: 'offer stations on lines that are switched off',
    expect: 'only what is drawn is offered',
    apply: h => h.replace('if(!lines.some(on)) return;', ''),
  },
  {
    name: 'take Ctrl+N and Alt+N from the browser',
    expect: 'on the Vision tab the planned stops are offered',
    apply: h => h.replace('|| ev.ctrlKey || ev.altKey || ev.metaKey) return;          // only when the map itself has focus', ') return;          // only when the map itself has focus'),
  },
  {
    name: 'let Escape leave the ring on the map',
    expect: 'Enter opens the chosen station',
    apply: h => h.replace("else if(k === 'Escape' && ring)", "else if(k === 'Escape' && false)"),
  },
  {
    name: 'open the first station whatever was chosen',
    expect: 'Enter opens the chosen station',
    apply: h => h.replace('openEntry(snap.list[idx]);', 'openEntry(snap.list[0]);'),
  },
  {
    name: 'open a station instead of the line on the Vision tab',
    expect: 'on the Vision tab the planned stops are offered',
    apply: h => h.replace("if(currentTab === 'vision' && lineByRef[e.r.ref]) openLine(lineByRef[e.r.ref]); else openStation(e.r);", 'openStation(e.r);'),
  },
  {
    name: 'take the station list out of the back button',
    expect: 'the list is a modal layer of the back button and the dialog manager',
    apply: h => h.replace("{ id:'finder',", "{ id:'finderX',"),
  },
  {
    name: 'let station names print over each other again',
    expect: 'station names never print over each other',
    apply: h => h.replace('if(placed.some(b =>', 'if(false && placed.some(b =>'),
  },
  {
    name: 'draw plain stop names before interchanges',
    expect: 'station names never print over each other',
    apply: h => h.replace('((b.lines ? b.lines.size : 0) - (a.lines ? a.lines.size : 0))', '((a.lines ? a.lines.size : 0) - (b.lines ? b.lines.size : 0))'),
  },
  {
    name: 'show a drawn card face without saying it is a drawing',
    expect: 'a card with no picture says it is a drawing',
    apply: h => h.replace(".replace('{who}', ci.credit||'') : t('cardDrawn');", ".replace('{who}', ci.credit||'') : '';"),
  },
  {
    name: 'lose the drawing note in Turkish',
    expect: 'a card with no picture says it is a drawing',
    apply: h => h.replace('cardDrawn:"Bu uygulama için çizilmiş bir çizimdir; işletmecinin kendi kartı değildir.",', ''),
  },
  {
    name: 'print a notice title raw in the warning bubble',
    expect: 'notice text from operators and feeds is escaped everywhere it reaches the page',
    apply: h => h.replace('${svgEsc(disTitle(d))}</b><br>', '${disTitle(d)}</b><br>'),
  },
  {
    name: 'print an announcement message raw',
    expect: 'notice text from operators and feeds is escaped everywhere it reaches the page',
    apply: h => h.replace('<div class="ann-msg">${disTrTag(d)}${svgEsc(disMsg(d))}</div>', '<div class="ann-msg">${disTrTag(d)}${disMsg(d)}</div>'),
  },
  {
    name: 'print a bus notice title raw',
    expect: 'notice text from operators and feeds is escaped everywhere it reaches the page',
    apply: h => h.replace('<span class="ann-ttl">${svgEsc(disTitle(d))}</span></div>', '<span class="ann-ttl">${disTitle(d)}</span></div>'),
  },
  {
    name: 'let markup survive inside an attribute value',
    expect: 'notice text from operators and feeds is escaped everywhere it reaches the page',
    apply: h => h.replace(/(\.replace\(\/"\/g,'&quot;'\))\.replace\(\/<\/g,'&lt;'\)\.replace\(\/>\/g,'&gt;'\);/, '$1;'),
  },
  {
    name: 'print the İBB departure times raw',
    expect: 'the live arrivals board escapes what the İBB API sends',
    apply: h => h.replace('${svgEsc(b.times[0])}', '${b.times[0]}'),
  },
  {
    name: 'allow framing again',
    expect: 'the Content-Security-Policy forbids what the app never does',
    apply: h => h.replace("frame-src 'none'; ", ''),
  },
  {
    name: 'allow a plain http host to be contacted',
    expect: 'the Content-Security-Policy forbids what the app never does',
    apply: h => h.replace("connect-src 'self'", "connect-src 'self' http://example.com"),
  },
  {
    name: 'drop the explicit referrer policy',
    expect: 'the page sets its referrer policy',
    apply: h => h.replace('<meta name="referrer" content="strict-origin-when-cross-origin">', ''),
  },
  {
    name: 'remove the frame-buster',
    expect: 'the app takes over the window if it is framed',
    apply: h => h.replace('if (window.top !== window.self) {', 'if (false) {'),
  },
  {
    name: 'let a framed app stay visible when it cannot break out',
    expect: 'the app takes over the window if it is framed',
    apply: h => h.replace('catch (e) { document.documentElement.style.display = "none"; }', 'catch (e) { }'),
  },
  {
    name: 'run a string as code',
    expect: 'the app uses no way of running a string as code',
    apply: h => h.replace('const BUILD = ', "const EV = eval('1'); const BUILD = "),
  },
  {
    name: 'open a link in a new tab without noopener',
    expect: 'every link that opens another site keeps it from controlling this tab',
    apply: h => h.replace('target="_blank" rel="noopener" data-i18n="legalPrivacy"', 'target="_blank" data-i18n="legalPrivacy"'),
  },
  {
    name: 'drop the MODELLED label from the arrivals board (French)',
    expect: 'the arrivals board still labels itself modelled',
    apply: h => h.replace('modelled:"MODÉLISÉ", ', ''),
  },
  {
    name: 'hash the bytes on disk instead of the text the parser sees',
    expect: 'the script hash matches the script the parser will see',
    // V6.0: script-src carries two hashes (the app, then the loader); break the APP's, the first one
    apply: h => h.replace(/(script-src 'self' )'sha256-[^']*'/, (m, keep) => keep + "'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='"),
  },
  {
    name: 'bake an API key into the page',
    expect: 'no API key is baked into the shipped page',
    apply: h => h.replace('const AI_MODEL',
      'const LEAKED = "sk-ant-abcdef123456";\n  const AI_MODEL'),
  },
  {
    // renaming a landmark breaks its Turkish aliases silently: nothing throws, the alias just
    // stops matching anything and Turkish speakers quietly lose the place
    name: 'rename a landmark out from under its Turkish aliases',
    expect: 'every search alias points at a landmark that still exists',
    apply: h => h.replace("'Galata Tower':", "'Galata Tower (old)':"),
  },
  {
    name: 'add an alias that just repeats the name it points at',
    expect: 'no search alias merely repeats the name it points at',
    apply: h => h.replace(/('Galata Tower':\s*\['Galata Kulesi')\]/,
                          (m, keep) => keep + ", 'Galata Tower']"),
  },
  {
    /* Reproduce the defect as it actually shipped: no locative rule, and the general rule left
       unanchored. Either half alone is now survivable — the \b stops the mangling even with the
       locative gone — so the mutation has to undo both to prove the check still bites. */
    name: 'restore the unanchored rule that rendered "istasyonunda" as "stationnda"',
    expect: 'the disruption translator never welds a Turkish suffix onto an English word',
    apply: h => h
      .replace("[/[İi]stasyon(?:umuz|u)?nda\\b/gi, { en:'at the station'", "[/[İi]stasyonXXnda\\b/gi, { en:'at the station'")
      .replace("[/[İi]stasyonda\\b/gi, { en:'at the station'", "[/[İi]stasyonXXda\\b/gi, { en:'at the station'")
      .replace("[/[İi]stasyon(?:umuz|u)?\\b/gi, { en:'station'", "[/[İi]stasyon(?:umuz|u)?/gi, { en:'station'"),
  },
  {
    // a rule that deletes the ending instead of translating it: nothing is mangled, but the
    // meaning is gone — which the mangle check alone would not notice
    name: 'translate a case ending to nothing instead of to English',
    expect: 'the disruption translator resolves the Turkish case endings it claims to',
    apply: h => h.replace("[/[İi]stasyon(?:umuz|u)?ndan\\b/gi, { en:'from the station'",
                          "[/[İi]stasyon(?:umuz|u)?ndan\\b/gi, { en:'station'"),
  },
  /* The four ways the coverage fallback can be got wrong. It decides whether an alert is
     shown in English or in the operator's own Turkish, so both directions of the threshold
     matter, and so does what the "Turkish" branch actually hands back. */
  {
    // too loose: back to shipping "Sanayi at the station bir yolcunun … has been closed."
    name: 'let a half-translated alert through as English',
    expect: 'an alert the rules cannot carry into English is shown in Turkish, not as a hybrid',
    apply: h => h.replace('const TR_FALLBACK_SHARE = 0.25;', 'const TR_FALLBACK_SHARE = 1;'),
  },
  {
    // too tight: one surviving word now condemns an otherwise good translation, and English
    // readers lose every alert the app CAN translate — a quieter failure than the hybrid
    name: 'tighten the coverage threshold until good translations are thrown away',
    expect: 'an alert the rules do cover is still translated',
    apply: h => h.replace('const TR_FALLBACK_SHARE = 0.25;', 'const TR_FALLBACK_SHARE = 0.1;'),
  },
  {
    // the fallback labels the text as the Turkish original but returns the hybrid: the same
    // defect wearing a badge, and invisible to any check that only looks at the label
    name: 'label the hybrid as the Turkish original instead of returning the original',
    expect: 'the Turkish fallback is the untouched original, never a rewrite',
    apply: h => h.replace("? { text:src, lang:'tr', share:share }", "? { text:out, lang:'tr', share:share }"),
  },
  {
    // station names pass through the translator untouched by design; counting them as
    // untranslated Turkish makes an alert score worse the more places it names
    name: 'count proper nouns as untranslated Turkish',
    expect: 'station and line names do not count against translation coverage',
    apply: h => h.replace('    if(TR_CAPPED.test(w)) continue;', '    if(false) continue;'),
  },

  /* --- the other two languages -----------------------------------------------------------
     Every one of these was true of the shipped page until it was fixed: the rules produced
     English and nothing else, the dictionaries had drifted a fifth of the way behind in
     Arabic and French, and Arabic was laid out left to right. They are the failure mode this
     product is most prone to, because all of them look fine to a reader of English. */
  {
    // an English-only rule degrades every announcement it matches, in silence
    name: "add a rule that only says what it produces in English",
    expect: "every rule says what it produces in every language, not only in English",
    apply: h => h.replace("{ en:'due to a technical fault,', ar:'بسبب عطل فني،'",
                          "{ en:'due to a technical fault,', ar:''"),
  },
  {
    // the defect as it shipped: the rules run, but always into English, whoever is reading
    name: "translate into English whatever language was asked for",
    expect: "a covered alert is translated into each language, not handed over in English",
    apply: h => h.replace("for(const [re,rep] of TR_PHRASES) s=s.replace(re, rep[tgt]);",
                          "for(const [re,rep] of TR_PHRASES) s=s.replace(re, rep.en);"),
  },
  {
    /* Arabic words can only have come from our own replacement tables, so they are what
       proves an Arabic translation happened. Scoring them as untranslated source text sends
       every Arabic alert over the fallback threshold, and Arabic readers quietly go back to
       being shown Turkish for announcements the rules handle perfectly well. */
    name: "score Arabic script as untranslated source text",
    expect: "an Arabic conjunction joined to a station name is not read as untranslated Turkish",
    apply: h => h.replace("if(TR_ARABIC.test(w)){ translated++; continue; }",
                          "if(false){ translated++; continue; }"),
  },
  {
    // how ar and fr fell 101 keys behind: t() falls back to English without saying so
    name: "let a language fall behind on keys again",
    expect: "every language covers the keys English defines",
    apply: h => h.replace('omniPlaces:"الأماكن", ', ''),
  },
  {
    /* {n} is substituted with .replace(), so a translation that loses it prints the sentence
       with the number missing rather than failing — invisible to anyone reading English. */
    name: "drop a placeholder from a translated string",
    expect: "a translated string keeps every placeholder its English original has",
    apply: h => h.replace('provDays:"قبل {n} يوم"', 'provDays:"قبل يوم"'),
  },
  {
    // lang without dir: Arabic sentences laid out as English, and mixed runs reordered
    name: "set the language for Arabic but not the direction",
    expect: "the page sets a text direction, not just a language",
    apply: h => h.replace('document.documentElement.dir = (lang === "ar") ? "rtl" : "ltr";', ''),
  },
  {
    /* Each language is scored against the words IT can emit. Judging French output by the
       English vocabulary marks most of a correct French sentence as untranslated Turkish,
       pushes it over the fallback threshold, and hands French readers the Turkish original
       for announcements the rules translate perfectly well. */
    name: "judge every language by the English vocabulary",
    expect: "a covered alert is translated into each language, not handed over in English",
    apply: h => h.replace("if(TR_EMITTED[tgt].has(k)){ translated++; continue; }",
                          "if(TR_EMITTED.en.has(k)){ translated++; continue; }"),
  },

  /* --- timing engine ---------------------------------------------------------------------
     These reproduce how the planner was wrong before it had a departure oracle, plus the ways
     it could quietly become wrong again. The theme is the same throughout: a confident number
     with nothing behind it is worse than an admitted estimate. */
  {
    // the original defect: every change cost half a headway and none could ever be missed
    name: 'make every change safe so no connection can be missed',
    expect: 'transfer verdicts follow the slack, and a missed connection is reachable',
    apply: h => h.replace("{ id: 'infeasible', maxSlack: 0 },", "{ id: 'safe', maxSlack: 0 },"),
  },
  {
    name: 'take the strongest leg confidence instead of the weakest',
    expect: 'journey confidence is the weakest leg, never an average',
    apply: h => h.replace('if (CONF_RANK[c] < CONF_RANK[worst]) worst = c;',
                          'if (CONF_RANK[c] > CONF_RANK[worst]) worst = c;'),
  },
  {
    name: 'drop the wait cap so one rare bus dominates every route',
    expect: 'expected wait on a frequency is half the headway, and capped',
    apply: h => h.replace('return Math.min(WAIT_CAP_MIN, Math.max(0.5, headwayMin / 2));',
                          'return Math.max(0.5, headwayMin / 2);'),
  },
  {
    name: "read the operator's 24:15 as a quarter past midnight this morning",
    expect: 'operator times past midnight are read as the next day, not rejected',
    apply: h => h.replace('  return h * 60 + mm;', '  return (h * 60 + mm) % 1440;'),
  },
  {
    name: 'badge the modelled arrivals board as LIVE again',
    expect: 'the modelled arrivals board is not badged as live',
    apply: h => h.replace('<span class="modelled" data-i18n="modelled">MODELLED</span>',
                          '<span class="live" data-i18n="live">LIVE</span>'),
  },
  {
    name: 'give a transfer a verdict with no timetable behind it',
    expect: 'a transfer onto a line with no timetable yields no verdict',
    apply: h => h.replace("verdict: 'frequency', departMin: null", "verdict: 'ok', departMin: null"),
  },
  {
    // the mean would call a line with one overnight gap "every four hours"
    name: 'use the mean gap instead of the median',
    expect: 'the typical gap ignores the overnight hole at the ends of a timetable',
    apply: h => h.replace('return gaps[Math.floor(gaps.length / 2)];',
                          'return gaps.reduce((a,b)=>a+b,0)/gaps.length;'),
  },
  {
    // claiming a named train was missed on the strength of an ESTIMATED arrival minute
    name: 'declare a missed connection from an estimated arrival time',
    expect: 'a missed connection is only claimed when both times are known',
    apply: h => h.replace('if (slack < 0 && arrivalExact) {', 'if (slack < 0) {'),
  },
  {
    /* --- trip matching. The failure mode is always the same shape: a confident arrival time
       produced from data that cannot support one. */
    name: 'accept an aliased offset instead of refusing an ambiguous window',
    expect: 'an offset is refused when a whole headway makes two answers equally good',
    apply: h => h.replace('if (secondN > 0 && bestN < secondN * 1.5) return null;', ''),
  },
  {
    name: 'accept a run time only a quarter of the trips agree with',
    expect: 'an offset is refused when the timetables do not really agree',
    apply: h => h.replace('if (support < 0.6) return null;', 'if (support < 0.05) return null;'),
  },
  {
    name: 'derive a run time from two departures',
    expect: 'trip matching declines rather than guessing on thin or missing data',
    apply: h => h.replace('fromTimes.length < 3 || toTimes.length < 3', 'false'),
  },
  {
    // the M1B bug: the operator's terminus is not on our station list, so name and index
    // matching both fail and every leg on the line silently loses its timetable
    name: 'drop the geometric direction fallback',
    expect: 'direction is decided by position or geography, never by terminus name alone',
    apply: h => h.replace('    const c = stationCoordsByName(d.towards);', '    const c = null;'),
  },
  {
    name: 'exclude a direction the operator describes unusually',
    expect: 'direction is decided by position or geography, never by terminus name alone',
    apply: h => h.replace('if (!d || !d.towards) return true;', 'if (!d || !d.towards) return false;'),
  },
  {
    name: 'trip-match a leg even when one end has no usable direction',
    expect: 'a leg that ends at a terminus keeps an estimated arrival',
    apply: h => h.replace('if (!ta || !tb) return null;', 'if (!ta && !tb) return null;'),
  },
  {
    /* The exact defect this guard was added for: HW_CACHE was deleted during the router
       refactor and a `for(const k in HW_CACHE)` survived in the bus-loading path. Every static
       test stayed green and the browser threw the moment the lazy bus data landed. */
    name: 'reference a shared table that was deleted in a refactor',
    expect: 'no reference to an undefined shared data table',
    apply: h => h.replace('const go = ()=>{ integrateBuses(); busReady = true; clearWaitCache(); busReadyResolve(); };',
                          'const go = ()=>{ integrateBuses(); for(const k in HW_CACHE) delete HW_CACHE[k]; busReady = true; busReadyResolve(); };'),
  },
  {
    /* --- time-dependent routing. The original defect: the same wait at every hour, so a route
       that could not move until morning outranked one running now. */
    name: 'charge the same wait whatever the hour',
    expect: 'the search charges a wait that depends on the clock',
    apply: h => h.replace("rv = arr + waitAt(vm.ref, vm.kind==='bus', t0 + arr, vm.refId);",
                          "rv = arr + waitAt(vm.ref, vm.kind==='bus', 9*60, vm.refId);"),
  },
  {
    name: 'make the first boarding free again',
    expect: 'the search charges a wait that depends on the clock',
    apply: h => h.replace("const wt = waitAt(m.ref, m.kind==='bus', t0 + r0, m.refId);", 'const wt = 0;'),
  },
  {
    name: 'route onto a line a major disruption has suspended',
    expect: 'a suspended line is excluded from routing, not merely warned about',
    apply: h => h.replace('(susp && susp.size && susp.has(m.ref)) ||', '(false) ||'),
  },
  {
    name: 'leave a line suspended forever after the works finish',
    expect: 'a suspended line is excluded from routing, not merely warned about',
    apply: h => h.replace('    if(!disruptionActive(d)) continue;', ''),
  },
  {
    name: 'search an "arrive by" request at the current clock',
    expect: '"arrive by" searches near the target, not near now',
    apply: h => h.replace('t0 = planWhen.min - Math.min(240, Math.max(5, span));', 't0 = searchStartMin();'),
  },
  {
    name: 'rank alternatives on travel time and ignore the waiting',
    expect: 'ranking compares door-to-door time, not travel time alone',
    apply: h => h.replace('const dt = x => (x.it.doorTotal != null ? x.it.doorTotal : x.it.total);',
                          'const dt = x => x.it.total;'),
  },
  {
    // an inadmissible heuristic silently returns non-optimal routes — no error, just worse answers
    name: 'hard-code an A* speed slower than the fastest mode',
    expect: 'the search is guided but still optimal',
    apply: h => h.replace(/const FASTEST_KMH = \(\(\) => \{[\s\S]*?\}\)\(\);/, 'const FASTEST_KMH = 100;'),
  },
  {
    // the original defect: two cars on one rope, simulated as if they were unrelated
    name: 'simulate a funicular as two independent shuttles',
    expect: 'a funicular is modelled as a counterbalanced pair',
    apply: h => h.replace("if(line.kind === 'funicular' && line.paired !== false", "if(false && line.paired !== false"),
  },
  {
    name: 'let the normal loop move the derived car as well',
    expect: 'a funicular is modelled as a counterbalanced pair',
    apply: h => h.replace('if(tr.mirrorOf) continue;                 // derived from its partner in the second pass', ''),
  },
  {
    name: 'pair the aerial cable cars on a guess',
    expect: 'the counterbalance is not applied to modes it was not established for',
    apply: h => h.replace("if(line.kind === 'funicular' && line.paired !== false",
                          "if((line.kind === 'funicular' || line.kind === 'cable') && line.paired !== false"),
  },
  {
    /* --- the LLM/engine boundary. Each of these lets the model answer from its own reasoning
       instead of from a computed result, which produces a plausible answer nothing can check. */
    name: 'let the model do the transport arithmetic itself',
    expect: 'the assistant is told not to do transport arithmetic itself',
    apply: h => h.replace('You do not do transport arithmetic.', 'Work out the timings yourself.'),
  },
  {
    // advertising a tool that is not implemented: the model calls it, gets "unknown tool", and
    // falls back to guessing — the failure looks like the app's, so nothing flags it
    name: 'offer the model a tool that is not implemented',
    expect: 'every transport tool the model is offered actually exists',
    apply: h => h.replace('{ name:"next_departures"', '{ name:"predict_delay", description:"x", input_schema:{type:"object",properties:{}} },\n    { name:"next_departures"'),
  },
  {
    name: 'seal the tool surface back inside the assistant closure',
    expect: 'the deterministic tool surface is reachable by name',
    apply: h => h.replace('_transportToolRunner = (name, a) => runAiTool(name, a);', ''),
  },
  {
    name: 'hand the model a journey with no indication of where its times came from',
    expect: 'a journey handed to the model says where each leg’s time came from',
    apply: h => h.replace(/departure_is_exact: !!\(r\.dep && r\.dep\.exact\),/, ''),
  },
  {
    /* --- design tokens. The extraction is only durable if re-hardcoding is caught: one new
       rule with a literal green quietly re-creates the split it removed. */
    name: 'write a tokenised colour back out as a literal',
    expect: 'no rule re-hardcodes a colour that has a semantic token',
    apply: h => h.replace('.st-fare{', '.st-fare{color:#067A54;'),
  },
  {
    // a token with no light value falls back to the dark one — a dark ink on a light surface,
    // which is exactly the defect the extraction fixed
    name: 'define a semantic ink for the dark theme only',
    expect: 'every semantic ink is defined for both themes',
    apply: h => h.replace(/--violet-ink:#7C3AED;\s*/, ''),
  },
  {
    /* --- the second experience. Each of these is a way for Paper to decay back into the thing
       the brief rules out: a palette swap wearing a new name. */
    name: 'let Paper inherit part of the default palette',
    expect: 'Paper restates the whole palette, not part of it',
    apply: h => h.replace(/--violet-ink:#C9B4EC;\s*/, ''),
  },
  {
    name: 'ship a Paper tier below the contrast threshold',
    expect: 'Paper meets AA on its own surface, in both themes',
    apply: h => h.replace('--dim:#A39A89;', '--dim:#6A6357;'),      // V4.3 raised Paper's dim text from #898172 to #A39A89 (found by the contrast audit)
  },
  {
    // the glass is the default's central visual idea; keeping it makes Paper a recolour
    name: 'put the glass back into Paper',
    expect: 'Paper is a structural change, not only a palette',
    apply: h => h.replace('backdrop-filter:none;-webkit-backdrop-filter:none;', ''),
  },
  {
    name: 'offer an experience with no stylesheet behind it',
    expect: 'every declared experience has a stylesheet and a control',
    apply: h => h.replace("const UI_STYLES = ['atlas', 'neon', 'calm', 'paper']",
                          "const UI_STYLES = ['atlas', 'neon', 'calm', 'paper', 'halo']"),
  },
  {
    /* --- the size ramp. One tier is 143 declarations, so a typo here resizes a third of the
       interface and nothing else in the suite would notice. */
    name: 'nudge a default type tier',
    expect: 'the size ramp still holds the values it replaced',
    apply: h => h.replace('--fs-5:9px;', '--fs-5:9.5px;'),
  },
  {
    name: 'write a ramp size back out as a literal',
    expect: 'no rule hard-codes a size the ramp already covers',
    apply: h => h.replace('.ac-hint{', '.ac-hint{font-size:10.5px;'),
  },
  {
    // a half-restated ramp inverts the hierarchy: some tiers lift, others do not
    name: 'let Paper restate only part of the type scale',
    expect: 'Paper restates the whole ramp, upward',
    apply: h => h.replace(/--fs-7:11\.5px;\s*/, ''),
  },
  {
    name: 'let Paper shrink a tier below the default',
    expect: 'Paper restates the whole ramp, upward',
    apply: h => h.replace('--fs-8:12px;', '--fs-8:9px;'),
  },
  {
    name: 'write a pill radius back out as a literal',
    expect: 'the uniform radii are tokens, not repeated literals',
    apply: h => h.replace('.badge{', '.badge{border-radius:99px;'),
  },
  {
    name: 'rate a shut line as a high-confidence departure',
    expect: 'a journey through a shut line does not claim timetable-grade confidence',
    /* V5.2 Task 8: re-anchored on ONE line. The old two-line anchor joined its lines with \n, and a Windows checkout (autocrlf)
       builds index.html with \r\n, so it never matched there (it did on CI's LF build). The line is the first of the two
       closed-line returns (a suspension); the test's "no high confidence beside reason 'closed'" check covers either. */
    apply: h => h.replace(
      "return { source: 'modeDefault', confidence: 'low', exact: false, headwayMin: null,",
      "return { source: 'modeDefault', confidence: 'high', exact: false, headwayMin: null,"),
  },
  {
    name: 'put second-level precision back on a modelled arrivals board',
    expect: 'the modelled board does not quote seconds',
    apply: h => h.replace("  return {t:'~'+Math.max(1, Math.round(sec/60))+' '+t('minUnit'), now:false};",
      '  const m=Math.floor(sec/60), s=Math.floor(sec%60);\n' +
      '  return {t:(m>0?m+"m ":"")+String(s).padStart(2,"0")+"s", now:false};'),
  },
  /* --- the disruption clock, and marking a line without replacing it --- */
  /* --- basemaps: keyless and capped --- */
  {
    name: 'put a keyed CARTO basemap back',
    expect: 'every basemap is keyless and depth-capped',
    apply: h => h.replace("const ESRI_STREETS = ESRI + 'World_Street_Map/MapServer/tile/{z}/{y}/{x}';",
                          "const ESRI_STREETS = 'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png';"),
  },
  /* --- Atlas: the default experience, the basemap regrade, and the line outlines --- */
  {
    name: 'make Atlas the default experience again',
    expect: 'Neon is the default experience, and the others are still selectable',
    apply: h => h.replace("const DEFAULT_UI_STYLE = 'neon';", "const DEFAULT_UI_STYLE = 'atlas';"),
  },
  {
    name: 'let a saved experience be overridden by the default',
    expect: 'Neon is the default experience, and the others are still selectable',
    apply: h => h.replace('return UI_STYLES.indexOf(v) >= 0 ? v : DEFAULT_UI_STYLE; }catch(e)', 'return DEFAULT_UI_STYLE; }catch(e)'),
  },
  {
    name: 'stop erasing the ferry routes Esri bakes into the sea tiles',
    expect: 'a ferry route drawn into the sea tile is erased, in both tones',
    apply: h => h.replace('if (wm[i >> 2] && l >= .42 && l < .84 && around(i >> 2) >= 7) {', 'if (false) {'),
  },
  {
    name: 'erase blue on land as if it were a ferry route',
    expect: 'blue on land is not mistaken for a ferry route',
    apply: h => h.replace('n += (xx < 0 || yy < 0 || xx >= side || yy >= side) ? 1 : wm[yy * side + xx];', 'n += 1;'),
  },
  {
    name: 'let a folded planner swallow a dropped pin (setPoint no longer opens it)',
    expect: 'putting something into a folded planner opens it',
    apply: h => h.replace('if(pt) openPlannerCard();', ''),
  },
  {
    name: 'let a folded planner swallow the route answer (runRoute no longer opens it)',
    expect: 'putting something into a folded planner opens it',
    apply: h => h.replace('  openPlannerCard();                         // the answer renders inside the card', ''),
  },
  {
    name: 'point the planner title at a body that is not there',
    expect: 'the planner title is a button wired to a body that exists and can fold',
    apply: h => h.replace('aria-controls="plannerBody"', 'aria-controls="plannerBodyX"'),
  },
  {
    name: 'make the planner share the Layers card fold memory',
    expect: 'the planner remembers its own fold, apart from the Layers card',
    apply: h => h.replace('wireFold("plannerHead","plannerBody","irn_planner")', 'wireFold("plannerHead","plannerBody","irn_layers")'),
  },
  {
    name: 'stop unifying the road colour (white streets stay a different colour from arterials)',
    expect: 'every road is the same light grey at night, whatever Esri drew it as',
    apply: h => h.replace('if (OW && dd < .045 && l > .93 && !near[i >> 2]) {', 'if (false) {'),
  },
  {
    name: 'let a road sit white under a label (the halo and the street are the same white)',
    expect: 'a street under a label goes dark, so the letters stay readable',
    apply: h => h.replace('if (OW && dd < .045 && l > .93 && !near[i >> 2]) {', 'if (OW && dd < .045 && l > .93) {'),
  },
  {
    name: 'turn the land into road (the white ramp starts below the land colour)',
    expect: 'the land is never mistaken for a road',
    apply: h => h.replace('const w = _smooth(.93, .995, l);', 'const w = _smooth(.60, .995, l);'),
  },
  {
    name: 'leave road shields and symbols on the map',
    expect: 'a road shield or symbol is removed, white letters and all, in both tones',
    apply: h => h.replace('if (blobs && blobs[i >> 2]) {', 'if (false) {'),
  },
  {
    name: 'erase coloured label text as if it were a sign (or leave it at full strength)',
    expect: 'a thin coloured stroke is a letter, not a sign: it stays, quieter than it was',
    apply: h => h.replace('if (QI && l < .55 && dd >= .07) {', 'if (false) {'),
  },
  {
    name: 'stop dimming grey text when the map is zoomed out',
    expect: 'grey text is dimmer the further out the map is, and untouched up close',
    apply: h => h.replace('if (gain < 1 && l < .45 && dd < .12) {', 'if (false) {'),
  },
  {
    name: 'let land use recolour streets and labels (drop the ground gate)',
    expect: 'a street, a label and the sea come through a polygon unchanged',
    apply: h => h.replace('const c = dl >= 0 ? 1 - dl / LU.bright : 1 + dl / LU.dark;', 'const c = 1;'),
  },
  {
    name: 'let land use paint over the sea',
    expect: 'a street, a label and the sea come through a polygon unchanged',
    apply: h => h.replace('if (luA && luA[i + 3] && !wm[i >> 2]) paintLanduse(d, i, luA);', 'if (luA && luA[i + 3]) paintLanduse(d, i, luA);'),
  },
  {
    name: 'ignore how much of a pixel the polygon covers (hard edges)',
    expect: 'a polygon edge is a blend, not a step',
    apply: h => h.replace('const w = m * (c > 1 ? 1 : c);', 'const w = (m > 0 ? 1 : 0) * (c > 1 ? 1 : c);'),
  },
  {
    name: "keep Esri's park tint inside the city (it doubles the polygons)",
    expect: "a tile with no land-use data is graded exactly as before; one inside the city drops the raster's own park tint",
    apply: h => h.replace('const pk = covered ? 0 : (z === undefined', 'const pk = (z === undefined'),
  },
  {
    name: 'read every polygon as the same class',
    expect: 'the page decodes a processed file back onto the right Web-Mercator spot',
    apply: h => h.replace('c: LANDUSE_CLASSES.indexOf(cls[p[0]]),', 'c: 1,'),
  },
  {
    name: 'draw polygons a quarter as small at every zoom (a speck at z8)',
    expect: 'small polygons are left out when zoomed out, and the cut-off halves in each dimension per zoom',
    apply: h => h.replace('const mpp = 118000 / Math.pow(2, z);', 'const mpp = 118000 / Math.pow(2, z) / 4;'),
  },
  {
    name: 'draw every plain station dot at every zoom',
    expect: 'station dots are small with a thin ring, and a plain stop is only drawn once the map is zoomed in',
    apply: h => h.replace('const STOP_MIN_ZOOM = 12;', 'const STOP_MIN_ZOOM = 0;'),
  },
  {
    name: 'thicken the station outline again',
    expect: 'station dots are small with a thin ring, and a plain stop is only drawn once the map is zoomed in',
    apply: h => h.replace('const STATION_RING = 1.4;', 'const STATION_RING = 2.4;'),
  },
  {
    name: 'fill a station dot with its line colour again',
    expect: 'every station dot is the same white disc with a thick black outline',
    apply: h => h.replace("renderer:stationRenderer, radius: base, color:'#05070A', weight:STATION_RING, fillColor:'#FFFFFF'", "renderer:stationRenderer, radius: base, color:'#05070A', weight:STATION_RING, fillColor: col"),
  },
  {
    name: 'draw the strip-map terminus the old coloured way',
    expect: 'the line-panel strip map uses the same station dot',
    apply: h => h.replace('r="8" fill="#fff" stroke="#05070A" stroke-width="3.4"', 'r="8" fill="var(--svg-hole)" stroke="#05070A" stroke-width="3.4"'),
  },


  {
    name: 'give every line the same white outline, whatever its colour',
    expect: 'every line colour stays visible on the land, in both tones',
    apply: h => h.replace('if (contrastRgb(C, G) >= 3 && contrastRgb(C, neutral) >= 2.2) return rgbToHex(neutral);',
                          'if (true) return rgbToHex(neutral);'),
  },
  {
    name: 'search the outline tint the wrong way (lighter by day, darker by night)',
    expect: 'a line that already shows gets the plain outline; one that does not gets a tint of its own colour',
    apply: h => h.replace("const toward = tone === 'night' ? [255, 255, 255] : [0, 0, 0];",
                          "const toward = tone === 'night' ? [0, 0, 0] : [255, 255, 255];"),
  },
  {
    name: 'start lifting greys so low that label text is altered by day',
    expect: 'place names survive the regrade',
    apply: h => h.replace('curve: [[0, 0], [.6, .6], [.72, .79], [.82, .91], [.92, .97], [1, 1]],',
                          'curve: [[0, 0], [.2, .45], [.72, .79], [.82, .91], [.92, .97], [1, 1]],'),
  },
  {
    name: 'invert the night road hierarchy (roads darker than land, as CSS invert() does)',
    expect: 'by night a road is brighter than the land, not darker',
    apply: h => h.replace('roadGrey: [92, 98, 112], roadHalo: [21, 25, 35],', 'roadGrey: [12, 12, 14], roadHalo: [21, 25, 35],'),
  },
  {
    name: 'let night label text stay dark',
    expect: 'place names survive the regrade',
    apply: h => h.replace('curve: [[0, .82], [.2, .72], [.35, .55], [.5, .42], [.62, .30],', 'curve: [[0, .10], [.2, .12], [.35, .16], [.5, .20], [.62, .30],'),
  },
  {
    name: 'make the ground differ from the land colour (every tile seam shows)',
    expect: 'the ground is the land colour, so a tile seam is invisible',
    apply: h => h.replace('ground: [234, 227, 213],                  // the colour the map shows through a tile seam',
                          'ground: [234, 227, 200],                  // the colour the map shows through a tile seam'),
  },
  {
    name: 'merge the park class into land (green stops being green)',
    expect: 'park and land stay distinct classes — green stays green',
    apply: h => h.replace('park:  { c: [199, 218, 181], ref: .82, k: .18 },', 'park:  { c: [234, 227, 213], ref: .82, k: .18 },'),
  },
  {
    name: 'keep the park colour at country scale',
    expect: 'at country scale a green pixel is land cover, not a park: the park colour fades out by z8',
    apply: h => h.replace('const pk = covered ? 0 : (z === undefined || z === null) ? 1 : _smooth(8, 11, z);', 'const pk = covered ? 0 : 1;'),
  },
  {
    name: 'let the regrade write past 255',
    expect: 'alpha is never touched, and every channel stays a real colour',
    apply: h => h.replace('function _clamp255(v) { return v < 0 ? 0 : (v > 255 ? 255 : v); }', 'function _clamp255(v) { return v; }'),
  },
  {
    name: 'let the chrome drift from the ground it sits on',
    expect: "the chrome IS the ground: Atlas panels share the map's colour",
    apply: h => h.replace('--obsidian:#1B1F2A; --panel:rgba(24,28,38,.90);', '--obsidian:#1B1F2B; --panel:rgba(24,28,38,.90);'),
  },
  {
    name: 'ship a day --dim that fails AA on the parchment ground',
    expect: 'Atlas meets AA on its own surface, in both themes',
    apply: h => h.replace('--muted:#4F5B70; --dim:#556174;', '--muted:#4F5B70; --dim:#9AA5B8;'),
  },
  {
    name: 'ship a button gradient the ink cannot be read on',
    expect: 'Atlas meets AA on its own surface, in both themes',
    apply: h => h.replace('--grad-accent:linear-gradient(135deg,#087A69,#0A6B83);', '--grad-accent:linear-gradient(135deg,#34C9A8,#2BB6D6);'),
  },
  {
    name: 'hard-code the zoom controls dark again',
    expect: 'Atlas is a structural change, not only a palette',
    apply: h => h.replace('body.atlas .leaflet-bar a{background:var(--panel)!important;', 'body.atlas .leaflet-bar a{background:#0d111b!important;'),
  },
  {
    name: 'lose the dash on the outline (a suspended line looks ordinary again)',
    expect: 'line outlines replace the glow, and the glow comes back for the other experiences',
    apply: h => h.replace('dashArray:o.solidCasing ? null : ((o.pair && o.pair.pl.options.dashArray) || null) });', 'dashArray:null });'),
  },
  {
    name: 'leave the outline on when the experience changes (glow never returns)',
    expect: 'line outlines replace the glow, and the glow comes back for the other experiences',
    apply: h => h.replace('      o.base = o.glowBase;', '      o.base = o.coreBase + CASING_PAD_PLANNED;'),
  },
  {
    name: 'draw station labels in light-on-dark ink on every basemap',
    expect: 'everything drawn on the map follows the BASEMAP, not the UI theme',
    apply: h => h.replace('tctx.strokeStyle = T.halo;', 'tctx.strokeStyle = "rgba(7,10,16,0.92)";'),
  },
  {
    name: 'derive the map tone from the UI theme instead of the basemap',
    expect: 'everything drawn on the map follows the BASEMAP, not the UI theme',
    apply: h => h.replace("function mapTone(){ return curBaseKey === 'dark' ? 'night'", "function mapTone(){ return document.body.classList.contains('light') ? 'day'"),
  },
  {
    name: 'switch the basemap without re-toning what is drawn on it',
    expect: 'everything drawn on the map follows the BASEMAP, not the UI theme',
    apply: h => h.replace('  applyMapTone();', ''),
  },
  {
    name: 'ship a basemap with no depth cap',
    expect: 'every basemap is keyless and depth-capped',
    apply: h => h.replace('Object.assign({ maxZoom:20, maxNativeZoom:19, attribution:ESRI_ATTR,', 'Object.assign({ maxZoom:20, attribution:ESRI_ATTR,'),
  },
  {
    name: 'let a finished works order keep the line shut (the B2 case)',
    expect: 'a fault with an end date is over the moment that date is out',
    apply: h => h.replace('  return end >= Date.now();', '  return true;'),
  },
  {
    name: 'let a typo in the until date put a shut line back online',
    expect: 'a fault with no end date, or an unreadable one, is never silently dropped',
    apply: h => h.replace('  if(Number.isNaN(end)) return true;', '  if(Number.isNaN(end)) return false;'),
  },
  {
    name: 'count ended faults in the announcements badge again',
    expect: 'everything that shows a fault reads the same active list',
    apply: h => h.replace('  const live = activeDisruptions();', '  const live = DISRUPTIONS;'),
  },
  {
    name: 'hand the model the raw feed, ended faults included',
    expect: 'everything that shows a fault reads the same active list',
    apply: h => h.replace('      return { count:live.length,', '      return { count:(DISRUPTIONS||[]).length,')
                  .replace('               alerts:live.map(d => ({ line:d.ref',
                           '               alerts:(DISRUPTIONS||[]).map(d => ({ line:d.ref'),
  },
  {
    name: 'stop noticing that a fault ended while the page is open',
    expect: 'the fault set is re-derived while the page is open, and the memo cleared with it',
    apply: h => h.replace('setInterval(()=>{ if(disrSignature() !== _disrSig) applyDisruptionFeed(); }, 30000);', ''),
  },
  {
    name: 'leave the suspension memo stale when the feed changes',
    expect: 'the fault set is re-derived while the page is open, and the memo cleared with it',
    apply: h => h.replace('  clearTimingMemo();              // the suspension answer the router and the sim cache', ''),
  },
  /* V4.8.1: the caution band is back at the owner's request; what these rows guard now is that it still says WHICH line */
  {
    name: 'paint the strip down the middle of the caution band dark instead of the line\'s colour',
    expect: 'the caution band still says which line it is on',
    apply: h => h.replace('renderer:hazardRenderer, color:line.color, weight:seamW,', "renderer:hazardRenderer, color:'#7a5c00', weight:seamW,"),
  },
  {
    name: 'thin the line\'s colour in the caution band to a hairline',
    expect: 'the caution band still says which line it is on',
    apply: h => h.replace('const seamW= Math.max(1.2, core * 0.6);', 'const seamW= Math.max(1, core * 0.18);'),
  },
  {
    name: 'draw the line\'s colour under the yellow, where it cannot be seen',
    expect: 'the caution band still says which line it is on',
    apply: h => h.replace('yellow.addTo(disruptionLayer); seam.addTo(disruptionLayer);', 'seam.addTo(disruptionLayer); yellow.addTo(disruptionLayer);'),
  },
  {
    name: 'make the caution band swallow the map around it',
    expect: 'the caution band is red and yellow, and only a little wider than the line',
    apply: h => h.replace('const redW = yelW + 3;', 'const redW = yelW + 12;'),
  },
  {
    name: 'clear a recovered line to no dash instead of its own',
    expect: 'a suspended line is dashed, and gets its own dash back',
    apply: h => h.replace('    const want = susp.has(o.ref) ? SUSP_DASH : o._normDash;',
      '    const want = susp.has(o.ref) ? SUSP_DASH : null;'),
  },
  {
    name: 'change the dash without repainting the canvas',
    expect: 'a suspended line is dashed, and gets its own dash back',
    apply: h => h.replace('    o.pl.redraw();          // canvas only repaints on its own when the weight changes', ''),
  },
  {
    name: 'stripe a suspended line end to end as well as dashing it',
    expect: 'a suspended line is dashed, and gets its own dash back',
    apply: h => h.replace('    const bands = suspended ? [] : disruptionPaths(d).filter(c=>c && c.length>=2);',
      '    const bands = disruptionPaths(d).filter(c=>c && c.length>=2);'),
  },
  // ---- ferry announcements, translated ----
  {
    name: 'put the old and new times the wrong way round in a ferry timetable change',
    expect: 'a ferry timetable change keeps every time on the right side of "instead of"',
    apply: h => h.replace("{ en:'$1 departure: $3 instead of $2',", "{ en:'$1 departure: $2 instead of $3',"),
  },
  {
    name: 'show a translation whose numbers differ from the original',
    expect: 'a translation whose numbers differ from the original is not shown',
    apply: h => h.replace('trNumbers(out) !== trNumbers(src)', 'false'),
  },
  {
    name: 'stop running the ferry templates for a ferry notice',
    expect: 'every ferry notice the templates cover reads in all three languages',
    apply: h => h.replace("const ferry = mode === 'ferry';", 'const ferry = false;'),
  },
  {
    name: 'run a ferry notice through the reorder pass that moves a "due to" across a full stop',
    expect: 'a season change and an event cancellation read as sentences',
    apply: h => h.replace('if(!ferry) for(const [re,rep] of (TR_REORDER[tgt]||[])) s = s.replace(re, rep);',
                          'for(const [re,rep] of (TR_REORDER[tgt]||[])) s = s.replace(re, rep);'),
  },
  {
    name: 'let a name capture run over the Arabic comma',
    expect: 'a name capture never reaches over Arabic punctuation',
    apply: h => h.replace(String.raw`[^\\s,;،؛]*\\s+)?[' + TR_FD_CAP + '][^\\s,;،؛]*)'`, String.raw`[^\\s,;]*\\s+)?[' + TR_FD_CAP + '][^\\s,;]*)'`),
  },
  {
    name: 'tell the translator nothing about what kind of notice it is translating',
    expect: 'the app translates a ferry notice with the ferry templates, and the scraper stores the same text',
    apply: h => h.replace('bestEffortTranslation(d.messageTr, disNames(d), lang, d.mode)', 'bestEffortTranslation(d.messageTr, disNames(d), lang)'),
  },
  {
    name: 'forget the electricity distributor behind a power cut',
    expect: 'a covered alert is translated into each language, not handed over in English',
    apply: h => h.replace(String.raw`/elektrik\s+dağıtım\s+kurumu\s+kaynaklı`, String.raw`/elektrik\s+dağıtımX\s+kurumu\s+kaynaklı`),
  },
  // ---- the app's own place search ----
  {
    name: 'ask the network for a typed destination without asking the offline file first',
    expect: 'the geocoder asks the offline file first and the network only to top up a thin answer',
    apply: h => h.replace('  const local = gazFind(q, 8);', '  const local = [];'),
  },
  {
    name: 'look places up online even when the user has turned that off',
    expect: 'turning online lookup off stops the network lookup, and is a switch in Settings in every language',
    apply: h => h.replace("  if(typeof onlineSearchPref !== 'undefined' && !onlineSearchPref) return [];", ''),
  },
  {
    name: 'rank a whole-name match below a longer name that starts with it',
    expect: 'the whole name outranks a longer name that merely starts with it',
    apply: h => h.replace('const GAZ_EXACT = 1000, GAZ_PREFIX_LO = 500,', 'const GAZ_EXACT = 100, GAZ_PREFIX_LO = 500,'),
  },
  {
    name: 'stop treating a type word on its own as "the nearest of those"',
    expect: 'a type word alone means "the nearest of those", in every language',
    apply: h => h.replace('    if (allType && T === 1 && tTypes[0][ti]) { consider(i, GAZ_TYPE, true); continue; }',
                          '    if (false && allType && T === 1 && tTypes[0][ti]) { consider(i, GAZ_TYPE, true); continue; }'),
  },
  {
    name: 'answer a district name with everything in that district',
    expect: 'a district is found by its name and comes before the streets and shops that carry it',
    apply: h => h.replace('    if (!ok || (nameWords === 0 && !typeUsed)) continue;', '    if (!ok) continue;'),
  },
  {
    name: 'hide a found place just for being near a stop in the planner',
    expect: 'the planner no longer hides a result just for being near a stop',
    apply: h => h.replace('    (foldQ(g.name).startsWith(foldQ(l.name)) && metersBetween([g.lat,g.lng],[l.lat,l.lng])<200)));',
                          '    metersBetween([g.lat,g.lng],[l.lat,l.lng])<200));'),
  },
  {
    name: 'run the typo pass even when a place already matches the name in full',
    expect: 'a query that already has a real match by name does not go looking for typos',
    apply: h => h.replace('if (top.length < 3 && !goodName && F.length >= 4 && !opt.noFuzzy) {', 'if (top.length < 3 && F.length >= 4 && !opt.noFuzzy) {'),
  },
  {
    name: 'let the letter-mask filter pass every word, so each typo scans the whole vocabulary with an edit distance',
    expect: 'the letter-mask filter never rules out a word that really is within the edit limit',
    apply: h => h.replace('return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; }', 'return 0; }'),
  },
  {
    name: 'never join the words of a name to match a long word typed without spaces',
    expect: 'a name typed as one word is found, and ranks as the whole name when it is exactly that',
    apply: h => h.replace('if (!exactName && T === 1 && toks[0].length >= 6) {', 'if (false) {'),
  },
  {
    name: 'ask the public geocoder as well even when the file found the place',
    expect: 'the network is asked about a place only when the file found next to nothing, or when the query has a number',
    apply: h => h.replace('function gazThin(n, q) { return n < 2 || /\\d/.test(q); }', 'function gazThin(n, q) { return true; }'),
  },
  // ---- V4.0: names above the lines, fewer places, the new icon ----
  {
    name: 'put the names back under the metro lines, where a line hides the street or place beneath it',
    expect: 'the names are drawn above the metro lines and below the markers, and let every click through',
    apply: h => h.replace('map.createPane(VEC_LABEL_PANE).style.zIndex = 450;', 'map.createPane(VEC_LABEL_PANE).style.zIndex = 350;'),
  },
  {
    name: 'let the names pane swallow clicks meant for the lines and stations',
    expect: 'the names are drawn above the metro lines and below the markers, and let every click through',
    apply: h => h.replace("map.getPane(VEC_LABEL_PANE).style.pointerEvents = 'none';", ''),
  },
  {
    name: 'draw names in the lower map as well, so a name is hidden by a line again',
    expect: 'the names are drawn above the metro lines and below the markers, and let every click through',
    apply: h => h.replace("style: vecStyle(tone, lang, VEC_GLYPHS_ABS, 'base')", 'style: vecStyle(tone, lang, VEC_GLYPHS_ABS)'),
  },
  {
    name: 'draw every café on the map again',
    expect: 'the map names the places you asked for (visitors, worship, hospitals, police) and not the shops, food or hotels',
    apply: h => h.replace('hospital: [16, 15, 2], police: [16, 16, 0]', 'hospital: [16, 15, 2], police: [16, 16, 0], cafe: [17, 17, 0]'),
  },
  {
    name: 'point the browser tab at an icon that does not exist',
    expect: 'the page links the PNG icons, not the old inline picture, and the Apple icon is the right size',
    apply: h => h.replace('href="assets/favicon-32.png">', 'href="assets/favicon-33.png">'),
  },
  {
    name: 'point the top-bar mark at a picture that does not exist',
    expect: 'the mark inside the app (top bar and welcome dialog) is the new icon, not the old drawn "M"',
    apply: h => h.replace('<h1><img class="logo" src="assets/logo-96.png"', '<h1><img class="logo" src="assets/logo-69.png"'),
  },
  {
    name: 'tell chat apps the share card is a different size from the one that ships',
    expect: 'the preview card shown when the link is shared is 1200 x 630, matches the page\'s tags, and carries the new icon',
    apply: h => h.replace('og:image:width" content="1200"', 'og:image:width" content="1100"'),
  },
  // ---- V4.1: the loading screen ----
  {
    name: 'take away the CSS fallback that removes the loading screen after 12 s, so a stuck script leaves it over the app for good',
    expect: 'the loading screen can never be left covering the app: it sits above everything, fades out, and removes itself in CSS after 12 s',
    apply: h => h.replace('animation:bsGone .01s linear 12s forwards;', ''),
  },
  {
    name: 'put the loading screen under the map controls',
    expect: 'the loading screen can never be left covering the app: it sits above everything, fades out, and removes itself in CSS after 12 s',
    apply: h => h.replace('#bootSplash{position:fixed;inset:0;z-index:99999;', '#bootSplash{position:fixed;inset:0;z-index:5;'),
  },
  {
    name: 'let the faded-out loading screen keep catching touches',
    expect: 'the loading screen can never be left covering the app: it sits above everything, fades out, and removes itself in CSS after 12 s',
    apply: h => h.replace('#bootSplash.done{opacity:0;pointer-events:none;}', '#bootSplash.done{opacity:0;}'),
  },
  {
    name: 'start the loading screen on black again, a different colour from the one the phone shows before the page paints',
    expect: 'the colour the phone shows first (manifest) is the colour the page starts with, so nothing flashes between them',
    apply: h => h.replace('#bootSplash{position:fixed;inset:0;z-index:99999;background:#0E2A3F;', '#bootSplash{position:fixed;inset:0;z-index:99999;background:#000000;'),
  },
  {
    name: 'let the loading screen wait up to a minute for a map that never answers',
    expect: 'the script that does this is in the page the user receives',
    apply: h => h.replace('setTimeout(dismiss, 6000);', 'setTimeout(dismiss, 60000);'),
  },
  {
    name: 'drop the minimum time on the loading screen, so it flashes by on a fast connection',
    expect: 'the script that does this is in the page the user receives',
    apply: h => h.replace('Math.max(0, 700 - ', 'Math.max(0, 0 - '),
  },
  {
    name: 'stop preloading the loading screen\'s pictures, so it paints empty before they arrive',
    expect: 'the loading screen is the first thing in the page, is announced as a status, and its pictures are preloaded',
    apply: h => h.replace('<link rel="preload" as="image" href="assets/splash-bg.jpg">', ''),
  },
  {
    name: 'stop announcing the loading screen to a screen reader',
    expect: 'the loading screen is the first thing in the page, is announced as a status, and its pictures are preloaded',
    apply: h => h.replace('<div id="bootSplash" role="status" aria-label="Loading"', '<div id="bootSplash" aria-label="Loading"'),
  },
  // ---- V4.2: four bottom buttons, the back button, the warning bubble, buses, rotation ----
  {
    name: 'bring the Weather button back to the phone\'s bottom bar',
    expect: 'the phone has four bottom buttons - Map, Friends, Layers, Alerts',
    apply: h => h.replace("['layers','mLayers'], ['alerts','mAlerts'] ];", "['layers','mLayers'], ['weather','mWeather'], ['alerts','mAlerts'] ];"),
  },
  {
    name: 'put the weather card back in a sheet that no longer exists',
    expect: 'the weather card goes in the Layers sheet with the tab strip that selects it, and the layers card steps aside on every screen',
    apply: h => h.replace("if(el.id==='cardPlanner') mSheets.planner.appendChild(el);", "if(el.id==='cardPlanner') mSheets.planner.appendChild(el);\n    else if(el.id==='cardWeather') mSheets.weather.appendChild(el);"),
  },
  {
    name: 'let the warning sign open nothing but the old hover tooltip',
    expect: 'every way to open a warning pins the bubble, and a screen with no hover is not given a hover tooltip that vanishes',
    apply: h => h.replace("mk.on('click', ()=>{ mk.closeTooltip(); pinDisr(d, p, isz/2 + 4); openDisruption(d); });", "mk.on('click', ()=> openDisruption(d));"),
  },
  {
    name: 'give a phone a hover tooltip',
    expect: 'every way to open a warning pins the bubble, and a screen with no hover is not given a hover tooltip that vanishes',
    apply: h => h.replace("const CAN_HOVER = matchMedia('(hover:hover)').matches;", "const CAN_HOVER = true;"),
  },
  {
    name: 'close the bubble only on clicks that reach the page, so the zoom buttons leave it open',
    expect: 'it stays through a drag and a fly (neither is a click) and goes on the next press, a click anywhere, or Escape',
    apply: h => h.replace("document.addEventListener('click', unpinDisr, true);", "document.addEventListener('click', unpinDisr, false);"),
  },
  {
    name: 'make the bubble close itself like a hover tooltip',
    expect: 'pressing a warning sign opens a bubble that is its own layer on the map, holding the notice and the way to close it',
    apply: h => h.replace("pinnedDisr = L.tooltip({ permanent:true,", "pinnedDisr = L.tooltip({ permanent:false,"),
  },
  {
    name: 'leave the bubble up when the person switches to another scope',
    expect: 'the bubble is cleared when the scope changes or the notices are refreshed, and its text exists in all four languages',
    apply: h => h.replace('unpinDisr();                // an open warning bubble belongs to the scope it was opened on', ''),
  },
  {
    name: 'forget which sheet a panel came from, so back from the panel goes straight to the map',
    expect: 'the user\'s own example: from a line\'s panel opened out of the Layers sheet, back is the Layers sheet and back again is the map',
    apply: h => h.replace("if(l.id !== 'sheet' && goneSheet) e.returnTo = goneSheet;", ''),
  },
  {
    name: 'let back press close nothing',
    expect: 'back closes the newest layer only: a station panel over Settings goes first, Settings second',
    apply: h => h.replace('NAV.depth--; navCloseEntry(last); }', 'NAV.depth--; }'),
  },
  {
    name: 'leave the history entry of a panel behind when it is closed with its own button',
    expect: 'opening something puts one entry in the history, and closing it with its own button takes the entry away again',
    apply: h => h.replace('history.go(delta);', ''),
  },
  {
    name: 'treat an entry from an earlier visit as a press to close something',
    expect: 'entries left by an earlier visit are stepped over, and a forward press is undone, instead of closing something',
    apply: h => h.replace('if(st.d > NAV.depth){ history.back(); return; }', ''),
  },
  {
    name: 'let back change the map\'s scope no further than the sheet it was chosen in',
    expect: 'switching scope inside the Layers sheet is a step: back returns to the scope you came from, then closes the sheet',
    apply: h => h.replace('try{ setTab(e.from); }finally', 'try{ void 0; }finally'),
  },
  {
    name: 'react to any popstate, so a link to #something closes the panel that is open',
    expect: 'a \\#link (a popstate that carries no state of ours) leaves everything open',
    apply: h => h.replace('if(!st || !st.irnNav) return;', ''),
  },
  {
    name: "draw both directions on the very same line again",
    expect: "both directions are drawn: an edge under each, then the two coloured lines, never one line over the other",
    apply: h => h.replace('P: busOffset(base, off), col:', 'P: base, col:'),
  },
  {
    name: "dash the return line, as it was when it hid the going line",
    expect: "both directions are drawn: an edge under each, then the two coloured lines, never one line over the other",
    apply: h => h.replace("{ color:r.col, weight:w, opacity:r.dim ? 0.3 : 0.98, lineCap:'round', lineJoin:'round' }", "{ color:r.col, weight:w, opacity:r.dim ? 0.3 : 0.98, lineCap:'round', lineJoin:'round', dashArray:r.di ? '9,6' : null }"),
  },
  {
    name: "put each direction on the LEFT of its travel",
    expect: "each direction is shifted to the RIGHT of its own travel, so the two directions of one street end up on opposite sides",
    apply: h => h.replace('N.push([-dy / l, dx / l]);', 'N.push([dy / l, -dx / l]);'),
  },
  {
    name: "point the arrowheads backwards",
    expect: "arrowheads point the way the bus goes, are spaced evenly, and are only made where they will be seen",
    apply: h => h.replace('out.push([L.point(cx + hx * alen * 0.6, cy + hy * alen * 0.6),', 'out.push([L.point(cx - hx * alen * 0.6, cy - hy * alen * 0.6),'),
  },
  {
    name: "make arrowheads for stretches nobody can see",
    expect: "arrowheads point the way the bus goes, are spaced evenly, and are only made where they will be seen",
    apply: h => h.replace('if(!out_ && cx >= vb.min.x && cx <= vb.max.x && cy >= vb.min.y && cy <= vb.max.y){', 'if(true){'),
  },
  {
    name: "draw arrowheads at city scale",
    expect: "zoomed out, only where each direction starts and ends is marked; zoomed in, every stop and the arrowheads",
    apply: h => h.replace('if(z >= 12) rows.forEach(r => {', 'if(z >= 5) rows.forEach(r => {'),
  },
  {
    name: "mark every stop on a whole-city view",
    expect: "zoomed out, only where each direction starts and ends is marked; zoomed in, every stop and the arrowheads",
    apply: h => h.replace('if(z < 12 && !end) return;', ''),
  },
  {
    name: "rebuild the two lines on every pan",
    expect: "the route is redrawn when the zoom changes (the gap between the lines is a number of screen pixels) and only the near arrowheads are redrawn when it moves",
    apply: h => h.replace('if(busDraw.key !== key){', 'if(true){'),
  },
  {
    name: "never fade the direction that was not chosen",
    expect: "showing one direction fades the other, drops its arrows and stops, and says so in the control",
    apply: h => h.replace("r.dim = view !== 'both' && view !== r.di;", 'r.dim = false;'),
  },
  {
    name: "offer a direction control for a one-way route",
    expect: "showing one direction fades the other, drops its arrows and stops, and says so in the control",
    apply: h => h.replace("if(!dirs || dirs.length < 2) return '';", "if(!dirs) return '';"),
  },
  {
    name: "let a search match a setting that has only SOME of the words typed",
    expect: "several words must all be present, and nothing found says so",
    apply: h => h.replace('return words.every(w => text.includes(w)); })();', 'return words.some(w => text.includes(w)); })();'),
  },
  {
    name: "leave sections as the search left them when it is cleared",
    expect: "clearing the search puts every section back as it was (open ones open, closed ones closed)",
    apply: h => h.replace('if(!on && before){ secs.forEach((d, i) => { d.open = before[i]; }); before = null; }', ''),
  },
  {
    name: "remember sections that a search opened",
    expect: "a section left open or closed stays that way, but a search opening sections is not remembered",
    apply: h => h.replace("if(panel.classList.contains('sp-searching')) return; try{", 'try{'),
  },
  {
    name: "search without folding capitals and the Turkish dotted I",
    expect: "typing finds a setting by what it says, opens the section it is in, and hides everything else",
    apply: h => h.replace('const q = foldQ(inp.value.trim()), on', 'const q = inp.value.trim(), on'),
  },
  {
    name: "keep what was typed in the search box when Settings is opened again",
    expect: "opening Settings again starts with an empty search box, and the reset is called from there",
    apply: h => h.replace('  spReset();     // 02a-settings-ui.js: start with nothing typed in the search box', ''),
  },
  {
    name: "put a full-screen blur behind the settings sheet on a phone",
    expect: "the sheet is light on a phone: no full-screen blur behind it, and a scroll in it does not scroll the map",
    apply: h => h.replace('body.mobile .settings-overlay{backdrop-filter:none;', 'body.mobile .settings-overlay{'),
  },
  {
    name: "lose the step-free switch in the move",
    expect: "no setting was lost in the move: every control the app looks for is there once, and inside a section",
    apply: h => h.replace('id="swStepFree"', 'id="swStepFree2"'),
  },
  {
    name: "open every section at the start",
    expect: "settings are eight sections, in this order, with Appearance open to begin with",
    apply: h => h.replace('<details class="sp-sec" data-sec="journey">', '<details class="sp-sec" data-sec="journey" open>'),
  },
  {
    name: "redraw every panel in the new language before the language button has been drawn",
    expect: "a press on a setting lights its button at once and does the heavy part (the other base map, every panel in the new language) after the browser has painted",
    apply: h => h.replace('later ? afterPaint(relocalise) : relocalise();', 'relocalise();'),
  },
  {
    name: "swap the base map before the theme button has been drawn",
    expect: "a press on a setting lights its button at once and does the heavy part (the other base map, every panel in the new language) after the browser has painted",
    apply: h => h.replace('applyTheme(b.dataset.theme, true, true)', 'applyTheme(b.dataset.theme, true)'),
  },
  {
    name: "wait for a frame that never comes (a hidden tab) before doing the work",
    expect: "afterPaint runs its work once, after a frame, and still runs it if no frame is ever produced",
    apply: h => h.replace('requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 150);', 'requestAnimationFrame(() => setTimeout(go, 0));'),
  },
  {
    name: "make controls wait to see whether a second tap is coming",
    expect: "controls answer a press at once: no double-tap-zoom wait on buttons, switches and the section headers",
    apply: h => h.replace('button,summary,select,.switch,.seg{touch-action:manipulation;}', ''),
  },
  {
    name: "turn the screen the wrong way when going from screen pixels to layer pixels",
    expect: "screen and layer pixels convert both ways at every angle, with the map panned",
    apply: h => h.replace("return turn(L.point(point).subtract(this._getMapPanePos()).subtract(c), -a).add(c);", "return turn(L.point(point).subtract(this._getMapPanePos()).subtract(c), a).add(c);"),
  },
  {
    name: "leave the pane's pan unturned when the map turns, so the middle of the screen drifts",
    expect: "the pan of the map pane turns with the map, so the middle of the screen does not drift",
    apply: h => h.replace("if(this._loaded && (pos.x || pos.y)) L.DomUtil.setPosition(this._mapPane, turn(pos, a - was));", ""),
  },
  {
    name: "work out the pixel origin as if the pane's pan were not turned",
    expect: "after a move the new centre is in the middle of the screen, at any angle and pan",
    apply: h => h.replace("._add(turn(this._getMapPanePos(), -a))._round();", "._add(this._getMapPanePos())._round();"),
  },
  {
    name: "load tiles for an upright screen while the map is turned",
    expect: "the box of tiles to load holds the whole turned screen, and swaps its sides at a right angle",
    apply: h => h.replace("return L.bounds(corners);", "return mapOrig.getPixelBounds.call(this, center, zoom);"),
  },
  {
    name: "fit bounds as if the screen were not turned",
    expect: "fitting bounds into a turned screen measures them as the turned screen sees them",
    apply: h => h.replace("const a = this._irnTheta; if(!a) return mapOrig.getBoundsZoom.call(this, bounds, inside, padding);", "const a = this._irnTheta; return mapOrig.getBoundsZoom.call(this, bounds, inside, padding);"),
  },
  {
    name: "make the canvases too small to hold a turned screen",
    expect: "the line and station canvases are one square that holds the screen at EVERY angle, so turning never redraws them",
    apply: h => h.replace("side = Math.ceil(Math.hypot(size.x, size.y) + 0.4 * Math.max(size.x, size.y))", "side = Math.ceil(Math.hypot(size.x, size.y) * 0.6)"),
  },
  {
    name: "move a canvas when nothing has moved",
    expect: "a canvas that is not moved or zoomed stays exactly where it is (the transform offset is its own top-left)",
    apply: h => h.replace("const scale = map.getZoomScale(zoom, this._zoom), half = this._bounds.getSize().multiplyBy(0.5);", "const scale = map.getZoomScale(zoom, this._zoom), half = map.getSize().multiplyBy(0.5 + this.options.padding);"),
  },
  {
    name: "put a pane made later outside the rotor, so it does not turn",
    expect: "everything Leaflet draws sits under a rotor that is turned about the middle of the screen, and a pane made later goes under it too",
    apply: h => h.replace("if(this._irnRotor && !container && name !== 'mapPane') container = this._irnRotor;", ""),
  },
  {
    name: "tell markers to turn back the wrong way",
    expect: "everything Leaflet draws sits under a rotor that is turned about the middle of the screen, and a pane made later goes under it too",
    apply: h => h.replace("rotor.style.setProperty('--irn-up', (-this._irnTheta) + 'rad');", "rotor.style.setProperty('--irn-up', (this._irnTheta) + 'rad');"),
  },
  {
    name: "turn a marker back about its corner instead of the place it points at",
    expect: "markers, tooltips and popups turn back about the place they point at, by one CSS variable, so a turn costs one write",
    apply: h => h.replace("upright(icon, -(parseFloat(icon.style.marginLeft) || 0), -(parseFloat(icon.style.marginTop) || 0));", "upright(icon, 0, 0);"),
  },
  {
    name: "turn a tooltip back about its corner instead of the place it points at",
    expect: "markers, tooltips and popups turn back about the place they point at, by one CSS variable, so a turn costs one write",
    apply: h => h.replace("upright(this._container, pos.x - at.x, pos.y - at.y);", "upright(this._container, 0, 0);"),
  },
  {
    name: "give MapLibre the angle with the wrong sign",
    expect: "the base map is told the angle (MapLibre turns the other way round) and its box is centred on the screen and turned back to upright",
    apply: h => h.replace("gl.transform.bearing = bearingOf(this._map); },", "gl.transform.bearing = -bearingOf(this._map); },"),
  },
  {
    name: "leave the base map's box turned with the map instead of turning it back",
    expect: "the base map is told the angle (MapLibre turns the other way round) and its box is centred on the screen and turned back to upright",
    apply: h => h.replace("rotate(' + (-this._map._irnTheta) + 'rad) scale('", "rotate(' + (this._map._irnTheta) + 'rad) scale('"),
  },
  {
    name: "let any wobble of two fingers turn the map",
    expect: "two fingers: a wobble of a few degrees does not turn the map, but zoom and the place under the fingers still follow",
    apply: h => h.replace("const TURN_START_DEG = 7;", "const TURN_START_DEG = 0.01;"),
  },
  {
    name: "put the place under the fingers back without allowing for the angle",
    expect: "two fingers: a clear twist turns the map from the end of the wobble (no jump), and the place under the fingers stays under them",
    apply: h => h.replace("MAP_TURN.turn(mid.subtract(c), -a)", "mid.subtract(c)"),
  },
  {
    name: "let the twist jump when the angle wraps past the half-turn",
    expect: "two fingers: a wobble that happens to straddle the half-turn is still a wobble",
    apply: h => h.replace("if(d > Math.PI) d -= 2 * Math.PI; else if(d < -Math.PI) d += 2 * Math.PI;", ""),
  },
  {
    name: "turn the map with two fingers although the person switched turning off",
    expect: "two fingers do not turn the map when the person has switched turning off, but still zoom it",
    apply: h => h.replace("if(map.options.irnTurn && turnAllowed(map)){", "if(map.options.irnTurn){"),
  },
  {
    name: "take a plain left-button drag from Leaflet",
    expect: "mouse: right-drag (or Ctrl + drag) sideways turns the map, a plain drag is left to Leaflet",
    apply: h => h.replace("(e.button === 2 || (e.button === 0 && e.ctrlKey))", "(e.button === 2 || e.button === 0)"),
  },
  {
    name: "turn on any wheel, not only Shift + wheel",
    expect: "wheel: Shift + wheel turns the map and is kept from zooming it; a plain wheel is left alone",
    apply: h => h.replace("if(!e.shiftKey || !turnAllowed(map)) return;", "if(!turnAllowed(map)) return;"),
  },
  {
    name: "turn on Shift + arrow with the other modifiers, or without Shift",
    expect: "keys: Shift + left/right turn by 15 degrees and are kept from panning Leaflet three times as far; other keys are left alone",
    apply: h => h.replace("if(!turnAllowed(map) || !e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;", "if(!turnAllowed(map) || e.altKey || e.ctrlKey || e.metaKey) return;"),
  },
  {
    name: "turn the long way round",
    expect: "turning the short way round: 350 to 10 is 20 degrees, not 340; and within 5 degrees of north the map settles onto it",
    apply: h => h.replace("diff = ((deg - from + 540) % 360) - 180;", "diff = deg - from;"),
  },
  {
    name: "leave Leaflet's own two-finger zoom on beside ours",
    expect: "the page makes a map that can be turned (unless the person switched it off), by our own two-finger handler, with a compass",
    apply: h => h.replace("touchZoom:!TURNABLE && L.Browser.touch", "touchZoom:L.Browser.touch"),
  },
  // ---- how old the rail and ferry notices are ----
  {
    name: 'never call the notices out of date, however long since the page was read',
    expect: '"may be out of date" starts at eight hours, not before',
    apply: h => h.replace('const ANN_STALE_MIN = 8 * 60;', 'const ANN_STALE_MIN = 8 * 60 * 1000;'),
  },
  {
    name: 'let the age go negative when the device clock is behind the file',
    expect: 'the age is whole minutes, never negative, and unknown when there is nothing to go on',
    apply: h => h.replace('const mins = Math.max(0, Math.round((nowMs - checkedMs) / 60000));', 'const mins = Math.round((nowMs - checkedMs) / 60000);'),
  },
  {
    name: 'fetch the notices once at start and never again, so a tab left open keeps an age that only grows',
    expect: 'the page fetches the status with the notices, and keeps fetching while the tab is in use',
    apply: h => h.replace('if(HAS.disruptions) setInterval(() => { if(!document.hidden) loadLiveDisruptions(); }, 10 * 60 * 1000);', ''),
  },
  {
    name: 'grey every announcement when the feed is stale, the live bus group and the opening cards included',
    expect: 'a stale feed shows a warning and greys the rail and ferry rows, but not the bus group or the opening cards',
    apply: h => h.replace('.ann-body.ann-stale > .ann-item[data-id]{opacity:', '.ann-body.ann-stale .ann-item{opacity:'),
  },
  // ---- the vector map ----
  {
    name: 'draw every name with no outline, so a street name vanishes into the road beneath it',
    expect: 'every name has a halo and enough contrast to read, by night and by day',
    apply: h => h.replace("'text-halo-width': hw == null ? 1.7 : hw,", "'text-halo-width': 0,"),
  },
  {
    name: 'keep neighbourhood names the same size however far you zoom in',
    expect: 'names grow as you zoom in',
    apply: h => h.replace("[[11.5, 11], [13, 12.5], [15, 15], [17, 19], [19, 24]]", "[[11.5, 11], [19, 11]]"),
  },
  {
    name: 'show English names to everyone, whatever language the app is in',
    expect: 'names follow the interface language, falling back to the local name',
    apply: h => h.replace("return lang === 'en' ? ['coalesce', ['get', 'name_en']", "return true ? ['coalesce', ['get', 'name_en']"),
  },
  {
    name: 'leave a map that cannot load its tiles blank instead of switching to the raster map',
    expect: 'a device that cannot draw it, or a tile service that cannot be reached, gets the raster map',
    apply: h => h.replace("if (!ready && errors > 0 && self._map && typeof vecFallback === 'function') vecFallback(self._key);", "if (!ready && false && self._map && typeof vecFallback === 'function') vecFallback(self._key);"),
  },
  {
    name: 'save an area for offline use at a raster address when the vector map is showing',
    expect: '"save this area" asks for the tile the vector map will really ask for, once',
    apply: h => h.replace('    if(lyr && lyr._glMap) return offVectorURL(z,x,y);', ''),
  },
  {
    name: 'save offline tiles six at a time from a service that allows four',
    expect: '"save this area" asks for the tile the vector map will really ask for, once',
    apply: h => h.replace('  const CONC = vec ? 4 : 6;', '  const CONC = 6;'),
  },
  /* ---- the Android app (src/00a-play-build.js): no Claude layer, drawn cards ---- */
  {
    name: 'the Android app reads the Anthropic key again',
    expect: 'play build: the Android app never reads the Anthropic key',
    apply: h => h.replace('function aiKey(){ if(PLAY_APP) return "";', 'function aiKey(){'),
  },
  {
    name: 'the Android app shows an operator\'s card picture again',
    expect: 'play build: the Android app shows the drawn card',
    apply: h => h.replace('return PLAY_APP ? null : ((CARD_IMG', 'return ((CARD_IMG'),
  },
  {
    name: 'the card credit reads the pictures around the Android gate',
    expect: 'play build: the Android app shows the drawn card',
    apply: h => h.replace('const ci=cardPicture(fareCard);', 'const ci=((CARD_IMG.cities||{})[CITY_ID]||{})[fareCard];'),
  },
  {
    name: 'the Android shell\'s referrer is no longer recognised',
    expect: 'play build: a page opened by the Android shell is recognised',
    apply: h => h.replace('/^android-app:\\/\\//i.test(document.referrer || \'\') || ', ''),
  },
  {
    name: 'the ?src=play marker is no longer recognised',
    expect: 'play build: a page opened by the Android shell is recognised',
    apply: h => h.replace('/[?&]src=play(?:&|$)/', '/[?&]src=never(?:&|$)/'),
  },
  {
    name: 'a page opened by the Android shell is not tagged play-app',
    expect: 'play build: a page opened by the Android shell is recognised',
    apply: h => h.replace('document.documentElement.classList.add(\'play-app\')', 'document.documentElement.classList.add(\'play-appx\')'),
  },
  {
    name: 'the window forgets it was opened from the Android app',
    expect: 'play build: the window remembers it',
    apply: h => h.replace('else on = sessionStorage.getItem(\'irn_play\') === \'1\';', ''),
  },
  {
    name: 'the key box shows in the Android app',
    expect: 'play build: the Android app has no box for the key',
    apply: h => h.replace('.play-app #aiKeyRow{display:none !important;}', '.play-app #aiKeyRowX{display:none !important;}'),
  },
  /* ---- V4.5: Boats tab, Map button, line glow, search list, day map, name, back to the default map ---- */
  {
    name: 'two boat lines are drawn on top of each other',
    expect: 'boats: two lines on the same stretch of water run side by side',
    apply: h => h.replace('const rank = users.indexOf(li), d = (rank - (users.length - 1) / 2) * gap;', 'const rank = 0, d = 0;'),
  },
  {
    name: 'a boat lane changes side with the direction of sailing',
    expect: 'boats: two lines on the same stretch of water run side by side',
    apply: h => h.replace('if (!fwd) { dx = -dx; dy = -dy; }', ''),
  },
  {
    name: 'a boat line docks beside its pier',
    expect: 'boats: three lines take three lanes in a fixed order',
    apply: h => h.replace('out.push({ x: pts[i].x + (p[0] + q[0]) / 2 * k, y: pts[i].y + (p[1] + q[1]) / 2 * k });', 'out.push({ x: pts[i].x + (p[0] + q[0]) / 2, y: pts[i].y + (p[1] + q[1]) / 2 });'),
  },
  {
    name: 'the Boats view draws no boats',
    expect: 'boats: the colours can be told apart, the tab exists on every screen',
    apply: h => h.replace('boatLayer.addTo(map); renderBoats(); renderBoatList();', 'renderBoatList();'),
  },
  {
    name: 'the Map button opens the Türkiye picker from anywhere',
    expect: 'map button: anywhere else it brings back the default map',
    apply: h => h.replace("if(mapIsDefault()){ openProvincePicker({ reason: 'map' }); return; }", "if(true){ openProvincePicker({ reason: 'map' }); return; }"),
  },
  {
    name: 'an open station counts as the default map',
    expect: 'map button: anywhere else it brings back the default map',
    apply: h => h.replace(" && !shown('stn') && !shown('linp');", ';'),
  },
  {
    name: 'the Map button leaves the Vision view as it is',
    expect: 'map button: anywhere else it brings back the default map',
    apply: h => h.replace("  if(typeof closeAllPanels==='function') closeAllPanels();\n  if(currentTab!=='active') setTab('active');", "  if(typeof closeAllPanels==='function') closeAllPanels();").replace("  if(typeof closeAllPanels==='function') closeAllPanels();\r\n  if(currentTab!=='active') setTab('active');", "  if(typeof closeAllPanels==='function') closeAllPanels();"),
  },
  {
    name: 'an opened line leaves the other lines at full strength',
    expect: 'line glow: opening a line gives it a halo',
    apply: h => h.replace('const LINE_GLOW_DIM = 0.3;', 'const LINE_GLOW_DIM = 1;'),
  },
  {
    name: 'the halo is drawn over the line and its stations',
    expect: 'line glow: opening a line gives it a halo',
    apply: h => h.replace('if(pl.bringToBack) pl.bringToBack();', ''),
  },
  {
    name: 'closing a line panel leaves the map dimmed',
    expect: 'line glow: opening a line gives it a halo',
    apply: h => h.replace('linePolys.forEach(o => { if(!o.glow) o.pl.setStyle({ opacity: o.baseOp }); });', ''),
  },
  {
    name: 'opening a line does not light it',
    expect: 'line glow: opening a line gives it a halo',
    apply: h => h.replace("if(typeof setLineGlow === 'function') setLineGlow(line);", ''),
  },
  {
    name: 'the suggestion list is a fixed dark box again',
    expect: 'search list: its ground follows the theme',
    apply: h => h.replace('z-index:30;background-color:var(--obsidian);color:var(--text);', 'z-index:30;background:rgba(10,14,22,.97);'),
  },
  {
    name: 'the day map is near-white again',
    expect: 'day map: a warm parchment',
    apply: h => h.replace('ground: [234, 227, 213],', 'ground: [243, 240, 233],').replace('land:  { c: [234, 227, 213]', 'land:  { c: [243, 240, 233]'),
  },
  {
    name: 'day streets are pure white again',
    expect: 'day map: a warm parchment',
    apply: h => h.replace('road: day ? [248, 244, 235] : P.roadGrey', 'road: day ? [255, 255, 255] : P.roadGrey'),
  },
  {
    name: 'the old name is back in the page title',
    expect: 'name: the app is TurkMaps',
    apply: h => h.replace('<title>TurkMaps', '<title>RAY-NET'),
  },
  {
    name: 'back walks through every view visited instead of going to the default map',
    expect: 'going back to the default view by hand is the undo itself',
    apply: h => h.replace("else if(i < 0) NAV.stack.push({ id:'scope', from:'active' });", "else NAV.stack.push({ id:'scope', from:prev });"),
  },
  {
    name: 'a view chosen with no sheet open is not a step (back leaves the app)',
    expect: 'on a phone, back from any view other than the default map goes to the default map',
    apply: h => h.replace("const alive = e.id === 'scope' ? (!!NAV.tab && NAV.tab !== 'active') : now.has(e.id);", "const alive = e.id === 'scope' ? false : now.has(e.id);"),
  },
  /* ---- V4.5: live buses (the real positions İzmir publishes) ---- */
  {
    name: 'a lost bus (0,0) or a position outside the city is drawn',
    expect: 'live buses: only real positions inside the city are kept',
    apply: h => h.replace('if(!(lat >= box[0] && lat <= box[2] && lng >= box[1] && lng <= box[3])) continue;', ''),
  },
  {
    name: 'the latitude and the longitude of a live bus are swapped',
    expect: 'live buses: only real positions inside the city are kept',
    apply: h => h.replace('const lat = liveBusNum(r.KoorX), lng = liveBusNum(r.KoorY);', 'const lat = liveBusNum(r.KoorY), lng = liveBusNum(r.KoorX);'),
  },
  {
    name: 'a refusal from the live service is read as "no buses on the line"',
    expect: 'live buses: only real positions inside the city are kept',
    apply: h => h.replace('if(!json || json.HataVarMi || !Array.isArray(json.HatOtobusKonumlari)) return null;', 'if(!json || !Array.isArray(json.HatOtobusKonumlari)) return [];'),
  },
  {
    name: 'a bus listed at several places is drawn at one of them unseen',
    expect: 'live buses: a bus listed at several places is drawn only where it is seen to move',
    apply: h => h.replace('if(places.size === 1){', 'if(places.size >= 1){'),
  },
  {
    name: 'a bus stays drawn at a record that is no longer the one that moves',
    expect: 'live buses: a bus listed at several places is drawn only where it is seen to move',
    apply: h => h.replace('else if(!fresh.length && prev.cur && keys.has(prev.cur.k)) cur = prev.cur;', 'else if(prev.cur) cur = prev.cur;'),
  },
  {
    name: 'a frozen record looks as live as a moving bus',
    expect: 'live buses: a bus that has not changed place for two minutes is marked as standing',
    apply: h => h.replace('return now - (b.moved == null ? b.first : b.moved) >= LIVE_BUS_STILL; }', 'return false; }'),
  },
  {
    name: 'an unchanged position counts as a move',
    expect: 'live buses: a bus that has not changed place for two minutes is marked as standing',
    apply: h => h.replace('const moved = !prev ? null : !prev.keys.has(k) ? now : (prev.cur && prev.cur.k === k ? prev.cur.moved : null);', 'const moved = !prev ? null : now;'),
  },
  {
    name: 'a city with no live source is asked at İzmir\'s address',
    expect: 'live buses: only a city that publishes positions is asked',
    apply: h => h.replace('return s && s.ref.test(String(ref)) ? s.base + encodeURIComponent(String(ref)) : null;', 'return LIVE_BUS_SOURCES.izmir.base + ref;'),
  },
  {
    name: 'the live service is asked while the page is hidden',
    expect: 'live buses: nothing is asked while the page is hidden or offline',
    apply: h => h.replace('if(document.hidden){ liveBusAgain(LIVE_BUS_EVERY); return; }', ''),
  },
  {
    name: 'the live service is asked with no connection',
    expect: 'live buses: nothing is asked while the page is hidden or offline',
    apply: h => h.replace("if(navigator.onLine === false){ me.status = 'offline'; liveBusShow(); liveBusAgain(LIVE_BUS_EVERY); return; }", ''),
  },
  {
    name: 'the live service is still asked after the bus view is left',
    expect: 'live buses: nothing is asked while the page is hidden or offline',
    apply: h => h.replace("if(currentTab !== 'bus'){ liveBusStop(); return; }", ''),
  },
  {
    name: 'refusals do not slow the asking of the live service',
    expect: 'live buses: refusals slow the asking down',
    apply: h => h.replace('return Math.min(LIVE_BUS_SLOWEST, LIVE_BUS_EVERY * Math.pow(2, Math.max(0, fails))); }', 'return LIVE_BUS_EVERY; }'),
  },
  {
    name: 'buses from an answer minutes old stay on the map as "now"',
    expect: 'live buses: refusals slow the asking down',
    apply: h => h.replace('if(off || me.fails >= 3){ me.buses = []; me.unplaced = 0; me.state = new Map(); }', ''),
  },
  {
    name: 'the security policy blocks the live bus service',
    expect: 'live buses: the page is allowed to reach the service',
    apply: h => h.replace(' https://openapi.izmir.bel.tr', ''),
  },
  {
    name: 'leaving the bus view does not stop the live buses',
    expect: 'live buses: the page is allowed to reach the service',
    apply: h => h.replace("if(typeof liveBusStop === 'function') liveBusStop();        // live buses belong to the open bus line only", ''),
  },
  /* ---- V4.5.1: İstanbul's live buses through the relay, and the ten line codes with a stray character ---- */
  {
    name: 'an İstanbul bus is aged by the clock of the phone, not of the relay',
    expect: 'live buses (İstanbul): a bus is drawn where İETT last heard from it',
    apply: h => h.replace("const lag = typeof json.now === 'number' ? now - json.now : 0;", 'const lag = 0;'),
  },
  {
    name: 'the latitude and longitude of an İstanbul bus are swapped',
    expect: 'live buses (İstanbul): a bus is drawn where İETT last heard from it',
    apply: h => h.replace('const lat = +b.lat, lng = +b.lng;', 'const lat = +b.lng, lng = +b.lat;'),
  },
  {
    name: 'where an İstanbul bus is heading is dropped',
    expect: 'live buses (İstanbul): a bus is drawn where İETT last heard from it',
    apply: h => h.replace("moved:heard, first:heard, to:b.to ? String(b.to) : '' });", "moved:heard, first:heard, to:'' });"),
  },
  {
    name: 'a relay with no feed looks like a passing error, and the last buses stay on the map',
    expect: 'live buses (İstanbul): "no feed" is said plainly',
    apply: h => h.replace("off = resp.status === 503 && !!json && json.error === 'no-feed';", 'off = false;'),
  },
  {
    name: 'a relay that keeps saying "warming" is asked every few seconds for ever',
    expect: 'live buses (İstanbul): "no feed" is said plainly',
    apply: h => h.replace('if(got && got.warming && me.warm < LIVE_BUS_WARM_MAX){', 'if(got && got.warming){'),
  },
  {
    name: 'the first answer of an İstanbul line is waited for the full 20 seconds',
    expect: 'live buses (İstanbul): "no feed" is said plainly',
    apply: h => h.replace("me.status = 'loading'; wait = LIVE_BUS_WARM; }", "me.status = 'loading'; wait = LIVE_BUS_EVERY; }"),
  },
  {
    name: 'the security policy blocks the relay',
    expect: 'live buses: the page is allowed to reach the service',
    apply: h => h.replace(' https://turkmaps-relay.turkmaps-relay.workers.dev', ''),
  },
  {
    name: 'a Turkish letter of a line code is put into the relay address raw',
    expect: 'live buses: only a city that publishes positions is asked',
    apply: h => h.replace('s.base + encodeURIComponent(String(ref)) : null;', 's.base + String(ref) : null;'),
  },
  {
    name: 'any text at all is accepted as an İstanbul line code',
    expect: 'live buses: only a city that publishes positions is asked',
    apply: h => h.replace("ref:/^[-0-9A-ZÇĞİÖŞÜ]{1,8}$/, credit:'İETT", "ref:/./, credit:'İETT"),
  },
  {
    name: 'a line code in the directory keeps its invisible stray character',
    file: 'transit_data/city-istanbul.json',   // V6.0: the city's data lives in its own file now
    expect: 'every bus route the planner can use is in the directory the app ships',
    apply: h => h.replace('"ref":"29Ş"', '"ref":"29Ş\u009e"'),
  },
  /* ---- V4.5.2: the Airports tab, and ferry notices that age separately from the rail ones ---- */
  {
    name: 'the Arrivals button of an airport opens its departures board',
    expect: 'airports: departures and arrivals open different boards',
    apply: h => h.replace("if(a[kind]) return { links:a[kind].map(l => ({ url:l.url, k:l.k || '' })), shared:false, pick:false };", "if(a[kind]) return { links:a.dep.map(l => ({ url:l.url, k:l.k || '' })), shared:false, pick:false };"),
  },
  {
    name: 'Antalya\'s international button opens the domestic board',
    expect: 'airports: departures and arrivals open different boards',
    apply: h => h.replace("dep:[{ k:'intl', url:'https://www.antalya-airport.aero/yolcu-ve-ziyaretciler/ucus-bilgileri/dis-hat-gidis' }", "dep:[{ k:'intl', url:'https://www.antalya-airport.aero/yolcu-ve-ziyaretciler/ucus-bilgileri/yurtici-gidis' }"),
  },
  {
    name: 'the page that lists every airport is opened without saying which one to choose',
    expect: 'airports: departures and arrivals open different boards',
    apply: h => h.replace("{ code:'ESB', name:'Esenboğa Havalimanı', both:AIR_DHMI, pick:true }", "{ code:'ESB', name:'Esenboğa Havalimanı', both:AIR_DHMI }"),
  },
  {
    name: 'an airport button leads to a site that is not the airport\'s own',
    expect: 'airports: every city has its airport, and every button leads to an official flight board',
    apply: h => h.replace("arr:[{ url:'https://izmirairport.com/en/arrival-flights' }]", "arr:[{ url:'https://www.flightradar24.com/data/airports/adb/arrivals' }]"),
  },
  {
    name: 'a city is left without its airport',
    expect: 'airports: every city has its airport, and every button leads to an official flight board',
    apply: h => h.replace("  bursa:   [ { code:'YEI', name:'Yenişehir Havalimanı', both:AIR_DHMI, pick:true } ],", ''),
  },
  {
    name: 'an airport button opens in place of the app, with a handle on its page',
    expect: 'airports: the tab and its card exist',
    apply: h => h.replace('<a class="air-open" href="${attrEsc(l.url)}" target="_blank" rel="noopener noreferrer">', '<a class="air-open" href="${attrEsc(l.url)}">'),
  },
  {
    name: 'choosing the Airports tab shows no card',
    expect: 'airports: the tab and its card exist',
    apply: h => h.replace("document.getElementById('cardAirports').style.display = (t==='airport') ? '' : 'none';", "document.getElementById('cardAirports').style.display = 'none';"),
  },
  {
    name: 'the Airports tab is gone from the tab strip',
    expect: 'airports: the tab and its card exist',
    apply: h => h.replace('<button data-tab="airport" role="tab" aria-selected="false" data-i18n="tabAirport">', '<button data-tab="airport" role="tab" aria-selected="false" hidden data-i18n="tabAirport">'),
  },
  {
    name: 'fresh ferry notices are called stale because the rail page has not been read',
    expect: 'panel: fresh ferry notices are not called stale',
    apply: h => h.replace('ferry = !!(ages.ferry && ages.ferry.stale && ferryRows);', 'ferry = !!(ages.rail && ages.rail.stale && ferryRows);'),
  },
  {
    name: 'the ferry notices are aged by the rail time although the file has their own',
    expect: 'panel: fresh ferry notices are not called stale',
    apply: h => h.replace('ferry: noticeAge(DISR_FERRY_CHECKED != null ? DISR_FERRY_CHECKED : DISR_CHECKED, nowMs)', 'ferry: noticeAge(DISR_CHECKED, nowMs)'),
  },
  {
    name: 'the warning names rail and ferry when only one of them is old',
    expect: 'panel: fresh ferry notices are not called stale',
    apply: h => h.replace("bar: rail && ferry ? 'annStale' : rail ? 'annStaleRail' : ferry ? 'annStaleFerry' : ''", "bar: rail || ferry ? 'annStale' : ''"),
  },
  {
    name: 'a ferry row is not told apart from the rail rows when one kind is old',
    expect: 'panel: the ferry rows carry their own word',
    apply: h => h.replace("'class=\"ann-item ' + (stale.ferry ? 'ann-old' : 'ann-fresh') + '\"'", "'class=\"ann-item\"'"),
  },
  {
    name: 'the page ignores the ferry time in the status file',
    expect: 'panel: the ferry rows carry their own word',
    apply: h => h.replace('DISR_FERRY_CHECKED = isFinite(fm) ? fm : null;', 'DISR_FERRY_CHECKED = null;').replace('fm = Date.parse(st.ferryCheckedAt)', 'fm = NaN'),
  },
  {
    name: 'fresh ferry rows are greyed with the old rail rows',
    expect: 'panel: the ferry rows carry their own word',
    apply: h => h.replace('.ann-body.ann-stale > .ann-item.ann-fresh[data-id]{opacity:1;filter:none;}', ''),
  },
  /* ---- V4.6: three themes, a fixed-size warning sign, notices on a line, lines in the search box, the bus panel in two views, Settings ---- */
  {
    name: 'Auto follows the time of day instead of the device',
    expect: 'themes: Auto follows the device',
    apply: h => h.replace("function resolveTheme(pref){ return pref==='auto' ? deviceTheme() :", "function resolveTheme(pref){ return pref==='auto' ? ((new Date().getHours()>=19||new Date().getHours()<7)?'dark':'light') :"),
  },
  {
    name: 'Auto does not notice the device changing',
    expect: 'themes: Auto follows the device',
    apply: h => h.replace("function onDeviceTheme(){ if(themePref==='auto') applyTheme('auto', true, true); }", 'function onDeviceTheme(){}'),
  },
  {
    name: 'a first visit starts on Dark, not Auto',
    expect: 'themes: Auto follows the device',
    apply: h => h.replace("return s==='split' ? 'light' : 'auto'; })();", "return s==='split' ? 'light' : 'dark'; })();"),
  },
  {
    name: 'the Mixed theme is offered again',
    expect: 'themes: Light, Dark and Auto',
    apply: h => h.replace('<button data-theme="auto" class="active"', '<button data-theme="split" data-i18n="themeSplit">Mixed</button><button data-theme="auto" class="active"'),
  },
  {
    name: 'the warning sign is sized by the zoom again',
    expect: 'warning sign: the sign and its ring are one fixed size',
    apply: h => h.replace('const isz = WARN_SIZE;', 'const isz = Math.round(22 * Math.max(0.6, markerScale(z)));'),
  },
  {
    name: 'the warning ring catches the presses meant for the sign',
    expect: 'warning sign: the sign and its ring are one fixed size',
    apply: h => h.replace('border:1.5px solid var(--wc);pointer-events:none;animation:disrPulse', 'border:1.5px solid var(--wc);animation:disrPulse'),
  },
  {
    name: 'a line\'s notices are listed in no order of severity',
    expect: 'notices: each kind of line gets its own notices',
    apply: h => h.replace('return list.slice().sort((a, b) => rank(a) - rank(b));', 'return list.slice();'),
  },
  {
    name: 'a bus line\'s notices are shown on the metro line of the same name',
    expect: 'notices: each kind of line gets its own notices',
    apply: h => h.replace('return all.filter(d => !d.mode && d.ref === ref);', 'return all.filter(d => d.ref === ref);'),
  },
  {
    name: 'a boat line does not show the ferry notices that name no line',
    expect: 'notices: the line panel opens with them',
    apply: h => h.replace("ferry ? ferryGeneralNotices() : null) : '';", "null) : '';"),
  },
  {
    name: 'the line panel has no place for its notices',
    expect: 'notices: the line panel opens with them',
    apply: h => h.replace('<div class="lp-notices" id="lpNotices"></div>', ''),
  },
  {
    name: 'a boat row does not show its notices',
    expect: 'notices: the line panel opens with them',
    apply: h => h.replace("noticePillHTML(lineNotices(l.ref, 'ferry')) + '</button>';", "'</button>';"),
  },
  {
    name: 'one letter in the search box fills the list with lines',
    expect: 'search: a line\'s name finds the line',
    apply: h => h.replace('else if(k.length >= 2 && r.indexOf(k) === 0) start.push(row);', 'else if(r.indexOf(k) === 0) start.push(row);'),
  },
  {
    name: 'the search box finds no lines',
    expect: 'search: a line\'s name finds the line',
    apply: h => h.replace('{ h:t("omniLines"),  items:lines,              row:lineRow },', ''),
  },
  {
    name: 'a line found in the search box drops a pin instead of opening the line',
    expect: 'search: a line\'s name finds the line',
    apply: h => h.replace('if(p.bus) openBusRoute(p.lineRef); else if(lineByRef[p.lineRef]) openLine(lineByRef[p.lineRef]);', ''),
  },
  {
    name: 'the bus panel\'s first view carries the departures again',
    expect: 'bus panel: the first view is live buses',
    apply: h => h.replace("busFareHTML(ref) + busCompactStopsHTML(dirs)", "busFareHTML(ref) + busScheduleHTML(ref) + busCompactStopsHTML(dirs)"),
  },
  {
    name: 'Info is open from the start',
    expect: 'bus panel: the first view is live buses',
    apply: h => h.replace(`'<div class="bd-info" hidden>'`, `'<div class="bd-info">'`),
  },
  {
    name: 'a stop served from both sides of the road is listed twice',
    expect: 'bus panel: the compact list names each stop once',
    apply: h => h.replace('if(n && n !== out[out.length - 1]) out.push(n);', 'if(n) out.push(n);'),
  },
  {
    name: 'the direction buttons do not switch the stop list',
    expect: 'bus panel: the compact list names each stop once',
    apply: h => h.replace("box.querySelectorAll('.bd-cs').forEach(x => { x.hidden = x.dataset.dir !== i; });", ''),
  },
  {
    name: 'the carriages switch in Settings does nothing',
    expect: 'settings: "Show on map" and "Simulation speed" moved',
    apply: h => h.replace("showTrains=!showTrains; setSwitch('swTrains', showTrains); renderBoard();", "setSwitch('swTrains', showTrains);"),
  },
  {
    name: 'the stations switch puts stations on the bus view',
    expect: 'settings: "Show on map" and "Simulation speed" moved',
    apply: h => h.replace("(currentTab==='vision' ? plannedStationGroup : null)", 'plannedStationGroup'),
  },
  {
    name: 'the settings head scrolls away with the list',
    expect: 'settings: every section is a card',
    apply: h => h.replace('#settingsPanel .sp-head{position:sticky;top:0;', '#settingsPanel .sp-head{position:relative;top:0;'),
  },
  /* ---- offline maps (src/22a-offline.js, V4.4.1); the worker's own mistakes are put back by test/offline-maps.test.cjs itself ---- */
  {
    name: 'only İstanbul is kept without being asked',
    expect: 'offline maps: İstanbul, İzmir and Ankara are kept without being asked',
    apply: h => h.replace("const OFFLINE_DEFAULT = ['istanbul', 'izmir', 'ankara'];", "const OFFLINE_DEFAULT = ['istanbul'];"),
  },
  {
    name: 'a city the person removed comes back by itself',
    expect: 'offline maps: İstanbul, İzmir and Ankara are kept without being asked',
    apply: h => h.replace('const p = pick ? pick[city] : undefined;', 'const p = undefined;'),
  },
  {
    name: 'mobile data is taken for Wi-Fi',
    expect: 'offline maps: what the connection is',
    apply: h => h.replace("if (c.type === 'cellular') return true;", "if (c.type === 'cellular') return false;"),
  },
  {
    name: 'a phone that cannot say what it is on downloads without asking',
    expect: 'offline maps: what the connection is',
    apply: h => h.replace('if (conn === null) return !phone;', 'if (conn === null) return true;'),
  },
  {
    name: 'the person on mobile data is never asked',
    expect: 'offline maps: a phone on mobile data',
    apply: h => h.replace("if (lsStr('irn_offline_asked') !== '1') offAsk(todo);", ''),
  },
  {
    name: 'packs download whatever the connection',
    expect: 'offline maps: a phone on mobile data',
    apply: h => h.replace('if (offMayAuto(offPref(), offConn(navigator), IS_MOBILE)) { for (const c of todo) await offDownload(c); return; }', 'if (true) { for (const c of todo) await offDownload(c); return; }'),
  },
  {
    name: 'an error page is stored as a map pack',
    expect: 'offline maps: Download keeps a city whatever the connection',
    apply: h => h.replace("!== 'RNP1') throw new Error('not a map pack');", "=== 'NEVER') throw new Error('not a map pack');"),
  },
  {
    name: 'the worker is not told that a pack arrived',
    expect: 'offline maps: on Wi-Fi (or a computer) the three default cities come down by themselves',
    apply: h => h.replace(/offTellWorker\(\);(\r?\n\s*)offSet\(city, 'ready'\);/, "$1offSet(city, 'ready');"),   // one statement on its own line: other lines may be added around it
  },
  {
    name: 'a city\'s data files are not kept with its map',
    expect: 'offline maps: on Wi-Fi (or a computer) the three default cities come down by themselves',
    apply: h => h.replace('(x.ok ? stat.put(new URL(f, location.href).href, x) : null)', 'null'),
  },
  /* ---- the planner on a phone keeps the map in view (18-mobile-shell.js, V4.4.1) ---- */
  {
    name: 'the map is dimmed behind the planner and the sheets again',
    expect: 'plan sheet: opening the planner leaves the map in view',
    apply: h => h.replace("document.getElementById('mbackdrop').classList.remove('on');", "document.getElementById('mbackdrop').classList.toggle('on', !!name);"),
  },
  {
    name: 'the planner opens at full height',
    expect: 'plan sheet: opening the planner leaves the map in view',
    apply: h => h.replace("if(name==='planner') setPlanDetent(planRouteShown() ? 'half' : 'compact');", "if(name==='planner') setPlanDetent('full');"),
  },
  {
    name: 'a found route keeps the long form at half height',
    expect: 'plan sheet: a found route is shown at half height in the short form',
    apply: h => h.replace("s.classList.toggle('short', d==='compact' || (d==='half' && planRouteShown()));", "s.classList.toggle('short', d==='compact');"),
  },
  {
    name: 'a small downward nudge closes the planner',
    expect: 'plan sheet: a drag settles on the nearest height',
    apply: h => h.replace('if(h < H.compact - 70 || (from===\'compact\' && v < -0.5)) return null;', 'if(h < H.compact - 10 || (from===\'compact\' && v < -0.5)) return null;'),
  },
  {
    name: 'the Adventure planner opens as an empty compact sheet',
    expect: 'plan sheet: the Adventure planner',
    apply: h => h.replace("if(d==='compact') d = planFloor();", ''),
  },
  {
    name: 'the same pair of places is searched again and again',
    expect: 'plan sheet: choosing the second end finds the route once',
    apply: h => h.replace("if(key === planAutoKey || (originPt.lat === destPt.lat && originPt.lng === destPt.lng)) return;", ''),
  },
  {
    name: 'a found route is fitted under the planner sheet',
    expect: 'plan sheet: a route is fitted into the part of the map',
    apply: h => h.replace("const bottom = s && s.classList.contains('open') ? planHeights(s).half + 10 : (other ? other.offsetHeight + 10 : 100);", 'const bottom = 100;'),
  },
  {
    name: 'the short planner hides nothing',
    expect: 'plan sheet: the styles that make it work are there',
    apply: h => h.replace('.msheet.plan.short #plannerAdv{display:none !important;}', '.msheet.plan.short #plannerAdv{display:block;}'),
  },
  /* ---- half as many names, and names keep clear of the station names (V4.4.1) ---- */
  {
    name: 'the room kept for station names is drawn as visible text',
    expect: 'the map keeps room for the station names',
    apply: h => h.replace("paint: { 'text-opacity': 0 } });", "paint: { 'text-opacity': 0.9 } });"),
  },
  {
    name: 'another name layer is placed after the station-name room',
    expect: 'the map keeps room for the station names',
    apply: h => h.replace("[['stop-room', ['!', ['get', 'hub']], 14], ['stop-room-hub', ['get', 'hub'], 0]].forEach", "[['stop-room-hub', ['get', 'hub'], 0], ['stop-room', ['!', ['get', 'hub']], 14]].forEach"),
  },
  {
    name: 'district names go back to their old room',
    expect: 'names are sparse',
    apply: h => h.replace("'place-suburb': [[11.5, 62], [12, 60], [13, 50], [14, 60], [15, 36], [16, 18]]", "'place-suburb': [[11.5, 20], [12, 23], [13, 17], [14, 18], [15, 12], [16, 8]]"),
  },
  {
    name: 'hill names come back at zoom 12',
    expect: 'names are sparse',
    apply: h => h.replace("'source-layer': 'mountain_peak', minzoom: vecZ(14),", "'source-layer': 'mountain_peak', minzoom: vecZ(12),"),
  },
  {
    name: 'the base map is never told where the station names are',
    expect: 'the base map is told where the station names are',
    apply: h => h.replace("if(typeof vecPushStops === 'function') vecPushStops(room);", ''),
  },
  {
    name: 'the station list is handed to the base map on every frame',
    expect: 'the base map is told where the station names are',
    apply: h => h.replace('if(room !== _lblRoom){ _lblRoom = room;', 'if(true){ _lblRoom = room;'),
  },
  /* ---- ferries stay on water and share their lanes (ferry-water.cjs, V4.4.1) ---- */
  {
    name: 'a ferry line cuts across Moda',
    file: 'transit_data/city-istanbul.json',   // V6.0: the city's data lives in its own file now
    expect: 'ferries: no ferry line crosses land',
    apply: h => h.replace(/("ref":"Kadıköy–Karaköy","kind":"ferry","color":"[^"]*","paths":\[\[\[[\d.]+,[\d.]+\],)/, '$1[40.9870,29.0300],[40.9800,29.0350],'),
  },
  {
    name: 'one ferry line has its own position for a shared pier',
    file: 'transit_data/city-istanbul.json',   // V6.0: the city's data lives in its own file now
    expect: 'ferries: every line calls at each of its piers',
    apply: h => h.replace(/("ref":"Kadıköy–Karaköy","kind":"ferry"[^]*?"stations":\[\{"name":"Kadıköy","lat":)[\d.]+/, '$140.9945'),
  },
  {
    name: 'two ferry lines between the same piers take different paths',
    file: 'transit_data/city-istanbul.json',   // V6.0: the city's data lives in its own file now
    expect: 'ferries: two lines between the same two piers use exactly the same path',
    apply: h => h.replace(/("ref":"Adalar \(Bostancı\)","kind":"ferry"[^]*?"paths":\[\[(?:\[[\d.]+,[\d.]+\],){40})/, '$1[40.8900,29.0500],'),
  },
  {
    name: 'session storage is used for something the storage page does not name',
    expect: 'everything the app stores is under the irn_ prefix',
    apply: h => h.replace('sessionStorage.getItem(\'irn_play\')', 'sessionStorage.getItem(\'irn_other\')'),
  },
  /* ---- V4.6.2: one small size for the sign and the piers, sheets and panels that leave the map in view and move with a finger,
     the planner in the search bar, a pressed line shown on the map, reminders ---- */
  {
    name: 'the warning sign is drawn large again',
    expect: 'the warning sign and its ring are one small fixed size',
    apply: h => h.replace('const WARN_SIZE = 20, WARN_RING = 27;', 'const WARN_SIZE = 26, WARN_RING = 36;'),
  },
  {
    name: 'the boat piers are big dots again',
    expect: 'a boat pier is a small dot of one size at every zoom',
    apply: h => h.replace('const PIER_DOT = 6, PIER_DOT_MULTI = 8;', 'const PIER_DOT = 11, PIER_DOT_MULTI = 14;'),
  },
  {
    name: 'a pier dot takes the taps meant for the boats under it',
    expect: 'a boat pier is a small dot of one size at every zoom',
    apply: h => h.replace('.pier-dot{display:flex;align-items:center;justify-content:center;pointer-events:none;}', '.pier-dot{display:flex;align-items:center;justify-content:center;}'),
  },
  {
    name: 'a sheet covers almost the whole phone screen again',
    expect: 'on a phone a sheet opens at a LOW height',
    apply: h => h.replace('z-index:1300;max-height:55vh;', 'z-index:1300;max-height:92vh;'),
  },
  {
    name: 'a sheet opens at nearly full height',
    expect: 'on a phone a sheet opens at a LOW height',
    apply: h => h.replace('return { low: Math.round(vh * 0.55), high: Math.round(vh * 0.86) };', 'return { low: Math.round(vh * 0.86), high: Math.round(vh * 0.92) };'),
  },
  {
    name: 'dragging a panel down never closes it',
    expect: 'where a drag settles',
    apply: h => h.replace("if((shrink > 80 && h < H.low - 60) || (from === 'low' && v < -0.6 && shrink > 24)) return null;", "if((shrink > 80 && h < H.low - 60) || (from === 'low' && v < -0.6 && shrink > 24)) return from;"),
  },
  {
    name: 'the end of a drag reads the old, still-animating height',
    expect: 'the end of a drag reads the height BEFORE the animation comes back',
    apply: h => h.replace(/const h = el\.getBoundingClientRect\(\)\.height;(\r?\n)    el\.classList\.remove\('dragging'\);/, "el.classList.remove('dragging');$1    const h = el.getBoundingClientRect().height;"),
  },
  {
    name: 'a line panel reopens at the height a drag left it',
    expect: 'the end of a drag reads the height BEFORE the animation comes back',
    apply: h => h.replace("setDragDetent(el, 'low', true); shown = now;", 'shown = now;'),
  },
  {
    name: 'opening Layers leaves the line panel stuck on top',
    expect: 'opening a sheet (Layers, Alerts',
    apply: h => h.replace("if(name && typeof closeAllPanels==='function') closeAllPanels();", ''),
  },
  {
    name: 'the planner button does nothing on a computer',
    expect: 'the button beside the search box opens the planner',
    apply: h => h.replace("if(typeof openPlannerCard === 'function') openPlannerCard();", ''),
  },
  {
    name: 'the Planner button comes back to the bottom bar',
    expect: 'the button beside the search box opens the planner',
    apply: h => h.replace("const items=[ ['map','mMap'], ['friends','mFriends'], ['layers','mLayers'], ['alerts','mAlerts'] ];", "const items=[ ['map','mMap'], ['planner','mPlanner'], ['friends','mFriends'], ['layers','mLayers'], ['alerts','mAlerts'] ];"),
  },
  {
    name: 'a pressed line is only highlighted, the map does not move to it',
    expect: 'pressing a line fits the whole line into the part of the map nothing covers',
    apply: h => h.replace(/if\(!keepView\) showLineOnMap\(line\);/g, ''),
  },
  {
    name: 'on a phone the pressed line is fitted under the panel',
    expect: 'pressing a line fits the whole line into the part of the map nothing covers',
    apply: h => h.replace('br = [24, pr ? Math.max(40, (settled ? settled + (parseFloat(getComputedStyle(p).bottom) || 0) : Hh - pr.top) + 12) : 100];', 'br = [24, 24];'),
  },
  {
    name: 'a reminder\'s heads-up is given again and again',
    expect: 'heads-ups: none before the earliest one',
    apply: h => h.replace('const fresh = come.filter(b => given.indexOf(b) < 0);', 'const fresh = come;'),
  },
  {
    name: 'after the app slept, the stale 20-minute heads-up is given instead of the latest',
    expect: 'heads-ups: none before the earliest one',
    apply: h => h.replace('before: Math.min.apply(null, come)', 'before: Math.max.apply(null, come)'),
  },
  {
    name: 'a weekday reminder also rings at the weekend',
    expect: 'the next time a reminder is due',
    apply: h => h.replace("(days === 'weekdays' && d >= 1 && d <= 5)", "days === 'weekdays'"),
  },
  {
    name: 'the calendar file puts the reminder at the UTC time, not the local one',
    expect: '"Add to my calendar" writes a valid calendar file',
    apply: h => h.replace("'DTSTART:' + start", "'DTSTART:' + start + 'Z'"),
  },
  {
    name: 'Back leaves the reminder dialog open',
    expect: 'reminders can be set from a line panel and a bus panel',
    apply: h => h.replace(/\{ id:'remind',[^\n]*\n/, ''),
  },
  /* ---- V4.6.3: accounts, friends and location sharing: each safety measure that lives in the page ---- */
  {
    name: "the security policy no longer lets the app reach Firestore",
    expect: "config: the security policy lets the app reach exactly the three Firebase addresses",
    apply: h => h.replace(" https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com", " https://identitytoolkit.googleapis.com https://securetoken.googleapis.com"),
  },
  {
    name: "Approximate sends the exact position",
    expect: "sharing: Approximate rounds to about 1 km ON THE PHONE",
    apply: h => h.replace("const ll = approx ? approxPos(pos.lat, pos.lng) : [pos.lat, pos.lng];", "const ll = [pos.lat, pos.lng];"),
  },
  {
    name: "sharing can last a whole day",
    expect: "sharing: only 15 minutes, 1 hour or 8 hours",
    apply: h => h.replace("const SHARE_DURATIONS = [15, 60, 480];", "const SHARE_DURATIONS = [15, 60, 480, 1440];"),
  },
  {
    name: "a position is sent on every tiny move, with no 30-second floor",
    expect: "sharing: a position is sent when moved more than 25 m",
    apply: h => h.replace("if(dt < SHARE_MIN_GAP) return false;", ""),
  },
  {
    name: "the phone, not the server, dates a shared position",
    expect: "sharing: the stored position carries only lat, lng, acc, approx and until",
    apply: h => h.replace("updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] };", "updateTransforms: [] };"),
  },
  {
    name: "Stop leaves the position stored",
    expect: "sharing: Stop deletes the stored position",
    apply: h => h.replace("await fsCommit([{ delete: docName('locations', uid) }]);", ""),
  },
  {
    name: "a position left by a crash stays stored",
    expect: "sharing (RF5)",
    apply: h => h.replace("async function shareBootCleanup(){ if(accReady() && !sharing) try{ await fsCommit([{ delete: docName('locations', acct.uid) }]); }catch(e){} }", "async function shareBootCleanup(){}"),
  },
  {
    name: "a refused location starts sharing silently",
    expect: "sharing (RF3)",
    apply: h => h.replace("shareUI.say('shareDenied'); resolve(false);", "resolve(false);"),
  },
  {
    name: "a friend who stopped sharing stays on the map",
    expect: "sharing (RF2)",
    apply: h => h.replace("else { f.pos = null; f.sharing = false; }", "else {}"),
  },
  {
    name: "an expired sign-in is not renewed and retried",
    expect: "account (RF1)",
    apply: h => h.replace("    if(r.status === 401){ await accRefresh(); r = await go(acct.idToken); }", ""),
  },
  {
    name: "a friend's name goes into the list unescaped",
    expect: "friends: a friend's name is escaped in the list",
    apply: h => h.replace("'<span class=\"fr-nm\">' + svgEsc(f.name)", "'<span class=\"fr-nm\">' + (f.name)"),
  },
  {
    name: "a friend link is accepted without asking",
    expect: "friends (RF4)",
    apply: h => h.replace("  inviteUI.show(inv);", "  acceptInvite(inv);"),
  },
  {
    name: "a friend link opened before signing in is forgotten",
    expect: "friends (RF4)",
    apply: h => h.replace("if(!accReady()){ setPendingInvite(id); inviteUI.needAccount(); return; }", "if(!accReady()){ inviteUI.needAccount(); return; }"),
  },
  {
    name: "a friend link lasts three days",
    expect: "friends: a new link expires within 48 hours",
    apply: h => h.replace("const INVITE_HOURS = 47;", "const INVITE_HOURS = 72;"),
  },
  {
    name: "a friendship id is not sorted, so Remove could miss the other one",
    expect: "account: Firestore values are written and read back",
    apply: h => h.replace("function pairId(u1, u2){ return u1 < u2 ? u1 + '_' + u2 : u2 + '_' + u1; }", "function pairId(u1, u2){ return u1 + '_' + u2; }"),
  },
  {
    name: "the password is kept on the device",
    expect: "account: signing up asks Firebase to email a confirmation link, keeps no password",
    apply: h => h.replace("accFromAuth(j, email); acct.name = name; accChanged();", "accFromAuth(j, email); acct.name = name; acct.password = pw; accChanged();").replace("pendingDelete: acct.pendingDelete ? true : undefined }));", "pendingDelete: acct.pendingDelete ? true : undefined })));").replace("    if(acct) localStorage.setItem(ACC_KEY, JSON.stringify({ uid: acct.uid,", "    if(acct) localStorage.setItem(ACC_KEY, JSON.stringify(Object.assign({}, acct, { uid: acct.uid,"),
  },
  {
    name: "Delete my account skips the data and deletes only the account",
    expect: "account: deleting signs in again, removes the data",
    apply: h => h.replace("  if(acct.verified){                       // an unconfirmed", "  if(false){                       // an unconfirmed"),
  },
  {
    name: "with no Firebase project the account form still shows",
    expect: "account: with no Firebase project set up",
    apply: h => h.replace("  if(!FIREBASE) return '<p class=\"sp-hint\">' + svgEsc(t('accNotSetUp')) + '</p>';", ""),
  },
  {
    name: "opening the Friends sheet does not load friends",
    expect: "ui: on a phone the Friends card lives in its own sheet",
    apply: h => h.replace("  if(name==='friends' && typeof friendsOpened==='function') friendsOpened();", ""),
  },
  {
    name: "the Sharing sign can be covered by a card",
    expect: "ui: the Sharing sign is above every card, sheet and dialog",
    apply: h => h.replace(".share-pill{position:fixed;left:50%;transform:translateX(-50%);top:14px;z-index:2700;", ".share-pill{position:fixed;left:50%;transform:translateX(-50%);top:14px;z-index:1400;"),
  },
  {
    name: "a Google API key is shipped outside the Firebase config",
    expect: "no API key is baked into the shipped page",
    apply: h => h.replace('const FIREBASE = {', 'const MAPS_KEY = "' + ['AI', 'za', 'Sy'].join('') + 'DUMMY'.repeat(6) + '12"; const FIREBASE = {'),   // assembled here so this file holds no key-shaped string
  },
  /* ---- V4.6.3 final review fixes ---- */
  {
    name: "a write already queued still lands after Stop",
    expect: "review fix 3: a position queued but not yet sent",
    apply: h => h.replace("    if(sharing !== s) return;                             // stopped meanwhile: never write after Stop", ""),
  },
  {
    name: "a refused write is retried on the very next move",
    expect: "review fix 4: after a refused write",
    apply: h => h.replace("  sharing.last = { t: now, pos };                          // set before trying: a refused write also waits the 30-second floor", "  sharing.last = null;"),
  },
  {
    name: "refused writes never show trouble on the sign",
    expect: "review fix 4: after a refused write",
    apply: h => h.replace("if(s.fails >= 3) shareUI.trouble(true);", "if(s.fails >= 3000) shareUI.trouble(true);"),
  },
  {
    name: "the end time ignores the server clock",
    expect: "review fix 4: the end time follows the SERVER clock",
    apply: h => h.replace("const until = Math.min(s.until, serverNow() + 8 * 3600e3 - 60e3);", "const until = s.until;"),
  },
  {
    name: "an old fix is sent as live",
    expect: "review fix 5: a lost location fix",
    apply: h => h.replace("  if(now - sharing.fix.t > FIX_MAX_AGE) return;", "  if(false) return;"),
  },
  {
    name: "taking back the location permission does not stop sharing",
    expect: "review fix 5: a lost location fix",
    apply: h => h.replace("if(err && err.code === 1 && sharing && sharing.watchId === watchId){ shareUI.say('shareDenied'); stopSharing('denied'); }", ""),
  },
  {
    name: "losing the account leaves sharing on",
    expect: "review fix 6",
    apply: h => h.replace("onAccountChange(() => { if(sharing && !accReady()) stopSharing('lost'); });", ""),
  },
  {
    name: "a double press starts two location watches",
    expect: "review fix 10",
    apply: h => h.replace("  if(shareStarting) return shareStarting;", ""),
  },
  {
    name: "a friend who joined with your link is not marked",
    expect: "review fix 7",
    apply: h => h.replace("(f.viaMyLink && f.since > Date.now() - 48 * 3600e3 ?", "(false ?"),
  },
  {
    name: "friends stay drawn on the map after reading stops",
    expect: "review fixes 1-2",
    apply: h => h.replace(" if(friendLayer) friendLayer.clearLayers(); }", " }"),
  },
  {
    name: "signing in does not load friends",
    expect: "review fixes 1-2",
    apply: h => h.replace("if(accReady()){ if(friendsVisible()) friendsOpened(); }", "if(accReady()){ }"),
  },
  /* ---- V4.7: the profile corner and favourite places (device only) ---- */
  {
    name: "saving favourites sends them over the network",
    expect: "fav: the store makes no network request",
    apply: h => h.replace("function favSave(list){ try{ localStorage.setItem(FAV_KEY, JSON.stringify(list)); }catch(e){} }", "function favSave(list){ fetch('https://x.test/fav', { method: 'POST', body: JSON.stringify(list) }); try{ localStorage.setItem(FAV_KEY, JSON.stringify(list)); }catch(e){} }"),
  },
  {
    name: "a broken favourites store throws",
    expect: "fav: a missing, broken or non-array store reads as an empty list",
    apply: h => h.replace("  try{ v = JSON.parse(localStorage.getItem(FAV_KEY)); }catch(e){ v = null; }", "  v = JSON.parse(localStorage.getItem(FAV_KEY));"),
  },
  {
    name: "the same place is saved twice",
    expect: "fav: adding the same place twice keeps one",
    apply: h => h.replace("  return list.find(f => favKeyName(f.name) === n && favMeters(f, p) <= FAV_SAME_M) || null;", "  return null;"),
  },
  {
    name: "Save is gone from the place pop-up",
    expect: "fav ui: the place pop-up has Save beside Route from, Route to and Near here",
    apply: h => h.replace(`'<button data-pin="S">☆ '`, `'<button data-pin="X">☆ '`),
  },
  {
    name: "Save is gone from the station panel",
    expect: "fav ui: the station panel has a Save button",
    apply: h => h.replace('<button id="stnFav" data-i18n="favSave">Save</button>', ''),
  },
  {
    name: "turning the map with the right button drops a pin",
    expect: "fav ui: a dropped pin is offered on a long press or a still right-click, never after turning the map",
    apply: h => h.replace("  if(Date.now() - turnMouseAt < 1500) return;", ""),
  },
  /* ---- V4.7 final review fixes ---- */
  {
    name: "the pin pop-up is fixed HTML again (Save goes stale on reopening)",
    expect: "fav ui: the pop-up is drawn afresh each time it opens",
    apply: h => h.replace("pinMarker.bindPopup(() =>", "pinMarker.bindPopup("),
  },
  {
    name: "a favourite without a usable id is accepted",
    expect: "fav: odd ids, icons, districts or cities in a hand-edited store",
    apply: h => h.replace("typeof f.id === 'string' && f.id !== ''", "true"),
  },
  {
    name: "a city is looked up with CITIES[id] again (\"toString\" passes)",
    expect: "fav: a city that does not exist",
    apply: h => h.replace("return typeof id === 'string' && Object.prototype.hasOwnProperty.call(CITIES, id);", "return !!CITIES[id];"),
  },
  {
    name: "signing in from the open profile leaves its friends list empty",
    expect: "review: signing in or confirming from the open profile",
    apply: h => h.replace("  if(profileVisible()) return profileOpened();", ""),
  },
  {
    name: "a still right-click is no longer announced when the button comes up",
    expect: "mouse: right-drag (or Ctrl + drag) sideways turns the map",
    apply: h => h.replace("      if(!turnMoved) map.fire('irnstillclick'", "      if(false) map.fire('irnstillclick'"),
  },
  {
    name: "Enter anywhere in the name dialog saves (Enter on Cancel too)",
    expect: "review: in the name dialog Enter saves only from the name box",
    apply: h => h.replace("if(e.key === 'Enter' && e.target === inp)", "if(e.key === 'Enter')"),
  },
  {
    name: "favourite names are put in the list unescaped",
    expect: "fav list: names and districts are escaped",
    apply: h => h.replace(`'<span class="fav-tx"><b>' + svgEsc(name) + '</b>'`, `'<span class="fav-tx"><b>' + name + '</b>'`),
  },
  {
    name: "the account box is back in the Friends card",
    expect: "friends tab: the card holds no account box",
    apply: h => h.replace('<div class="fr-share-box"></div>', '<div class="acc-box"></div><div class="fr-share-box"></div>'),
  },
  {
    name: "the friends list stays on screen after signing out",
    expect: "friends tab: signing out empties the friends list and stops reading positions",
    apply: h => h.replace("function renderFriends(){ renderShare(); renderFriendList(); }", "function renderFriends(){ renderShare(); }"),
  },
  {
    name: "opening the profile starts reading friends' positions",
    expect: "profile: opening it loads friends but does not read their positions",
    apply: h => h.replace("  if(accReady()){ try{ await loadFriends(); renderFriendList(); }catch(e){} }", "  if(accReady()){ try{ await loadFriends(); renderFriendList(); }catch(e){} startFriendPolling(); }"),
  },
  {
    name: "the search box can shrink to nothing beside the profile button",
    expect: "profile: on a 320 px phone the search box keeps at least 150 px",
    apply: h => h.replace("min-width:150px;margin-top:9px;}", "min-width:0;margin-top:9px;}"),
  },
  {
    name: "Escape no longer closes the profile",
    expect: "profile: Escape and Back close it, and it is a modal dialog for the keyboard",
    apply: h => h.replace("  if(open('profilePanel', 'open')){ closeProfile(); e.preventDefault(); return; }", ""),
  },
  /* ---- V4.7.1: the small V4.7 fixes ---- */
  {
    name: "a name with $& in it is mangled in the remove question",
    expect: "v4.7.1: the remove question shows the name exactly as typed",
    apply: h => h.replace("function favRemoveAskText(name){ return t('favRemoveAsk').split('{name}').join('' + name); }", "function favRemoveAskText(name){ return t('favRemoveAsk').replace('{name}', name); }"),
  },
  {
    name: "a stray ⋯ menu swallows Escape typed in the search box",
    expect: "v4.7.1: Escape typed in the search box is the search box's",
    apply: h => h.replace("  if(!open.parentNode.contains(document.activeElement)){ favCloseMenus(); return; }", ""),
  },
  {
    name: "a ⋯ menu stays open after the keyboard leaves it",
    expect: "v4.7.1: moving the keyboard out of a ⋯ menu closes it",
    apply: h => h.replace("  if(open && !open.parentNode.contains(e.target)) favCloseMenus();", ""),
  },
  {
    name: "a left-over Remove question comes back with the next ⋯",
    expect: "v4.7.1: a \"Remove …?\" question closed by a click elsewhere",
    apply: h => h.replace("  if(asking) renderFavs();", ""),
  },
  {
    name: "after a removal the keyboard goes to the row above",
    expect: "v4.7.1: after the list is redrawn the keyboard stays on the same favourite",
    apply: h => h.replace("  return Math.min(Math.max(idx, 0), ids.length - 1);", "  return Math.max(0, Math.min(idx - 1, ids.length - 1));"),
  },
  {
    name: "Back does not cancel the name dialog",
    expect: "v4.7.1: Back closes the name dialog (as Cancel)",
    apply: h => h.replace("function favNameCancel(){ const b = document.querySelector('#favNameDlg [data-fav-dlg=\"cancel\"]'); if(b) b.click(); }", "function favNameCancel(){}"),
  },
  {
    name: "the profile button shows half an emoji",
    expect: "v4.7.1: a name starting with an emoji shows the whole emoji",
    apply: h => h.replace("    const c = profileInitial(name);", "    const c = name.charAt(0);"),
  },
  {
    name: "phones without Intl.Segmenter get half an emoji",
    expect: "v4.7.1: with no Intl.Segmenter (older phones) an emoji is still whole",
    apply: h => h.replace("  return Array.from(name)[0] || '';", "  return name.charAt(0);"),
  },
  {
    name: "a favourite opened on a phone lands under the Friends sheet",
    expect: "v4.7.1: on a phone a favourite opens on the map in full view",
    apply: h => h.replace("mSheets.friends.classList.contains('open')) openSheet(null);", "mSheets.friends.classList.contains('open')) setDragDetent(mSheets.friends, 'low');"),
  },

  /* ---- shared-track drawing: two lines on one track drawn side by side ---- */
  {
    name: "the side is a fixed sign, so a line drawn the other way lands on the same side",
    expect: "the two lines always go to opposite sides, whichever way each is drawn",
    apply: h => h.replace("const sideA = vote > 0 ? -1 : 1, signB = -sideA * (dot < 0 ? -1 : 1);", "const sideA = -1, signB = 1;"),
  },
  {
    name: "no taper where the lines part: the shift stops dead",
    expect: "the shift tapers to nothing over 150 m where the lines part, but not at a shared terminus",
    apply: h => h.replace("  if(!run.noEnd && T > 0) w = Math.min(w, (run.s1 - s) / T);", ""),
  },
  {
    name: "the shift never fades, so zoomed in the two real tracks are pushed even further apart",
    expect: "zoomed out the lines get a full gap; zoomed in far enough, real separation takes over and the shift fades to 0",
    apply: h => h.replace("const v = Math.max(0, (targetPx - dGeo / mpp) / 2);", "const v = Math.max(0, targetPx / 2);"),
  },
  {
    name: "corners are not capped: a hairpin throws the line far off",
    expect: "the offset maths: straight shifts exactly, corners are mitred (capped at 1.5x), zero leaves a point alone",
    apply: h => h.replace("scale = Math.min(SHARED.cap, 1 / Math.max(1e-6, bx * n1[0] + by * n1[1]));", "scale = 1 / Math.max(1e-6, bx * n1[0] + by * n1[1]);"),
  },
  {
    name: "the screen normal points right instead of left",
    expect: "the offset maths: straight shifts exactly, corners are mitred (capped at 1.5x), zero leaves a point alone",
    apply: h => h.split("[dy / L, -dx / L]").join("[-dy / L, dx / L]"),
  },
  {
    name: "no vertex at the taper break-points: a 150 m taper becomes as long as the segment",
    expect: "vertices are added at the taper break-points, and trains read exactly what the drawn line uses",
    apply: h => h.replace("      if(bp > acc + 0.01 && bp < acc + seg - 0.01){", "      if(false){"),
  },
  {
    name: "a short touch counts as a shared track",
    expect: "a shared stretch shorter than 500 m is ignored",
    apply: h => h.replace("  return raw.filter(r => samples[r.e].s - samples[r.b].s >= SHARED.min);", "  return raw;"),
  },
  {
    name: "ferries are pushed side by side too",
    expect: "lines are only compared when they share at least two station names, and ferries never",
    apply: h => h.replace("skip: { ferry: 1, intercity: 1, bus: 1 },", "skip: { intercity: 1, bus: 1 },"),
  },
  {
    name: "two branches of one line in one colour are drawn apart as a fat stroke",
    expect: "two branches of one line in the same colour (M1A/M1B) are left as one line",
    apply: h => h.replace("  sameColour: false", "  sameColour: true"),
  },
  {
    name: "the Leaflet line computes the shift but never draws it",
    expect: "the shifting Leaflet line moves its projected points by the shared info",
    apply: h => h.replace("    if(out !== this._rings[0]) this._rings[0] = out.map(q => L.point(q.x, q.y));", ""),
  },
  {
    name: "the trains stay in the gap between the two shifted lines",
    expect: "wiring: the selection glow, the disruption stripes and the trains all move with their line",
    apply: h => h.replace("    const off = sharedTrainOffset(tr.line, tr.s, z);", ""),
  },
  /* ---- V4.8.1: the place pin goes away; sections named only in a notice's words ---- */
  {
    name: "the place pin stays on the map after its pop-up closes",
    expect: "v4.8.1: closing a pin's pop-up takes the pin off the map",
    apply: h => h.replace("  mk.on('popupclose', () => setTimeout(() => { if(pinMarker === mk && !mk.isPopupOpen()) removePin(); }, 0));", ""),
  },
  {
    name: "a pop-up Leaflet closes and reopens loses its pin",
    expect: "v4.8.1: a pop-up that closes and opens again in the same moment keeps its pin",
    apply: h => h.replace("if(pinMarker === mk && !mk.isPopupOpen()) removePin();", "if(pinMarker === mk) removePin();"),
  },
  {
    name: "an old pin's pop-up closing takes the new pin away",
    expect: "v4.8.1: a new pin replaces the old one, and the old one's closing does not take the new one away",
    apply: h => h.replace("if(pinMarker === mk && !mk.isPopupOpen()) removePin();", "if(!mk.isPopupOpen()) removePin();"),
  },
  {
    name: "Back leaves the place pin on the map",
    expect: "v4.8.1: Back takes the pin away, and the search box's ✕ does too",
    apply: h => h.replace("  { id:'pin',      open:() => typeof pinMarker !== 'undefined' && !!pinMarker, close:() => removePin() },", ""),
  },
  {
    name: "clearing the search leaves its pin behind",
    expect: "v4.8.1: Back takes the pin away, and the search box's ✕ does too",
    apply: h => h.replace('xb.addEventListener("click", ()=>{ removePin(); inp.value="";', 'xb.addEventListener("click", ()=>{ inp.value="";'),
  },
  {
    name: "a notice's words are ignored, so M7 shows one station and no section",
    expect: 'v4.8.1: a notice that is not a "segment" is drawn as the sections its words name',
    apply: h => h.replace("    const secs = noticeSections(line.stations, d.messageTr);", "    const secs = [];"),
  },
  {
    name: "the normal stretch is marked instead of the affected ends",
    expect: "v4.8.1: a normal stretch in the middle leaves two affected ends",
    /* V4.9: the normal-stretch reading moved into noticeTextStretches (07b), which noticeSections now uses */
    apply: h => h.replace("if(normal[0] > 0) rest.push([0, normal[0]]);", "if(normal[0] > 0) rest.push([normal[0], normal[1]]);"),
  },
  {
    name: "a station the line does not have is guessed at",
    expect: "v4.8.1: nothing is guessed",
    /* V4.9: two station names → a stretch is now noticePair (07b) */
    apply: h => h.replace("return a < 0 || b < 0 || a === b ? null :", "return a === b ? null :"),
  },
  /* ---- V4.8.1: notifications that ring (the tap handler lives in sw.js, which these rows cannot reach: its own test runs it) ---- */
  {
    name: "every notification shares one tag again, so a new one replaces the last without a sound",
    expect: "v4.8.1: a notification rings each time",
    apply: h => h.replace("tag: tag || ('irn-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),", "tag: tag || 'irn-alert',"),
  },
  {
    name: "a replaced notification does not ring",
    expect: "v4.8.1: a notification rings each time",
    apply: h => h.replace("    renotify: true, silent: false, vibrate: [180, 80, 180],", "    vibrate: [180, 80, 180],"),
  },
  {
    name: "a reminder's heads-ups lose their own tag",
    expect: "v4.8.1: a reminder and a line alert each name their own tag",
    apply: h => h.replace(".replace('{n}', left), null, 'rem-' + a.r.id);", ".replace('{n}', left));"),
  },
  {
    name: "the test button in Settings sends nothing",
    expect: "v4.8.1: Settings says whether notifications are on, can ask for them, and can send a test",
    apply: h => h.replace("  if(test) test.addEventListener('click', () => notify(t('notifTestTitle'), t('notifTestBody'), null, 'test'));", ""),
  },
  {
    name: "the glow/outline stays put while the core moves",
    expect: "wiring: the glow/casing and the core of every non-ferry line are built as shared-aware polylines",
    apply: h => h.replace("const glow = sharedPolyline(line, pi, path, {", "const glow = L.polyline(path, {"),
  },
  /* ---- V4.9: the planner respects closed sections (07b-notice-routing.js + routeXY) ---- */
  {
    name: "words that say trains do not run are read as a mere shuttle",
    expect: "v4.9: only words that say trains do NOT run",
    apply: h => h.replace("if(p) out.push({ kind: 'closed'", "if(p) out.push({ kind: 'reduced'"),
  },
  {
    name: "the stations inside a closed stretch can still be used",
    expect: "v4.9: a closed stretch blocks its inner stations",
    apply: h => h.replace("for(let k = s.a + 1; k < s.b; k++) nodes.push", "for(let k = s.a + 1; k < s.a; k++) nodes.push"),
  },
  {
    name: "the end of the line inside a closed stretch can still be reached",
    expect: "v4.9: a closed stretch blocks its inner stations",
    apply: h => h.replace("if(s.a === 0) nodes.push(d.ref + '#0');", ""),
  },
  {
    name: "the track inside a closed stretch is not cut",
    expect: "v4.9: a closed stretch blocks its inner stations",
    apply: h => h.replace("for(let k = s.a; k < s.b; k++){ edges.push", "for(let k = s.a; k < s.a; k++){ edges.push"),
  },
  {
    name: "a shuttle stretch is blocked like a closed one",
    expect: "v4.9: shuttle and not-listed stretches are never blocked",
    apply: h => h.replace("if(s.kind !== 'closed'){ warn.push", "if(s.kind === 'unmentioned'){ warn.push"),
  },
  {
    name: "an old notice still blocks a stretch",
    expect: "v4.9: old notices block nothing",
    apply: h => h.replace("if(stale){ warn.push({ d: d, ref: d.ref, kind: 'closedStale'", "if(false){ warn.push({ d: d, ref: d.ref, kind: 'closedStale'"),
  },
  {
    name: "an old notice still suspends a whole line",
    expect: "v4.9: old notices block nothing",
    apply: h => h.replace("if(stale) warn.push({ d: d, ref: d.ref, kind: 'lineStale'", "if(false) warn.push({ d: d, ref: d.ref, kind: 'lineStale'"),
  },
  {
    name: "a leg that only ends at the edge of a stretch is warned as if it rode through",
    expect: "v4.9: a warning belongs to a leg only when",
    apply: h => h.replace("Math.max(lo, w.a) < Math.min(hi, w.b)", "Math.max(lo, w.a) <= Math.min(hi, w.b)"),
  },
  {
    name: "the router rides track a notice closes",
    expect: "v4.9: the router uses the notices",
    apply: h => h.replace("if(nrEdges && nrEdges.has(u + '>' + e.to)) continue;", ""),
  },
  {
    name: "the router boards at stations a notice closes",
    expect: "v4.9: the router uses the notices",
    apply: h => h.replace("markBlocked(avoid, noLine, nr.lines, nr.nodes)", "markBlocked(avoid, noLine, nr.lines, new Set())"),
  },
  {
    name: "the notices' age is ignored, so an old notice keeps blocking",
    expect: "v4.9: the stale rule is read from the notices' real age",
    apply: h => h.replace("return !!(a && a.rail && a.rail.stale);", "return false;"),
  },
  {
    name: "the route does not say what it avoided",
    expect: "v4.9: the route says what it avoided",
    apply: h => h.replace("html += '<div class=\"rw closed\">⛔", "if(false) html += '<div class=\"rw closed\">⛔"),
  },
  {
    name: "a stretch the notice leaves out is shown amber, not red",
    expect: "v4.9: the route says what it avoided",
    apply: h => h.replace("else if(w.kind === 'unmentioned') html += '<div class=\"rw closed\">", "else if(w.kind === 'unmentioned') html += '<div class=\"rw notice\">"),
  },
  /* ---- V4.9: freshness on screen ---- */
  {
    name: "route warnings no longer say how old the notices are",
    expect: "v4.9: route warnings that quote notices say how old",
    apply: h => h.replace("if(a) html += '<div class=\"rw-age\">'", "if(false) html += '<div class=\"rw-age\">'"),
  },
  {
    name: "the live-bus strip no longer says how fresh it is",
    expect: "v4.9: the live-bus strip says how fresh",
    apply: h => h.replace("text += liveBusAgeText(me.src.kind, me.last, now);", ""),
  },
  /* ---- V4.9: the Environment tab (16e-environment.js) ---- */
  {
    name: "the sun is put in the north",
    expect: "v4.9 env: the sun over İstanbul",
    apply: h => h.replace("(azS / rad + 180)", "(azS / rad)"),
  },
  {
    name: "the night light is as bright as the day's",
    expect: "v4.9 env: sun lighting points",
    apply: h => h.replace("intensity: day ? 0.5 : 0.15", "intensity: 0.5"),
  },
  {
    name: "terrain is fetched deeper than the street tiles go",
    expect: "v4.9 env: terrain comes from AWS Terrain Tiles",
    apply: h => h.replace("const ENV_DEM_MAXZOOM = 14;", "const ENV_DEM_MAXZOOM = 15;"),
  },
  {
    name: "hill shading shares the terrain's source again",
    expect: "v4.9 env: the three presets",
    apply: h => h.replace("source: 'dem-hs',", "source: 'dem',"),
  },
  {
    name: "Light (the flat preset) gets 3D terrain too",
    expect: "v4.9 env: the three presets",
    apply: h => h.replace("if(o.preset !== 'light') s.terrain", "s.terrain"),
  },
  {
    name: "parts of a building are buried inside its outline",
    expect: "v4.9 env: 3D buildings are honest",
    apply: h => h.replace("filter: ['!=', ['get', 'hide_3d'], true],", ""),
  },
  {
    name: "the 5 m default height is drawn like a real height",
    expect: "v4.9 env: 3D buildings are honest",
    apply: h => h.replace("['==', ['get', 'render_height'], 5]", "['==', ['get', 'render_height'], -1]"),
  },
  {
    name: "the lines are drawn lat,lng (into the sea off Africa)",
    expect: "v4.9 env: the city",
    apply: h => h.replace("p.map(q => [q[1], q[0]])", "p.map(q => [q[0], q[1]])"),
  },
  {
    name: "the main basemap keeps running under the 3D view",
    expect: "v4.9 env: one heavy map at a time",
    apply: h => h.replace("try{ map.removeLayer(curBase); }catch(e){}", ""),
  },
  {
    name: "the train animation stays paused after leaving the tab",
    expect: "v4.9 env: one heavy map at a time",
    apply: h => h.replace("captureEnd();                                  // the train", "// the train"),
  },
  {
    name: "leaving the tab leaves the 3D view open",
    expect: "v4.9 env: an Environment tab",
    apply: h => h.replace("if(prevTab==='env' && t!=='env' && typeof envClose==='function') envClose();", ""),
  },
  /* ---- V4.8.2: feedback by email (19-assistant.js) ---- */
  {
    name: "feedback always carries the technical details",
    expect: "v4.8.2: technical details only when ticked",
    apply: h => h.replace("(o.tech ? '\\n\\n-- Technical details --\\n' + o.tech : '')", "('\\n\\n-- Technical details --\\n' + o.tech)"),
  },
  {
    name: "what the person typed goes into the email address unencoded",
    expect: "v4.8.2: feedback is an email to the app's address",
    apply: h => h.replace("'&body=' + encodeURIComponent(b)", "'&body=' + b"),
  },
  {
    name: "an unknown kind gives a subject ending in undefined",
    expect: "v4.8.2: feedback is an email to the app's address",
    apply: h => h.replace("FEEDBACK_KINDS[o.kind] || FEEDBACK_KINDS.other", "FEEDBACK_KINDS[o.kind]"),
  },
  {
    name: "a long message is never shortened, so some email apps refuse it",
    expect: "v4.8.2: technical details only when ticked",
    apply: h => h.replace("const FEEDBACK_MAX = 1900;", "const FEEDBACK_MAX = 1e9;"),
  },
  {
    name: "a shortened message does not say it was shortened",
    expect: "v4.8.2: technical details only when ticked",
    apply: h => h.replace("cut = true;", "cut = false;"),
  },
  {
    name: "Send adds the technical details whether ticked or not",
    expect: "v4.8.2: Send feedback sits in Settings",
    apply: h => h.replace("tech: document.getElementById('fbTech').checked ? diagReportText() : '' });", "tech: diagReportText() });"),
  },
  {
    name: "Send by email opens nothing",
    expect: "v4.8.2: Send feedback sits in Settings",
    apply: h => h.replace("location.href = m.href;", ""),
  },
  {
    name: "the technical-details box starts ticked",
    expect: "v4.8.2: Send feedback sits in Settings",
    apply: h => h.replace('<input type="checkbox" id="fbTech">', '<input type="checkbox" id="fbTech" checked>'),
  },
  {
    name: "Report a problem under the notices does nothing when tapped",
    expect: "v4.8.2: \"Report a problem\" under the notices",
    /* V6.0 Wave 1a added the same handler to the provinces' "No live alerts" card, earlier in 17-boot.js: break the ordinary one (the last) */
    apply: h => { const x = "e.preventDefault(); openFeedback();", i = h.lastIndexOf(x); return i < 0 ? h : h.slice(0, i) + "e.preventDefault();" + h.slice(i + x.length); },
  },
  {
    name: "the feedback form is opened with its section still closed",
    expect: "v4.8.2: \"Report a problem\" under the notices",
    apply: h => h.replace("const sec = document.querySelector('.sp-sec[data-sec=\"app\"]'); if(sec) sec.open = true;", ""),
  },
  /* ---- V4.8.2: the owner's developer options (22g-devmode.js) ---- */
  {
    name: "a long pause between taps still counts",
    expect: "v4.8.2: seven quick taps on the version line",
    apply: h => h.replace("now - st.last <= DEV_GAP_MS ? st.n + 1 : 1", "st ? st.n + 1 : 1"),
  },
  {
    name: "six taps switch the developer options",
    expect: "v4.8.2: seven quick taps on the version line",
    apply: h => h.replace("n >= DEV_TAPS ?", "n >= DEV_TAPS - 1 ?"),
  },
  {
    name: "the developer options are on for everyone",
    expect: "v4.8.2: the developer options are off for everyone",
    apply: h => h.replace("function devOn(){ return lsStr(DEV_KEY) === '1'; }", "function devOn(){ return true; }"),
  },
  {
    name: "the assistant orb shows for everyone",
    expect: "v4.8.2: the developer options are off for everyone",
    apply: h => h.replace("html:not(.dev-on) #aiOrb,", "html:not(.dev-on) #aiOrbX,"),
  },
  {
    name: "a pin's Near here still opens the hidden assistant",
    expect: "v4.8.2: the developer options are off for everyone",
    apply: h => h.replace('html:not(.dev-on) [data-pin="N"]', 'html:not(.dev-on) [data-pin="Z"]'),
  },
  /* ---- Route planner B: the route rules ---- */
  {
    name: 'routing-b: a bus-to-bus change costs the search no more than a rail change',
    expect: 'routing-b: bus-to-bus changes cost more in the search than rail-to-rail',
    apply: h => h.replace("return a && b ? 7 : (a || b) ? 4 : 2;", "return a && b ? 2 : (a || b) ? 4 : 2;"),
  },
  {
    name: 'routing-b: Yenikapı drops off the list of deep Marmaray stations',
    expect: 'routing-b: getting to a deep platform takes time, a surface stop little',
    apply: h => h.replace("['Kazlıçeşme', 'Yenikapı', 'Sirkeci',", "['Kazlıçeşme', 'Sirkeci',"),
  },
  {
    name: 'routing-b: a change inside a big hub is timed as a street walk',
    expect: 'routing-b: a change inside a big hub uses the hub time, elsewhere the street walk',
    apply: h => h.replace("if(hub && hub === hubOf(nameB)){", "if(false && hub === hubOf(nameB)){"),
  },
  {
    name: 'routing-b: rail runs at peak frequency at the weekend too',
    expect: 'routing-b: rail runs at peak frequency only in the weekday rush',
    apply: h => h.replace("if(dayType !== 'wd') return false;", ""),
  },
  {
    name: 'routing-b: a short bus hop becomes a walk even when step-free is on',
    expect: 'routing-b: a short bus hop that walking beats becomes a walk, unless step-free is on',
    apply: h => h.replace("if(stepFree || !leg || !leg.bus", "if(!leg || !leg.bus"),
  },
  {
    name: 'routing-b: two options 1,200 m apart count as one',
    expect: 'routing-b: two options on the same street or between the same piers are one option',
    /* task 7f: sameOption has read `!(… <= 120)` (NaN never passes) since task 5, so the old "> 120)" anchor matched nothing */
    apply: h => h.split("<= 120)) return false;").join("<= 1200)) return false;"),
  },
  /* ---- Route planner B: no 0-stop rides ---- */
  {
    name: 'routing-b: the 12-line cap counts the buses at the door again',
    expect: 'routing-b: every bus line within 400 m of the door is a candidate',
    apply: h => h.replace("rail.concat(bus.slice(0, nNear + (cap||12)))", "rail.concat(bus.slice(0, (cap||12)))"),
  },
  {
    name: 'routing-b: a 0-stop ride is never marked as a walk',
    expect: 'routing-b: a route whose only ride is 0 stops is a walk',
    apply: h => h.replace("walkOnly: rideSteps.length>0 && rideSteps.every(s=>s.stops===0),", "walkOnly: false,"),
  },
  {
    name: 'routing-b: a line a change-walk past a starting stop is no longer seeded',
    expect: 'routing-b: a line one change-walk past a starting stop is reachable even when beyond the cap',
    apply: h => h.replace("if(!vm || vm.ref===um.ref || srcNodes.has(e.to) || blocked(e.to)) continue;", "continue;"),
  },
  {
    name: 'routing-b: a seeded start forgets the change walk in the access walk',
    expect: 'routing-b: a line one change-walk past a starting stop is reachable even when beyond the cap',
    apply: h => h.replace("const oWalk = (path[0] in seedWalk) ? seedWalk[path[0]] :", "const oWalk = false ? 0 :"),
  },
  /* ---- Route planner B: honest costs (task 4) ---- */
  {
    name: 'routing-b: the change penalty leaks into the shown total',
    expect: 'routing-b: the shown time contains no search penalty',
    apply: h => h.replace("if(w<Infinity) realTotal+=w;", "if(w<Infinity) realTotal+=w + (bm.ref!==am.ref ? xferPenalty(am.kind||'rail', bm.kind||'rail') : 0);"),
  },
  {
    name: 'routing-b: the street-walk detour is dropped on the starting walk',
    expect: 'routing-b: the shown time contains no search penalty',
    apply: h => h.replace("const r0 = mm*WALK_DETOUR/WALK + acc(m);", "const r0 = mm/WALK + acc(m);")
                 .replace("metersBetween([o.lat,o.lng],[first.lat,first.lng])*WALK_DETOUR/WALK;", "metersBetween([o.lat,o.lng],[first.lat,first.lng])/WALK;"),
  },
  {
    name: 'routing-b: the peak cache key ignores peak',
    expect: 'routing-b: rail waits follow the rush hour',
    apply: h => h.replace("function waitKey(refId, peak){ return refId*2 + (peak ? 1 : 0); }", "function waitKey(refId, peak){ return refId*2; }"),
  },
  {
    name: 'routing-b: a starting stop may change vehicle again',
    expect: "routing-b: a starting stop never changes vehicle, even just before a line's first departure",
    apply: h => h.replace("if(um._sp===null) continue;", ""),   // task 7e: the search state lives on the node (_sp = prev)
  },
  {
    name: 'routing-b: the Metrobüs routes are routed as buses again',
    expect: 'routing-b: Metrobüs routes are not also routed as buses',
    apply: h => h.replace("poles.push({ lat:s[0], lng:s[1], ref:line.ref }); return; }", "poles.push({ lat:s[0], lng:s[1], ref:line.ref }); }"),   // G6 fix: the skipped lines' stops become poles, then (mutated) also routed as buses
  },
  /* ---- route planner B, task 7d (C4): same-street buses merge; the routing skip list also keeps siblingBuses honest ---- */
  {
    name: 'routing-b: the İETT "T2" bus (the nostalgic tram) is routed as a bus again',
    expect: 'routing-b: Metrobüs routes are not also routed as buses',
    apply: h => h.replace("'34G', '34Z', 'T2']) };", "'34G', '34Z']) };"),
  },
  {
    name: 'routing-b: the routing skip list applies in every city',
    expect: 'routing-b: Metrobüs routes are not also routed as buses',
    apply: h => h.replace("const s = ROUTE_SKIP_BUS_REFS[CITY_ID];", "const s = ROUTE_SKIP_BUS_REFS.istanbul;"),
  },
  {
    name: 'routing-b: siblingBuses names the Metrobüs routes as "or ..." again',
    expect: 'routing-b: a street bus never names a Metrobüs route (or the T2 tram\'s bus copy) as "or ..."',
    apply: h => h.replace("if(line.ref===exclude || routeSkipsBus(line.ref)) continue;", "if(line.ref===exclude) continue;"),
  },
  {
    name: 'routing-b: parallel buses at bays more than 120 m apart are two cards again',
    expect: 'routing-b: parallel buses at neighbouring bays more than 120 m apart are one card (G2: 48N and 46KT)',
    apply: h => h.replace("sameOption(optLegs(y.it), lx) || sameStreetBus(y.it, x.it)", "sameOption(optLegs(y.it), lx)"),
  },
  {
    name: 'routing-b: the same-street merge refills nothing once it is gone',
    expect: 'routing-b: once parallel buses are one card, the search goes on to a different route',
    apply: h => h.replace("sameOption(optLegs(y.it), lx) || sameStreetBus(y.it, x.it)", "sameOption(optLegs(y.it), lx)"),
  },
  {
    name: 'routing-b: the same-street merge needs only one line to name the other',
    expect: 'routing-b: buses on different streets stay separate cards',
    apply: h => h.replace("return legSiblings(x).includes(y.ref) && legSiblings(y).includes(x.ref);",
                          "return legSiblings(x).includes(y.ref) || legSiblings(y).includes(x.ref);"),
  },
  {
    name: 'routing-b: the same-street merge folds any two single-bus cards',
    expect: 'routing-b: buses on different streets stay separate cards',
    apply: h => h.replace("return legSiblings(x).includes(y.ref) && legSiblings(y).includes(x.ref);", "return true;"),
  },
  /* task 7d fix round 1: one end must be a neighbouring bay (120 m), or two avenues 200 m apart merge */
  {
    name: 'routing-b: the same-street merge forgets the neighbouring-bay end (two avenues 200 m apart merge)',
    expect: 'routing-b: buses on a parallel avenue 200-350 m away stay separate cards, even when each names the other',
    apply: h => h.replace("if(!(near <= SAME_STREET_NEAR_END)) return false;", ""),
  },
  {
    name: 'routing-b: the same-street merge needs BOTH ends within 120 m',
    expect: 'routing-b: parallel buses at neighbouring bays more than 120 m apart are one card (G2: 48N and 46KT)',
    apply: h => h.replace("const near = Math.min(", "const near = Math.max("),
  },
  {
    name: 'routing-b: the door keeps one candidate per bus REF again (the other direction is lost)',
    expect: 'routing-b: both directions of a bus line are candidates, so a direct ride on it is found',
    apply: h => h.replace("const key = bus1 ? (m.li != null ? 'L' + m.li : 'b:' + m.ref) : 'r:' + m.ref;", "const key = m.ref;"),
  },
  {
    name: 'routing-b: a bus stop forgets which direction of its line it is on',
    expect: 'routing-b: the routing graph knows which direction of a bus line a stop is on',
    apply: h => h.replace("lat:st[i][0], lng:st[i][1], kind:'bus', li };", "lat:st[i][0], lng:st[i][1], kind:'bus' };"),
  },
  {
    name: "routing-b: T1's Zeytinburnu goes back between Yavuz Selim and Bağcılar",
    file: 'transit_data/city-istanbul.json',   // V6.0: the city's data lives in its own file now
    expect: "routing-b: T1's stations are in line order, so its rides add up to the line's length",
    apply: h => h.replace('{"name":"Zeytinburnu","lat":41.00153,"lng":28.89016},', '')
      .replace('{"name":"Bağcılar","lat":41.03221,"lng":28.86062}', '{"name":"Zeytinburnu","lat":41.00153,"lng":28.89016},{"name":"Bağcılar","lat":41.03221,"lng":28.86062}'),
  },
  /* Task 7c2: İZBAN's `_s` is measured along paths[0]. The break puts its 0.46 km Alsancak loop first again, so every station
     projects onto that stub (the same failure as the shipped data before the fix: the south on paths project() never reads). */
  {
    name: "routing-b: İZBAN's train path is a stub again (rides 0 min between distant stations)",
    file: 'transit_data/city-izmir.json',   // V6.0: the city's data lives in its own file now
    expect: 'routing-b: no rail ride between stations more than 300 m apart is 0 min',
    apply: h => izbanStubFirst(h),
  },
  {
    name: "routing-b: İZBAN's train path is a stub again (its rides fall short of its track)",
    file: 'transit_data/city-izmir.json',   // V6.0: the city's data lives in its own file now
    expect: "routing-b: every rail line's full ride takes its track length at its ride speed, within 15%",
    apply: h => izbanStubFirst(h),
  },
  {
    name: "routing-b: İZBAN's train path is a stub again (stations off paths[0])",
    file: 'transit_data/city-izmir.json',   // V6.0: the city's data lives in its own file now
    expect: 'routing-b: İZBAN is one train path from Aliağa to Selçuk',
    apply: h => izbanStubFirst(h),
  },
  {
    name: "routing-b: İZBAN's Selçuk goes back between Pancar and Kuşçuburun (the shipped order before task 7c2)",
    file: 'transit_data/city-izmir.json',   // V6.0: the city's data lives in its own file now
    expect: 'routing-b: every rail line in all six cities rides its stations in order',
    apply: h => h.replace(',{"name":"Selçuk","lat":37.95073,"lng":27.37288}', '')
      .replace('{"name":"Pancar","lat":38.19742,"lng":27.23954},', '{"name":"Pancar","lat":38.19742,"lng":27.23954},{"name":"Selçuk","lat":37.95073,"lng":27.37288},'),
  },
  {
    name: 'routing-b: a bus-to-bus change is free in the search again',
    expect: 'routing-b: a bus-to-bus change must save real time to beat waiting for the direct bus',
    apply: h => h.replace("nd = du + (rv - ru) + XFER_PREF + xferPenalty(um.kind||'rail', vm.kind||'rail');", "nd = du + (rv - ru) + XFER_PREF;"),
  },
  {
    name: 'routing-b: a change wait is read before the change walk again',
    expect: 'routing-b: the search reads a change wait when you reach the stop, after the change walk',
    apply: h => h.replace("rv = arr + waitAt(vm.ref, vm.kind==='bus', t0 + arr, vm.refId);", "rv = arr + waitAt(vm.ref, vm.kind==='bus', t0 + ru, vm.refId);"),
  },
  {
    name: "routing-b: M2's station at Mecidiyeköy (\"Şişli\" in the data) drops out of the hub",
    expect: 'routing-b: the hub and deep-station names, as the data spells them, are recognised',
    apply: h => h.replace("mecidiyekoy: ['Mecidiyeköy', 'Şişli'],", "mecidiyekoy: ['Mecidiyeköy'],"),
  },
  {
    name: "routing-b: a seeded start charges the starting stop's access instead of its own",
    expect: 'routing-b: a seeded start pays its own station access, after a plain street walk',
    apply: h => h.replace("const a0 = acc(vm), walk = walk0 +", "const a0 = acc(um), walk = walk0 +"),
  },
  {
    name: 'routing-b: a seeded start times its street walk as a change (hub time, 2-minute floor)',
    expect: 'routing-b: a seeded start pays its own station access, after a plain street walk',
    apply: h => h.replace("(e.xm != null ? e.xm*WALK_DETOUR/WALK : e.w), r0 = walk + a0;", "edgeMin(e, um, vm), r0 = walk + a0;"),
  },
  {
    name: 'routing-b: a seeded start reads its wait before the access minutes',
    expect: 'routing-b: a seeded start pays its own station access, after a plain street walk',
    apply: h => h.replace("const wt = waitAt(vm.ref, vm.kind==='bus', t0 + r0, vm.refId);", "const wt = waitAt(vm.ref, vm.kind==='bus', t0 + walk, vm.refId);"),
  },
  {
    name: 'routing-b: a change edge is timed by its old graph minutes again',
    expect: 'routing-b: the shown time contains no search penalty',
    apply: h => h.replace("if(e.xm == null) return e.w;", "return e.w;"),
  },
  /* ---- route planner B, task 5: short hops, door-to-door order, merged cards, the walk card ---- */
  {
    name: 'routing-b: the default order goes back to the moving time',
    expect: 'routing-b: the default order is door to door',
    apply: h => h.replace("currentOpts.sort((a,b)=> (dt(a)-dt(b)) || (a.it.transfers-b.it.transfers));",
                          "currentOpts.sort((a,b)=> (a.it.total-b.it.total) || (a.it.transfers-b.it.transfers));"),
  },
  {
    name: 'routing-b: a merged card drops the lines it absorbed',
    expect: 'routing-b: 46T and 46KT on the same street are one card that names both',
    apply: h => h.replace("keep.it.also = [...new Set(also)].filter(n => !own.has(n));", "keep.it.also = [];"),
  },
  {
    name: 'routing-b: a merged card keeps whichever came first',
    expect: 'routing-b: 46T and 46KT on the same street are one card that names both',
    apply: h => h.replace("if(optDoor(x) < optDoor(keep)){", "if(false){"),
  },
  {
    name: 'routing-b: the short-bus rule ignores step-free',
    expect: 'routing-b: step-free keeps the short bus',
    apply: h => h.replace("WALK, stepFreePref));", "WALK, false));"),
  },
  {
    name: 'routing-b: the walk card is offered on a 3 km trip',
    expect: 'routing-b: a short trip offers walking',
    apply: h => h.replace("if(!always && (mins > WALK_ONLY_MAX ||", "if(!always && (mins > 3*WALK_ONLY_MAX ||"),
  },
  {
    name: 'routing-b: the walk card forgets the street detour',
    expect: 'routing-b: a short trip offers walking',
    apply: h => h.replace("const mins = metersBetween([o.lat,o.lng], [d.lat,d.lng]) * WALK_DETOUR / WALK;",
                          "const mins = metersBetween([o.lat,o.lng], [d.lat,d.lng]) / WALK;"),
  },
  {
    name: 'routing-b: a walked first hop forgets the street walk to the next line',
    expect: 'routing-b: a 1-stop bus hop that walking beats is shown as a walk',
    apply: h => h.replace("+ metersBetween(pt(end), pt(b))*perM; oAcc = planAcc(b);", "; oAcc = planAcc(b);"),
  },
  {
    name: 'routing-b: a walked middle hop leaves a free gap',
    expect: 'routing-b: a 1-stop bus hop that walking beats is shown as a walk',
    apply: h => h.replace(/( {2}if\(w < Infinity\) return w;\r?\n {2}return )changeMin\(/, '$10 && changeMin('),
  },
  {
    name: 'routing-b: sameOption reads a NaN distance as near',
    expect: 'routing-b: an option with missing coordinates or no legs is never the same as another',
    apply: h => h.replace("if(!(routeRulesMetres(x.fromLat, x.fromLng, y.fromLat, y.fromLng) <= 120)) return false;",
                          "if(routeRulesMetres(x.fromLat, x.fromLng, y.fromLat, y.fromLng) > 120) return false;"),
  },
  {
    name: 'routing-b: two walks are the same option again',
    expect: 'routing-b: an option with missing coordinates or no legs is never the same as another',
    apply: h => h.replace("if(!a || !b || !a.length || a.length !== b.length) return false;", "if(!a || !b || a.length !== b.length) return false;"),
  },
  /* task 5 fix round 1: the search budget and the engine's walk answer */
  {
    name: 'routing-b: a result absorbed into a card counts against the search cap again',
    expect: 'routing-b: a street bundle of parallel buses does not use up the search for other routes',
    apply: h => h.replace("if(!single && opts.length > before) counted++;", "if(!single) counted++;"),   // V5.2 (C4): re-anchored
  },
  {
    name: "routing-b: a merge penalises the bundle's sibling buses in advance",
    expect: 'routing-b: a street bundle of parallel buses does not use up the search for other routes',
    apply: h => h.replace("if(!single && opts.length > before) counted++;",   // V5.2 (C4): re-anchored
      "if(!single && opts.length > before) counted++; else it.steps.forEach(s=>{ if(s.type==='ride' && s.bus) siblingBuses([s.fromLat,s.fromLng], [s.toLat,s.toLng], s.ref).forEach(r=>penalty.add(r)); });"),
  },
  {
    name: 'routing-b: a repeated route with nothing new to penalise searches again',
    expect: 'routing-b: a street bundle of parallel buses does not use up the search for other routes',
    apply: h => h.replace("if(sigs.has(sig)){ if(single) continue; if(penalty.size === penBefore) break; counted++; continue; }", "if(sigs.has(sig)){ if(single) continue; counted++; continue; }"),   // V5.2 (C4): re-anchored
  },
  {
    name: "routing-b: the engine's walk answer is dropped unless it is short",
    expect: "routing-b: when the engine's answer is walking, a walk card is always offered",
    apply: h => h.replace("if(it0.walkOnly){ if(single) continue; if(penBefore === 0) walked = true;", "if(it0.walkOnly){ if(single) continue;"),   // V5.2 (C4): re-anchored
  },
  {
    name: 'routing-b: any penalised search that walks forces the walk card again',
    expect: 'routing-b: a walk the search falls back to once the good lines are penalised is not forced onto the cards',
    apply: h => h.replace("if(it0.walkOnly){ if(single) continue; if(penBefore === 0) walked = true;", "if(it0.walkOnly){ if(single) continue; walked = true;"),   // V5.2 (C4): re-anchored
  },
  {
    name: 'routing-b: the time budget waits for a ride card again',
    expect: 'routing-b: the time budget still stops extra searches when the only card so far is a walk',
    apply: h => h.replace("if((opts.length >= 1 || walked) && elapsed() > ALT_BUDGET_MS) break;", "if(opts.length >= 1 && elapsed() > ALT_BUDGET_MS) break;"),
  },
  {
    name: "routing-b: siblingBuses' box test is too tight",
    expect: 'routing-b: the quick box test in siblingBuses keeps every stop within 300 m',
    apply: h => h.replace("const dLat = R/111195*1.05,", "const dLat = R/111195*0.95,"),
  },
  {
    name: 'routing-b: the card text leaves out "or"',
    expect: 'routing-b: "or" and "Walk" are written in all four languages',
    apply: h => h.replace("t('optOr').replace('{l}', it.also.join(', '))", "it.also.join(', ')"),
  },
  /* ---- route planner B, task 6: one honest number on the card, the headline and the timeline ---- */
  {
    name: 'routing-b: the option chip goes back to the moving time',
    expect: 'routing-b: the card shows door-to-door minutes',
    apply: h => h.replace("${Math.round(itDoor(o.it))}<small>", "${Math.round(o.it.total)}<small>"),
  },
  {
    name: 'routing-b: the headline goes back to the timeline without its waiting',
    expect: 'routing-b: the card shows door-to-door minutes',
    apply: h => h.replace("if(eta) eta.textContent = Math.round(p.end - p.start);", "if(eta) eta.textContent = Math.round(p.travelMin);"),
  },
  {
    name: 'routing-b: the timeline waits half the average headway again',
    expect: 'routing-b: the timeline matches the engine at rush hour, so chip = headline = last arrival - first departure',
    apply: h => h.replace("? waitAt(s.ref, !!s.bus, t, s.refId)", "? expectedWaitFor(lineTiming(s.ref).hwMin || 10)"),
  },
  {
    name: 'routing-b: the timeline drops the hub time from a change',
    expect: 'routing-b: the timeline never shows a hub change shorter than the hub time',
    // V5.2 (final review): the expression moved into changeWalkMin, shared by the timeline and Go
    apply: h => h.replace("return Math.max(transferBuffer(nameB), changeMin(", "return Math.max(transferBuffer(nameB), 0 * changeMin("),
  },
  {
    name: 'routing-b: the first walk step forgets its platform minutes',
    expect: 'routing-b: getting to the platform is a visible step, in minutes, at both ends',
    apply: h => h.replace("mins:res.oWalk + oAcc, to:p[0].name", "mins:res.oWalk, to:p[0].name"),
  },
  {
    name: "routing-b: an online walk takes the server's own clock again",
    expect: 'routing-b: online walking paths use their distance at your pace',
    apply: h => h.replace("realWalkMin=fr.dist/WALK;", "realWalkMin=(fr.dur||0)/60;"),
  },
  {
    name: 'routing-b: an exact departure no longer becomes the option door time',
    expect: 'routing-b: with exact departures the order and the chips are on the timetable spans',
    apply: h => h.replace("  it.doorTotal = span; return true;", "  return false;"),
  },
  {
    name: 'routing-b: the re-rank loses the card that is open',
    expect: 'routing-b: with exact departures the order and the chips are on the timetable spans',
    apply: h => h.replace("const i = currentOpts.indexOf(sel); currentOptIdx = i >= 0 ? i : 0;", "currentOptIdx = 0;"),
  },
  {
    name: 'routing-b: the arrive-by anchor moves with the timetable span',
    expect: 'routing-b: arrive-by in timetable mode arrives by the time asked, and the start does not drift',
    apply: h => h.replace("let s0 = planWhen.min - engineDoor(it);", "let s0 = planWhen.min - itDoor(it);"),
  },
  {
    name: 'routing-b: arrive-by no longer starts earlier by the overshoot',
    expect: 'routing-b: arrive-by in timetable mode arrives by the time asked, and the start does not drift',
    apply: h => h.replace("s0 -= (p.end - planWhen.min);", "break;"),
  },
  {
    name: 'routing-b: a walk refinement with no base number writes the headline again',
    expect: 'routing-b: online walking paths use their distance at your pace',
    apply: h => h.replace("if(!onRefine && baseTotal>0){", "if(!onRefine){"),
  },
  {
    name: 'routing-b: a walk refinement with no base number writes the history again',
    expect: 'routing-b: online walking paths use their distance at your pace',
    apply: h => h.replace("token===routeToken && (onRefine || baseTotal>0)){", "token===routeToken){"),
  },
  {
    name: 'routing-b: opening a card twice counts an online walk twice',
    expect: 'routing-b: online walking paths use their distance at your pace',
    apply: h => h.replace("const est = leg.step ? Math.max(0, leg.step.mins - (leg.step.accessMin || 0)) : leg.estWalkMin;", "const est = leg.estWalkMin;"),
  },
  /* ---- task 7a (C1): rail rides at the line's commercial speed (03-data.js routeRideSpeed, 07-routing.js edge build) ---- */
  {
    name: "routing-b: the planner rides at the map's animation speed again",
    expect: "routing-b: rail rides use the line's commercial speed, not the map's animation speed",
    apply: h => h.replace("const sp = routeRideSpeed(line.ref, line.kind);", "const sp = KIND[line.kind].speed;"),
  },
  {
    name: "routing-b: a stop's dwell is counted twice (on top of the commercial speed)",
    expect: "routing-b: rail rides use the line's commercial speed, not the map's animation speed",
    apply: h => h.replace("const w = (dist/1000)/sp*60;     // minutes; the commercial speed already holds the stops", "const w = (dist/1000)/sp*60 + DWELL/60;"),
  },
  {
    name: "routing-b: a line with no timing row rides at its map speed",
    expect: "routing-b: a line with no timing row uses its mode's routing default",
    apply: h => h.replace("if(Object.prototype.hasOwnProperty.call(ROUTE_SPEED_DEFAULT, kind)) return ROUTE_SPEED_DEFAULT[kind];", ""),
  },
  {
    name: "routing-b: a city without timing rows reads the İstanbul table anyway",
    expect: "routing-b: a line with no timing row uses its mode's routing default",
    apply: h => h.replace("const t = HAS.lineTiming && Object.prototype.hasOwnProperty.call(LINE_TIMING, ref) ? LINE_TIMING[ref] : null;", "const t = Object.prototype.hasOwnProperty.call(LINE_TIMING, ref) ? LINE_TIMING[ref] : null;"),
  },
  /* ---- V4.8.3: the Alerts badge counts only what you have not seen (14b-ann-seen.js, 17-boot.js) ---- */
  {
    name: "opening Alerts does not mark anything seen",
    expect: "v4.8.3: opening Alerts marks everything seen and the badge goes to 0",
    apply: h => h.replace("if (cardOpen) return { seen: keys.concat(", "if (false) return { seen: keys.concat("),
  },
  {
    name: "a reworded notice keeps its old fingerprint, so a change is never new",
    expect: "v4.8.3: a notice's fingerprint changes when its text changes and not otherwise",
    apply: h => h.replace("const v = [text, d.severity,", "const v = [d.severity,"),
  },
  {
    name: "the seen list is trimmed to what is live while the card is closed (a reload shows 99+ again)",
    expect: "v4.8.3: a feed that has not arrived yet does not unsee its notices",
    apply: h => h.replace("return { seen: seen.slice(), fresh: fresh, badge: badge };", "return { seen: seen.filter(function (f) { return have[f]; }), fresh: fresh, badge: badge };"),
  },
  /* final review (22 Nov 2026) */
  {
    name: "a cancelled-trips notice is remembered whole, so it turns new as its departures leave",
    expect: "v4.8.3: a cancelled-trips notice does not turn new just because one of its departures has left",
    apply: h => h.replace("if (p && p.k === 'trips' && Array.isArray(p.list) && p.list.length) return", "if (false) return"),
  },
  {
    name: "a re-translated English text makes a rail notice new",
    expect: "v4.8.3: a new English wording of the same Turkish notice is not new",
    apply: h => h.replace("const text = d.messageTr != null ? d.messageTr : d.message;", "const text = [d.message, d.messageTr];"),
  },
  {
    name: "the wide-screen card is tested with offsetParent (always null for a fixed card)",
    expect: "v4.8.3: on a wide screen the expanded Announcements card counts as open (it is position:fixed)",
    apply: h => h.replace("return !!ann && !folded && ann.getClientRects().length > 0;", "return !!ann && !folded && ann.offsetParent !== null;"),
  },
  {
    name: "a card folded inside the Alerts sheet still marks everything seen",
    expect: "v4.8.3: on a phone a card folded inside the open Alerts sheet does not mark anything seen",
    apply: h => h.replace("if (sheet) return sheet.classList.contains('open') && !folded;", "if (sheet) return sheet.classList.contains('open');"),
  },
  {
    name: "the bus section's \"N new\" counts notices beside a count of groups",
    expect: "v4.8.3: the bus section's \"N new\" counts groups, like the number beside it",
    apply: h => h.replace("const busNew = groups.filter(g => g.items.some(annIsNew)).length;", "const busNew = bus.filter(annIsNew).length;"),
  },
  {
    name: "a trips row is tagged NEW only by its whole-notice fingerprint",
    expect: "v4.8.3: a trips row carries NEW when only its newest departure is unseen",
    apply: h => h.replace("function annIsNew(d) { return annKeys(d).some(function (k) { return annVisitNew.has(k); }); }", "function annIsNew(d) { return annVisitNew.has(annFingerprint(d)); }"),
  },
  {
    name: "the seen list has no cap",
    expect: "v4.8.3: the seen list cannot grow without end",
    apply: h => h.replace(".slice(0, ANN_SEEN_MAX), fresh: fresh, badge: 0 }", ", fresh: fresh, badge: 0 }"),
  },
  {
    name: "the badge counts bus groups, not each bus notice",
    expect: "v4.8.3: the badge counts each bus notice, not each bus group",
    apply: h => h.replace("annSeenStep(rail.concat(ferry, bus), annSeenLoad(), annOpen)", "annSeenStep(rail.concat(ferry, groups.map(g => g.d)), annSeenLoad(), annOpen)"),
  },
  {
    name: "the bottom-bar badge counts every notice again",
    expect: "v4.8.3: the bottom-bar badge shows the unseen count, not the total",
    apply: h => h.replace("mb.hidden = !step.badge; mb.textContent = step.badge > 99 ? '99+' : String(step.badge);", "mb.hidden = !live.length; mb.textContent = String(live.length);"),
  },
  {
    name: "a damaged seen list crashes instead of reading as empty",
    expect: "v4.8.3: a damaged seen list is read as empty",
    apply: h => h.replace("return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string'; }) : [];", "return v;"),
  },
  /* ---- route planner B task 7e (C5): speed trim. Run: MUT_ONLY="routing-b: (7e)" ---- */
  {
    name: 'routing-b: (7e) hard-code an A* speed below the fastest line (M11 72 km/h)',
    expect: 'routing-b: the A* speed bound is at least every edge speed in every city (the heuristic is admissible)',
    apply: h => h.replace(/const FASTEST_KMH = \(\(\) => \{[\s\S]*?\}\)\(\);/, 'const FASTEST_KMH = 30;'),
  },
  {
    name: 'routing-b: (7e) the A* bound reads the map animation speeds again',
    expect: 'routing-b: the A* speed bound comes from the routing speeds, not the map animation (a tight bound expands less)',
    apply: h => h.replace("{ const r = routeRideSpeed(l.ref, l.kind); if(r > m) m = r; }", "{ const r = Math.max(routeRideSpeed(l.ref, l.kind), (KIND[l.kind] && KIND[l.kind].speed) || 0); if(r > m) m = r; }"),
  },
  {
    name: 'routing-b: (7e) a bus stop gets the plain A* estimate again',
    expect: "routing-b: a bus stop's A* estimate is the bus speed or the change off the buses: same routes, fewer stops expanded",
    apply: h => h.replace("return m.kind === 'bus' ? Math.min(r*H_BUS, r + OFF_BUS) : r; };", "return r; };"),
  },
  {
    name: "routing-b: (7e) a bus stop's estimate forgets the way off the buses (no longer a lower bound)",
    expect: "routing-b: a bus stop's A* estimate stays a lower bound: a bus to a fast metro still beats a slower direct tram",
    apply: h => h.replace("return m.kind === 'bus' ? Math.min(r*H_BUS, r + OFF_BUS) : r; };", "return m.kind === 'bus' ? r*H_BUS : r; };"),
  },
  {
    name: "routing-b: (7e) every search shares one stamp, so it sees the last search's done stops",
    expect: "routing-b: a bus stop's A* estimate is the bus speed or the change off the buses: same routes, fewer stops expanded",
    apply: h => h.replace("const S = {}, h = new MinHeap();", "const S = routeXY, h = new MinHeap();"),
  },
  {
    name: 'routing-b: (7e) every search scans for the stops near both ends again',
    expect: 'routing-b: the alternatives look up the stops near both ends once per request, not once per search',
    // V5.2 (B5): routeOptions passes the plan's day as a sixth argument; the mutation still drops only `near`
    apply: h => h.replace("const res = routeXY(o, d, pen, t0, near, day);",   // V5.2 (C4 fix round 1): re-anchored into search()
      "const res = routeXY(o, d, pen, t0, undefined, day);"),
  },
  {
    name: 'routing-b: (7e) the day type builds a new date formatter on every call',
    expect: 'routing-b: the day type builds its date formatter once (a search asks it once per bus line)',
    apply: h => h.replace("(_depDayFmt || (_depDayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', weekday: 'short' })))", "(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', weekday: 'short' }))"),
  },
  {
    name: 'routing-b: (7e) a change reads the wait even when it cannot improve the stop',
    expect: 'routing-b: a change into a stop the search already reached more cheaply does not read its wait',
    apply: h => h.replace("if(vm._ss===S && du + (arr - ru) + XFER_PREF + xferPenalty(um.kind||'rail', vm.kind||'rail') >= vm._sd) continue;", ""),
  },
  {
    name: "routing-b: (7e) the stops-near-a-point flat pre-test is too tight",
    expect: 'routing-b: the stops near a point are exactly the ones within the radius (the quick flat test drops none)',
    apply: h => h.replace("far2 = (radius*1.02)*(radius*1.02);", "far2 = (radius*0.995)*(radius*0.995);"),
  },
  /* ---- route planner B task 7f (C6): review fixes and polish. Run: MUT_ONLY="routing-b: (7f)" ---- */
  {
    name: "routing-b: (7f) a bus-to-ferry change costs the search less than OFF_BUS (the bus-stop estimate overestimates)",
    expect: "routing-b: every way off a bus costs the search at least the change a bus stop's A* estimate assumes",
    apply: h => h.replace("return a && b ? 7 : (a || b) ? 4 : 2;", "return a && b ? 7 : (a || b) ? ((kindA === 'ferry' || kindB === 'ferry') ? 3 : 4) : 2;"),
  },
  {
    name: 'routing-b: (7f) Go mode walks leave out the platform minutes again',
    expect: 'routing-b: Go mode walks include the platform minutes, as the card does',
    apply: h => h.replace("mins:wOut.mins});", "mins:res.oWalk});"),
  },
  {
    name: 'routing-b: (7f) after the timetables re-rank the cards, the old card stays open',
    expect: 'routing-b: when the timetables re-rank the cards, the new fastest card opens unless the rider tapped one',
    apply: h => h.replace("if(optTapGen !== gen && currentOptIdx !== 0) selectOption(0);", "if(false) selectOption(0);"),
  },
  {
    name: "routing-b: (7f) a card tap is not recorded, so the re-rank opens another card over the rider's choice",
    expect: 'routing-b: when the timetables re-rank the cards, the new fastest card opens unless the rider tapped one',
    apply: h => h.replace("()=>{ optTapGen = optsGen; selectOption(+c.dataset.i); }", "()=>{ selectOption(+c.dataset.i); }"),
  },
  {
    name: 'routing-b: (7f) a tap in an earlier search keeps every later search on its first card',
    expect: 'routing-b: when the timetables re-rank the cards, the new fastest card opens unless the rider tapped one',
    apply: h => h.replace("if(optTapGen !== gen && currentOptIdx !== 0)", "if(optTapGen < 0 && currentOptIdx !== 0)"),
  },
  {
    name: 'routing-b: (7f) starting Go is not a choice, so the timetables open another card under the guidance',
    expect: 'routing-b: when the timetables re-rank the cards, the new fastest card opens unless the rider tapped one',
    apply: h => h.replace("optTapGen = optsGen;   // Go guides this card", ""),
  },
  {
    name: 'routing-b: (7f) arrive-by never steps back to the earlier departure',
    expect: 'routing-b: arrive-by on a 30-minute line steps back to the earlier departure when the shifts still arrive late',
    apply: h => h.replace("if(back > 0 && itinPlan(it, s0 - back).end < late.end) s0 -= back;", ""),
  },
  {
    name: 'routing-b: (7f) arrive-by steps back a whole interval (leaves 30 min early and waits at the stop)',
    expect: 'routing-b: arrive-by on a 30-minute line steps back to the earlier departure when the shifts still arrive late',
    apply: h => h.replace("return Math.max(0, ready - (r.board - gap)) + 0.01;", "return gap;"),
  },
  {
    name: 'routing-b: (7f) arrive-by keeps the step back even when it arrives no earlier',
    expect: 'routing-b: arrive-by on a 30-minute line steps back to the earlier departure when the shifts still arrive late',
    apply: h => h.replace("if(back > 0 && itinPlan(it, s0 - back).end < late.end) s0 -= back;", "if(back > 0) s0 -= back;"),
  },
  {
    name: 'routing-b: (7f) arrive-by finds no earlier departure on an operator headway (no list of times)',
    expect: 'routing-b: arrive-by on a 30-minute line steps back to the earlier departure when the shifts still arrive late',
    apply: h => h.replace("return dep.headwayMin > 0 ? dep.headwayMin : null;", "return null;"),
  },
  /* ---- the tourist walk (V6.3, 23 Dec 2026). Run: MUT_ONLY="walk:" ---- */
  { name: 'walk: the closed day follows the phone, not İstanbul', file: 'transit_data/walk.js',
    expect: 'walk rules: what is closed follows the day in İstanbul, whatever zone the phone is in',
    apply: h => h.replace("timeZone:'Europe/Istanbul', year", 'year') },
  { name: 'walk: a price is shown for ever', file: 'transit_data/walk.js',
    expect: 'walk rules: a price or hour past its date is not shown, but a closed day still warns',
    apply: h => h.replace('!!fact && day <= fact.by', '!!fact') },
  { name: 'walk: an old page also hides the closed Tuesday', file: 'transit_data/walk.js',
    expect: 'walk rules: a price or hour past its date is not shown, but a closed day still warns',
    apply: h => h.replace('const shut = !!hol ||', 'const shut = twFresh(s.hours, now.day) && !!hol || twFresh(s.hours, now.day) &&') },
  { name: 'walk: every holiday closes every place', file: 'transit_data/walk.js',
    expect: 'walk rules: holidays close what the official pages say they close, and no more',
    apply: h => h.replace("const hol = h && (s.shutHol || []).some(x => x === h.k || x === k) ? k : null;", 'const hol = h ? k : null;') },
  { name: 'walk: Tuesday closing at Topkapı is lost', file: 'transit_data/walks.json',
    expect: 'walk data: the holidays are the dates on the Diyanet page (2027)',
    apply: h => { const d = JSON.parse(h); d.walks[0].stops.top.shutDays = []; return JSON.stringify(d); } },
  { name: 'walk: a stop claims free entry', file: 'transit_data/walks.json',
    expect: 'walk data: every price and hour names an official page, the day it was read, and runs out 90 days later',
    apply: h => { const d = JSON.parse(h); d.walks[0].stops.gul.text.en += ' Entry is free.'; return JSON.stringify(d); } },
  { name: 'walk: a line for a skipped stop is missing', file: 'transit_data/walks.json',
    expect: 'walk data: a walking line joins every stop to every later one, so any of them can be skipped',
    apply: h => { const d = JSON.parse(h); delete d.walks[0].legs['blue-hag']; return JSON.stringify(d); } },
  { name: 'walk: broken saved progress is trusted', file: 'transit_data/walk.js',
    expect: 'walk rules: saved progress that is broken, foreign or half-written starts a fresh walk',
    apply: h => h.replace("typeof x === 'string' && Object.prototype.hasOwnProperty.call(w.stops, x) && ", '') },
  { name: 'walk: start again wipes at the first tap', file: 'transit_data/walk.js',
    expect: 'walk screen: ticking and skipping move on, are saved, and can be undone',
    apply: h => h.replace("if(act === 'again' && !tourWalk.armed)", 'if(false)') },
  { name: 'walk: closing leaves the map somewhere else', file: 'transit_data/walk.js',
    expect: 'walk screen: opening shows the first stop and the map look; closing gives back the view, the lines and the pins',
    apply: h => h.replace(/ map\.setView\(\{ lat: tourWalk\.back[^;]*;/, '') },
  { name: 'walk: another tab leaves its empty panel open', file: 'transit_data/walk.js',
    expect: 'walk screen: opening another sheet or another tab ends the walk; progress stays',
    apply: h => h.replace(' else if(IS_MOBILE) openSheet(null);', '') },
  { name: 'walk: the app stops while it starts',
    expect: 'walk wiring: the app asks about the walk while it starts, before this file has run',
    apply: h => h.replace('function twShown(){ return !!(tourWalk && tourWalk.on); }', 'const twShown = () => !!(tourWalk && tourWalk.on);') },
  { name: 'walk: every reload opens the link again',
    expect: 'walk screen: a link opens it past the picker and the welcome, from any city, once',
    apply: h => h.replace("q.delete('walk'); ", '') },
  { name: 'walk: not kept for offline use',
    expect: 'walk data: the file is kept for offline use, and the sights it covers point at it',
    apply: h => h.replace('"transit_data/walks.json",', '') },
  { name: 'walk: the Arabic bottom bar lights the wrong button',
    expect: 'bottom bar: in Arabic the marker counts from the right, like the buttons',
    apply: h => h.replace('[dir="rtl"] .mnav-ind{left:auto;right:6px;}', '') },
  /* ---- V6.4: the day total and the way back. Run: MUT_ONLY="walk day:" and "walk way:" ---- */
  { name: 'walk day: a skipped ticket is still paid', file: 'transit_data/walk.js',
    expect: 'day rules: the tickets are the stops they keep; a skipped or closed one is out, an unconfirmed price is named',
    apply: h => h.replace("filter(id => p.skip.indexOf(id) < 0 && (w.stops[id].price", 'filter(id => (w.stops[id].price') },
  { name: 'walk day: the unknown Hagia Sophia ticket is not mentioned', file: 'transit_data/walks.json',
    expect: 'day rules: the tickets are the stops they keep; a skipped or closed one is out, an unconfirmed price is named',
    apply: h => h.replace('"ticket": true,', '') },
  { name: 'walk day: an old exchange rate is shown', file: 'transit_data/day-money.js',
    expect: 'day screen: no internet: the last rate with its date, an old one not at all, and ₺ always',
    apply: h => h.replace('DM_RATE_DAYS = 30', 'DM_RATE_DAYS = 9999') },
  { name: 'walk day: rates are fetched before a currency is picked', file: 'transit_data/day-money.js',
    expect: 'day screen: another currency is asked for once a day, with the same request for everyone, and carries its date',
    apply: h => h.replace('if(!m.v.cur || m.busy', 'if(m.busy') },
  { name: 'walk day: the request tells which currency was picked', file: 'transit_data/day-money.js',
    expect: 'day screen: another currency is asked for once a day, with the same request for everyone, and carries its date',
    apply: h => h.replace("m.data.currencies.join(',')", 'm.v.cur') },
  { name: 'walk way: the location is sent without asking first', file: 'transit_data/walk.js',
    expect: 'way screen: the location is asked for and sent only after they are told and agree; the way is then drawn',
    apply: h => h.replace("if(tourWalk.asked) twBack(); else twWay({ k:'ask' });", 'twBack();') },
  { name: 'walk way: a weak location is sent anyway', file: 'transit_data/walk.js',
    expect: 'way screen: every way it can fail says so, and sends nothing it need not',
    apply: h => h.replace("if(!(acc <= 60)) return 'weak';", '') },
  { name: 'walk way: a late answer is drawn for the wrong stop', file: 'transit_data/walk.js',
    expect: 'way screen: an answer that comes after they moved on is dropped',
    apply: h => h.replace('twShown() && run === tourWalk.run', 'twShown()') },
  { name: 'walk way: the location stays after the walk is closed', file: 'transit_data/walk.js',
    expect: 'way screen: the location is asked for and sent only after they are told and agree; the way is then drawn',
    apply: h => h.replace('if(!geoActive){ geoPos = null; geoLayer.clearLayers(); }', '') },
  { name: 'walk way: a failed try answers every later one', file: 'transit_data/walk.js',
    expect: 'way screen: every way it can fail says so, and sends nothing it need not',
    apply: h => h.replace('Object.keys(footCache).forEach', '[].forEach') },
  /* ---- Extensions on a running line's page (2 Jan 2027). Run: MUT_ONLY="line notes:" ---- */
  { name: 'line notes: a typed note comes back', file: 'transit_data/src/11-line-panel.js',
    expect: 'line notes: no extension is typed by hand any more, and the page uses the sourced list',
    apply: h => h.replace("'M6':{", "'M6':{exp:[{name:'x'}], ") },
  { name: 'line notes: lines already running are listed as extensions', file: 'transit_data/src/11a-planned-panel.js',
    expect: 'line notes: a running line lists its planned extensions from the sourced list, with who-knows-when dates dated',
    apply: h => h.replace('l.partOf === line.ref && !isLive(l)', 'l.partOf === line.ref && isLive(l)') },
  { name: 'line notes: a passed date still reads as coming', file: 'transit_data/src/11a-planned-panel.js',
    expect: 'line notes: an extension whose date has passed says it was due, not that it is coming',
    apply: h => h.replace('late = planOverdue(tg)', 'late = false') },
  /* ---- Tourist mode (V6.5, 24 Dec 2026). Run: MUT_ONLY="tourist:" ---- */
  { name: 'tourist: switching it off leaves its lines on the map', file: 'transit_data/tourist.js',
    expect: 'tourist screen: the button switches it on and off, and off gives the whole map back',
    apply: h => h.replace("tourist.on = false; tourist.trip = null; tmMark();", "tourist.trip = null; tmMark();") },
  { name: 'tourist: its files are fetched for everyone',
    expect: 'tourist screen: it comes back after a reload, opens from a link in any city, and is for İstanbul only',
    apply: h => h.replace("lsStr('irn_tourist') === '1'", "lsStr('irn_tourist') !== '1'") },
  { name: 'tourist: the Guide asks "Visiting İstanbul?" every time',
    expect: 'tourist screen: the first welcome asks "Visiting İstanbul?" once; no leaves the normal map',
    apply: h => h.replace("go.addEventListener('click', () => ask(false));", '') },
  { name: 'tourist: no internet leaves it broken until a reload',
    expect: 'tourist screen: with no internet and no file it says so, stays on the normal map, and can be tried again',
    apply: h => h.replace("tourist.code = null; showToast", 'showToast') },
  { name: 'tourist: today is offered after closing time', file: 'transit_data/tourist.js',
    expect: 'tourist screen: a day that is over is not offered, a holiday is named, and Friday warns about mosques',
    apply: h => h.replace('return x.shut || x.ended;', 'return x.shut;') },
  { name: 'tourist: a ticket for a closed place is counted', file: 'transit_data/tourist.js',
    expect: 'tourist screen: My day warns about a closed place, offers a day when all are open, and adds up lira and euros apart',
    apply: h => h.replace(' && !tmShut(tmP[id], now)).map', ').map') },
  { name: 'tourist: euros are added to the lira', file: 'transit_data/day-money.js',
    expect: 'day total: a ticket priced in euros is kept apart, and joins another currency only with a fresh euro rate',
    apply: h => h.replace('(s, a) => s + (a.tl || 0), 0), eur', '(s, a) => s + (a.tl || a.eur || 0), 0), eur') },
  { name: 'tourist: a trip is found behind a closed sheet', file: 'transit_data/tourist.js',
    expect: 'tourist screen: a place says its price, hours, page, nearest stop and how to get there',
    apply: h => h.replace(" if(IS_MOBILE && tourist.open !== 'planner') openSheet('planner'); return; }", ' return; }') },
  { name: 'tourist: one tap empties My day', file: 'transit_data/tourist.js',
    expect: 'tourist screen: My day warns about a closed place, offers a day when all are open, and adds up lira and euros apart',
    apply: h => h.replace("act === 'clear' && !tourist.armed", 'false') },
  { name: 'tourist: My day trusts a broken record', file: 'transit_data/tourist.js',
    expect: 'tourist rules: My day that is broken, foreign or in the past starts again without losing the good part',
    apply: h => h.replace('Object.prototype.hasOwnProperty.call(places, x) && ', '') },
  { name: 'tourist: a place claims free entry', file: 'transit_data/tourist.json',
    expect: 'tourist data: every word is there in four languages, and nothing is called free',
    apply: h => { const d = JSON.parse(h); d.places.dol.text.en += ' It is free.'; return JSON.stringify(d); } },
  { name: 'tourist: a price lives longer than 90 days', file: 'transit_data/tourist.json',
    expect: 'tourist data: a price, an hour or a closed day names an official page, the day it was read, and runs out 90 days later',
    apply: h => { const d = JSON.parse(h); d.places.dol.price.by = '2027-12-31'; return JSON.stringify(d); } },
  { name: 'tourist: the Maidens Tower sends them to the shore only', file: 'transit_data/tourist.json',
    expect: 'tourist screen: a place says its price, hours, page, nearest stop and how to get there',
    apply: h => { const d = JSON.parse(h); delete d.places.kiz.reach; return JSON.stringify(d); } },
  { name: 'tourist: walking routes are asked for all at once',
    expect: 'walking routes: the shared OSRM server is asked at most once a second',
    apply: h => h.replace('fetchFoot.next=at+1100', 'fetchFoot.next=0') },
  { name: 'tourist: it is not kept for offline use',
    expect: 'tourist: its three files are kept for offline use and asked for by build',
    apply: h => h.replace('"transit_data/tourist.json",', '') },
  /* ---- V6.8: by boat. Run: MUT_ONLY="boats:" ---- */
  { name: 'boats: a boat that lands after the last one home is offered', file: 'transit_data/boat-trips.js',
    expect: 'boats rules: nobody is sent out on a boat that lands after the last one home',
    apply: h => h.replace('last && x.a < last.d', 'last') },
  { name: 'boats: Sunday shows the weekday times', file: 'transit_data/boat-trips.js',
    expect: 'boats rules: Sundays, public holidays and the two religious feasts use the holiday timetable',
    apply: h => h.replace("getUTCDay() === 0 || ", 'getUTCDay() === 9 || ') },
  { name: 'boats: night boats are mixed into the day', file: 'transit_data/boat-trips.js',
    expect: 'boats rules: only boats that stop at both, in that order, and a boat that lands after midnight is not early',
    apply: h => h.replace('if(d >= 300 && ', 'if(') },
  { name: 'boats: boats that left are still listed', file: 'transit_data/boat-trips.js',
    expect: 'boats screen: the islands show the real boats of the day, there and back, and the last one home',
    apply: h => h.replace('day === now.day ? now.min : 0', '0') },
  { name: 'boats: old times are shown as if they were new', file: 'transit_data/boat-trips.js',
    expect: 'boats screen: times and prices too old to trust are not shown, the official page is',
    apply: h => h.replace('const btLate = (x, day) => day > x.by;', 'const btLate = () => false;') },
  { name: 'boats: the islands cost one way only in My day', file: 'transit_data/boat-trips.js',
    expect: 'boats screen: a trip joins My day with its price, the islands as the boat there and back',
    apply: h => h.replace('f.tl * 200', 'f.tl * 100') },
  { name: 'boats: a place from another line can be picked', file: 'transit_data/boat-trips.js',
    expect: 'boats screen: the ordinary Bosphorus ferry shows its boats there and back, and that it can cost less',
    apply: h => h.replace('if(h && (i ? h.to : h.from).indexOf(s) >= 0) ', '') },
  { name: 'boats: a tour that left is still on offer', file: 'transit_data/boat-trips.js',
    expect: 'boats screen: the tours say when, where, for how much and what they pass; one that left says so',
    apply: h => h.replace('now.min > board ?', 'false ?') },
  { name: 'boats: switching Tourist mode off keeps the trip', file: 'transit_data/tourist.js',
    expect: 'boats screen: service notices are counted, every language is complete, and off takes the line away',
    apply: h => h.replace('tourist.on = false; tourist.trip = null; tmMark();', 'tourist.on = false; tmMark();') },
  { name: 'boats: a price lives longer than 90 days', file: 'transit_data/boats.json',
    expect: 'boats data: every time and price names the page of the operator, the day it was read, and runs out 90 days later',
    apply: h => { const d = JSON.parse(h); d.fare.by = '2027-12-31'; return JSON.stringify(d); } },
  { name: 'boats: the line is drawn across the land', file: 'transit_data/boats.json',
    expect: 'boats data: the lines on the map start and end at their piers and keep to the water',
    apply: h => { const d = JSON.parse(h), p = d.routes.long.p; d.routes.long.p = [p[0], p[p.length - 1]]; return JSON.stringify(d); } },
  { name: 'boats: the script copies timetables that were commented out', file: 'transit_data/boat-times.cjs',
    expect: 'boats script: it reads the operator’s tables, skips the old ones in comments and stops at a page it does not understand',
    apply: h => h.replace("const out = []; let d = null, t = null;\n  for (const m of html.replace(/<!--[\\s\\S]*?-->/g, '')", "const out = []; let d = null, t = null;\n  for (const m of html") },
  { name: 'boats: they are not kept for offline use',
    expect: 'tourist: its three files are kept for offline use and asked for by build',
    apply: h => h.replace('"transit_data/boats.json",', '') },
  /* ---- V6.6: the second walk, and long comments on one line. Run: MUT_ONLY="walks:" and "slim:" ---- */
  { name: 'walks: the second one wipes the first', file: 'transit_data/walk.js',
    expect: 'walk rules: each walk keeps its own progress, and a record from before there were two is still read',
    apply: h => h.replace(".filter(x => x.walk !== p.walk).map(", ".filter(x => false).map(") },
  { name: 'walks: a sight opens the wrong one', file: 'transit_data/walk.js',
    expect: 'walk screen: a stop opens the walk it is on, and opening the other walk swaps them without losing a tick',
    apply: h => h.replace(': all.find(has); if(!w) return;', ': all[0]; if(!w) return;') },
  { name: 'walks: euro tickets are left out of the day', file: 'transit_data/walk.js',
    expect: "day total: the walk's euro tickets are in it, and a closed museum is not",
    apply: h => h.replace(', tl: x.tl, eur: x.eur }))', ', tl: x.tl }))') },
  { name: 'walks: the museum is open on Monday', file: 'transit_data/walks.json',
    expect: 'walk data: Beyoğlu and Galata keeps the days and prices its pages give (read 25 Dec 2026)',
    apply: h => { const d = JSON.parse(h); d.walks[1].stops.mev.shutDays = []; return JSON.stringify(d); } },
  { name: 'walks: My day knows the first walk only', file: 'transit_data/tourist.js',
    expect: 'tourist screen: both walks are listed, each place opens its own, and the Walks row in Layers leads to the list',
    apply: h => h.replace('...tourWalk.data.walks.map(w => w.stops)', 'tourWalk.data.walks[0].stops') },
  { name: 'walks: no link to the second one',
    expect: 'walk screen: a link opens it past the picker and the welcome, from any city, once',
    apply: h => h.replace("['old-city', 'beyoglu', 'bazaars'].indexOf(id)", "['old-city'].indexOf(id)") },
  { name: 'walks: hours are made up for a day the page leaves out', file: 'transit_data/walk.js',
    expect: 'walk rules: a place with other hours on other days shows those of today, and none on a day its page leaves out',
    apply: h => h.replace('return d && Object.assign({}, h, { o: d[0], c: d[1] });', 'return h;') },
  { name: 'walks: Tourist mode closes the walk a link opened', file: 'transit_data/tourist.js',
    expect: 'tourist screen: both walks are listed, each place opens its own, and the Walks row in Layers leads to the list',
    apply: h => h.replace('if(walk) twOpen(walk[0], walk[1]);', '') },
  /* ---- V6.7: the bazaars walk, which shares two stops with the Old City walk ---- */
  { name: 'walks: a shared stop is left as a name', file: 'transit_data/walk.js',
    expect: 'walk screen: a shared stop opens the walk that usually goes there, or stays on the open one, and its tick belongs to one walk',
    apply: h => h.replace("if(typeof w.stops[k] === 'string')", 'if(false)') },
  { name: 'walks: a shared stop leaves the open walk', file: 'transit_data/walk.js',
    expect: 'walk screen: a shared stop opens the walk that usually goes there, or stays on the open one, and its tick belongs to one walk',
    apply: h => h.replace('twShown() && has(tourWalk.w) ? tourWalk.w : all.find(has)', 'all.find(has)') },
  { name: 'walks: the Grand Bazaar opens a walk that skips it', file: 'transit_data/walk.js',
    expect: 'walk screen: a shared stop opens the walk that usually goes there, or stays on the open one, and its tick belongs to one walk',
    apply: h => h.replace("x.routes[x === tourWalk.w && twShown() ? tourWalk.p.route : 'main'].stops.indexOf(stop) >= 0", 'stop in x.stops') },
  { name: 'walks: a line goes through the closed Grand Bazaar', file: 'transit_data/walks.json',
    expect: 'walk data: the bazaars walk keeps the days its pages give, and shares two stops without a second copy of their facts',
    apply: h => { const d = JSON.parse(h); d.walks[2].legs['sah-rus'].p.splice(3, 0, [41.0108, 28.9674]); return JSON.stringify(d); } },
  { name: 'walks: Sunday offers no way without the Grand Bazaar', file: 'transit_data/walks.json',
    expect: 'walk screen: on Sunday the bazaars walk offers the way without the Grand Bazaar, and on Friday it warns without naming mosques of another walk',
    apply: h => { const d = JSON.parse(h); delete d.walks[2].routes.nogb; return JSON.stringify(d); } },
  { name: 'walks: Friday names the mosques of another walk', file: 'transit_data/walks.json',
    expect: 'walk screen: on Sunday the bazaars walk offers the way without the Grand Bazaar, and on Friday it warns without naming mosques of another walk',
    apply: h => h.replace('See the mosques on this walk', 'See Hagia Sophia and the Blue Mosque') },
  { name: 'slim: the page ships every comment in full again',
    expect: 'slim: the page is built with it',
    apply: h => h.replace('/* ==WALK-START== */', m => m + '\n/* why\n   and more */'.repeat(60)) },
  /* ---- the Updates page and the version number (23 Dec 2026). Run: MUT_ONLY="updates:" ---- */
  { name: 'updates: the version stays behind the notes',
    expect: 'updates: the version the app shows is the newest entry of the update notes, and is typed nowhere else',
    apply: h => h.replace(/textContent = 'V[\d.a-z]+' \+ ' · ' \+ BUILD/, "textContent = 'V6.0' + ' · ' + BUILD") },
  { name: 'updates: a note lost its Arabic', file: 'transit_data/updates.json',
    expect: 'updates: every note is complete: a version, a date, newest first, and all four languages',
    apply: h => { const u = JSON.parse(h); u.versions[1].items[0].x.ar = ''; return JSON.stringify(u); } },
  { name: 'updates: the private AI test is announced to everyone', file: 'transit_data/src/22h-updates.js',
    expect: 'updates: what only the developer mode has is shown only in developer mode',
    apply: h => h.replace('updList.filter(v => !v.dev || devOn())', 'updList') },
  { name: 'updates: NEW never goes out', file: 'transit_data/src/22h-updates.js',
    expect: 'updates: NEW stays lit until the page has been opened, and a developer-only release does not light it for riders',
    apply: h => h.replace("localStorage.setItem('irn_upd_seen', updNewest())", "localStorage.setItem('irn_upd_seen', '')") },
  { name: 'updates: Back leaves the page open', file: 'transit_data/src/21-history.js',
    expect: 'updates: it sits in App & data, closes with Escape and Back, holds the focus, and is kept offline',
    apply: h => h.replace("close:() => closeUpdates()", "close:() => {}") },
  { name: 'updates: Data & sources is shown to everyone', file: 'transit_data/app.template.html',
    expect: 'updates: Data & sources is for developer mode only, and the licences stay public',
    apply: h => h.replace('html:not(.dev-on) #provRow,', 'html:not(.dev-on) #provRowX,') },
  { name: 'updates: an app change without a note is let through', file: 'transit_data/testkit/check-update-note.cjs',
    expect: 'updates: a pull request that changes the app without a note is refused; data, tests and jobs are not',
    apply: h => h.replace('files.some(isApp) && before === now', 'false') },
  /* ---- wheelchair tags in the app (23 Dec 2026). Run: MUT_ONLY="stepfree:" ---- */
  { name: 'stepfree: a tag hides İBB\'s lifts', file: 'transit_data/src/05-stations.js',
    expect: 'stepfree: a tag never hides the lifts İBB counts at that station',
    apply: h => h.replace('if(rec || tag) accByStation.set(f, rec || tag);', 'if(rec || tag) accByStation.set(f, tag || rec);') },
  { name: 'stepfree: tags match by part of a name', file: 'transit_data/src/05-stations.js',
    expect: 'stepfree: a tag counts only for the station with that very name',
    apply: h => h.replace("const recs = official.map(r=>{", "const recs = ACCESS_RAW.map(r=>({lines:[...stationList].flatMap(c=>[...c.lines]).map(l=>l.replace(/[AB]$/,'')),...r})).map(r=>{") },
  { name: 'stepfree: part of a name is enough without a line in common', file: 'transit_data/src/05-stations.js',
    expect: 'stepfree: a match by part of the name needs a line in common',
    apply: h => h.replace("if(only && [...c.lines].some(l=>only.lines.includes(l.replace(/[AB]$/,'')))) rec=only;", 'if(only) rec=only;') },
  { name: 'stepfree: a street-level stop keeps İBB\'s "no lifts" answer', file: 'transit_data/src/05-stations.js',
    expect: 'stepfree: where İBB counts no lift, a street-level stop tagged "yes" is step-free',
    apply: h => h.replace('if(rec && tag && !(rec.elevators>0)) rec=', 'if(false) rec=') },
  { name: 'stepfree: entries that disagree are used', file: 'transit_data/fetch-accessibility.cjs',
    expect: 'stepfree: OpenStreetMap entries of one name that disagree are not used',
    apply: h => h.replace('if (w.disagree) wc.delete(key);', '') },
  { name: 'stepfree: Prefer step-free crashes before a station card was opened', file: 'transit_data/src/07-routing.js',
    expect: 'stepfree: "Prefer step-free" works in a route search before any station card was opened',
    apply: h => h.replace('const r=accFor(name); return', 'const r=accByStation.get(fold(name)); return') },
  { name: 'stepfree: the assistant calls "limited" not step-free', file: 'transit_data/src/19-assistant.js',
    expect: 'stepfree: the assistant reads the same record as the station card, and never calls "limited" or unknown "not step-free"',
    apply: h => h.replace('acc.stepFree === false ? svgEsc(t("aiAccNot"))', 'true ? svgEsc(t("aiAccNot"))') },
  { name: 'stepfree: the shipped tags are gone', file: 'transit_data/accessibility.json',
    expect: 'stepfree: the shipped data: tags are there, and no station with lifts says it is not step-free',
    apply: h => JSON.stringify(JSON.parse(h).filter(r => r.elevators != null).map(r => ({ ...r, wheelchair: null }))) },
  /* ---- the monthly accessibility job (23 Dec 2026). Run: MUT_ONLY="access:" ---- */
  { name: 'access: the old wheelchair tags are dropped when OpenStreetMap is busy', file: 'transit_data/fetch-accessibility.cjs',
    expect: 'access: when OpenStreetMap does not answer, the wheelchair tags and stations of the last good run are kept',
    apply: h => h.replace("for (const r of prev || []) if (r.wheelchair)", "for (const r of []) if (r.wheelchair)") },
  { name: 'access: old tags outlive a new answer', file: 'transit_data/fetch-accessibility.cjs',
    expect: 'access: when OpenStreetMap does answer, its new tags replace the old ones, and a tag that is gone is gone',
    apply: h => h.replace("  if (!osm) {\n    osm = new Map();", "  if (true) {\n    osm = new Map(osm || []);").replace("  if (!osm) {\r\n    osm = new Map();", "  if (true) {\r\n    osm = new Map(osm || []);") },
  { name: 'access: İBB not answering counts as a bug, so it emails every month', file: 'transit_data/fetch-accessibility.cjs',
    expect: 'access: İBB out of reach (no connection, 429, 5xx, a block page) is retried, then ends as "out of reach"',
    apply: h => h.replace("throw outOfReach('İBB: ' + netReason(e))", "throw new Error('İBB: ' + netReason(e))") },
  { name: 'access: an İBB answer with no stations is accepted', file: 'transit_data/fetch-accessibility.cjs',
    expect: 'access: a moved dataset or an answer with no stations is a genuine failure, so it still emails',
    apply: h => h.replace("if (!map.size) throw", "if (false) throw") },
  { name: 'access: a far shorter İBB list is accepted', file: 'transit_data/fetch-accessibility.cjs',
    expect: 'access: a far shorter İBB list than the one held is refused',
    apply: h => h.replace("if (count < had * 0.8) throw", "if (false) throw") },
  { name: 'access: an empty OpenStreetMap answer wipes the tags', file: 'transit_data/fetch-accessibility.cjs',
    expect: 'access: the run writes nothing and exits 2 when İBB is out of reach; writes with the old tags when only OpenStreetMap is',
    apply: h => h.replace("if (!tags.size) tags = null;", "") },
  { name: 'access: the workflow rebuilds and commits although nothing was fetched', file: '.github/workflows/accessibility.yml',
    expect: 'access: OpenStreetMap is asked through the shared client, and the workflow makes "out of reach" a warning',
    apply: h => h.replace("reached=false", "reached=true") },
  /* ---- route planner B final-review fixes. Run: MUT_ONLY="routing-b: (final)" ---- */
  {
    name: 'routing-b: (final) Clear leaves the search running, so its warm-up draws the cleared trip back',
    expect: 'routing-b: a search the rider left (Clear, clear route, the Adventure tab) is not redrawn when its timetables arrive',
    /* V5.2 Task 8: retargeted. Task 3 gave Clear a second guard: dropTrip() empties currentOpts, and the warm-up already gives up
       when the cards it started with are gone (currentOpts.length !== opts.length), and only runRoute fills them again, bumping
       optsGen in the same tick. So dropping abandonSearch() ALONE cannot redraw the trip any more (an equivalent mutant; the
       other half, dropTrip alone, is the "v5.2: Clear keeps the trip cards" row). The defect named here, Clear leaving the
       search running so its warm-up draws the cleared trip back, now needs both guards gone. */
    /* V6.0.1: the Clear button's work moved into clearTrip(), where both guards now sit on their own line */
    apply: h => h.replace("abandonSearch(); dropTrip();   // the warm-up of the cleared search", "// the warm-up of the cleared search"),
  },
  {
    name: 'routing-b: (final) switching planner tab leaves the search running, so its warm-up wipes the Adventure drawing',
    expect: 'routing-b: a search the rider left (Clear, clear route, the Adventure tab) is not redrawn when its timetables arrive',
    apply: h => h.replace("++routeToken; abandonSearch();         // the trip search", "++routeToken;         // the trip search"),
  },
  {
    name: 'routing-b: (final) leaving a search does not end it (abandonSearch does nothing)',
    expect: 'routing-b: a search the rider left (Clear, clear route, the Adventure tab) is not redrawn when its timetables arrive',
    apply: h => h.replace("function abandonSearch(){ ++optsGen; }", "function abandonSearch(){}"),
  },
  /* ---- route planner B task 7f2: the missing hubs. Run: MUT_ONLY="routing-b: (7f2)" ---- */
  {
    name: 'routing-b: (7f2) the Metrobüs stop "Uzunçayır" drops out of the Ünalan hub',
    expect: 'routing-b: (7f2) the missing hubs, as the data spells them, are recognised',
    apply: h => h.replace("unalan:       ['Ünalan', 'Uzunçayır'],", "unalan:       ['Ünalan'],"),
  },
  {
    name: 'routing-b: (7f2) the Altunizade hub is left out',
    expect: 'routing-b: (7f2) the missing hubs, as the data spells them, are recognised',
    apply: h => h.replace("altunizade:   ['Altunizade'],", ""),
  },
  {
    name: 'routing-b: (7f2) M1A\'s "Bakırköy-İncirli" drops out of the İncirli hub',
    expect: 'routing-b: (7f2) the missing hubs, as the data spells them, are recognised',
    apply: h => h.replace("incirli:      ['İncirli', 'Bakırköy-İncirli'],", "incirli:      ['İncirli'],"),
  },
  {
    name: 'routing-b: (7f2) M3\'s "Özgürlük Meydanı" drops out of the Bakırköy hub',
    expect: 'routing-b: (7f2) the missing hubs, as the data spells them, are recognised',
    apply: h => h.replace("bakirkoy:     ['Bakırköy', 'Özgürlük Meydanı'],", "bakirkoy:     ['Bakırköy'],"),
  },
  {
    name: 'routing-b: (7f2) the Kağıthane hub is left out',
    expect: 'routing-b: (7f2) a change at a missing hub is timed by its hub class',
    apply: h => h.replace("kagithane:    ['Kağıthane'],", ""),
  },
  {
    name: 'routing-b: (7f2) the Halkalı hub is left out',
    expect: 'routing-b: (7f2) the missing hubs, as the data spells them, are recognised',
    apply: h => h.replace("halkali:      ['Halkalı'],", ""),
  },
  {
    name: 'routing-b: (7f2) the Söğütlüçeşme hub is left out',
    expect: 'routing-b: (7f2) the missing hubs, as the data spells them, are recognised',
    apply: h => h.replace("sogutlucesme: ['Söğütlüçeşme'],", ""),
  },
  {
    name: 'routing-b: (7f2) M1A\'s "Bakırköy-İncirli" is filed under the Bakırköy hub (two hubs made one)',
    expect: 'routing-b: (7f2) a change at a missing hub is timed by its hub class',
    apply: h => h.replace("bakirkoy:     ['Bakırköy', 'Özgürlük Meydanı'],", "bakirkoy:     ['Bakırköy', 'Özgürlük Meydanı', 'Bakırköy-İncirli'],"),
  },
  {
    name: 'routing-b: (7f2) a change between two underground lines in a hub takes the 4.5 surface time',
    expect: 'routing-b: (7f2) a change at a missing hub is timed by its hub class',
    apply: h => h.replace("if(deepA && deepB) return Math.max(3.0, walk);", "if(deepA && deepB) return Math.max(4.5, walk);"),   // V5.2 Task 8: re-anchored (A1 floors the hub time at the walk)
  },
  {
    name: 'routing-b: (7f2) Marmaray Halkalı is listed as a deep station (M11 <-> Marmaray becomes 3.0)',
    expect: 'routing-b: (7f2) a change at a missing hub is timed by its hub class',
    apply: h => h.replace("['Kazlıçeşme', 'Yenikapı', 'Sirkeci', 'Üsküdar', 'Ayrılık Çeşmesi']", "['Kazlıçeşme', 'Yenikapı', 'Sirkeci', 'Üsküdar', 'Ayrılık Çeşmesi', 'Halkalı']"),
  },
  /* ---- route planner B G6 fix: the Metrobüs poles' walking links. Run: MUT_ONLY="routing-b: (G6)" ---- */
  {
    name: 'routing-b: (G6) the poles\' links are never made into change edges (7b as it was)',
    expect: 'routing-b: (G6) a street stop crowded with lines still links to the Metrobüs station through the İETT pole, by one real walk',
    apply: h => h.replace("bridgeStations(poles, poleLinks);", ""),
  },
  {
    name: 'routing-b: (G6) the skipped lines\' stops are not kept as poles',
    expect: 'routing-b: (G6) with the real bus data, the Metrobüs stations keep their street-bus links (31 of 44 had none after 7b)',
    apply: h => h.replace("for(const s of line.stops) poles.push({ lat:s[0], lng:s[1], ref:line.ref }); return;", "return;"),
  },
  {
    name: 'routing-b: (G6) a street stop never links to a pole from its own list (only the poles\' lists count)',
    expect: 'routing-b: (G6) with the real bus data, the Metrobüs stations keep their street-bus links (31 of 44 had none after 7b)',
    apply: h => h.replace("if(poles.length) poleNear(m, k, cands);", ""),
  },
  {
    name: 'routing-b: (G6) poles at one spot (34B beside 34BZ) are not one group',
    expect: 'routing-b: (G6) with the real bus data, the Metrobüs stations keep their street-bus links (31 of 44 had none after 7b)',
    apply: h => h.replace("for(const [p, , q] of links) if(q >= 0) up[root(p)] = root(q);", ""),
  },
  {
    name: 'routing-b: (G6) the bridged walk is timed as the two walks via the pole (station to pole metres added)',
    expect: 'routing-b: (G6) a street stop crowded with lines still links to the Metrobüs station through the İETT pole, by one real walk',
    // V5.2 (D3): the bridge's edge is made by the shared walkLink now; the mutation adds the station-to-pole 56 m to its metres
    apply: h => h.replace("walkLink(b, s, metersBetween([a.lat,a.lng],[c.lat,c.lng]));", "walkLink(b, s, metersBetween([a.lat,a.lng],[c.lat,c.lng])+56);"),
  },
  /* ---- V5.2 (route-planner follow-ups). Run: MUT_ONLY="v5.2:" ---- */
  {
    name: 'v5.2: a hub change is shorter than its walk again',
    expect: 'v5.2: a hub change is never shorter than its street walk',
    apply: h => h.replace('if(deepA && deepB) return Math.max(3.0, walk);', 'if(deepA && deepB) return 3.0;').replace('if(deepA || deepB) return Math.max(4.5, walk);', 'if(deepA || deepB) return 4.5;'),
  },
  {
    name: 'v5.2: the destination walk says "to the platform" again',
    expect: 'v5.2: the walk to the destination says "from the platform"',
    apply: h => h.replace("t(s.dest ? 'walkInclAccessOut' : 'walkInclAccess')", "t('walkInclAccess')"),
  },
  {
    name: 'v5.2: the Turkish walk label is Yürü again',
    expect: 'v5.2: the Turkish walk card says Yürüyerek',
    apply: h => h.replace('optWalkOnly:"Yürüyerek"', 'optWalkOnly:"Yürü"'),
  },
  {
    name: 'v5.2: Clear keeps the trip cards, so a language change or a time reflow redraws it',
    expect: 'v5.2: a language change after Clear does not bring the cleared trip back',
    apply: h => h.replace("abandonSearch(); dropTrip();   // the warm-up", "abandonSearch();   // the warm-up"),
  },
  {
    name: 'v5.2: a language change on the Adventure tab draws the trip over it',
    expect: 'v5.2: a language change on the Adventure tab does not draw the trip over it',
    apply: h => h.replace("if(plannerMode==='trip' && currentOpts && currentOpts.length){", "if(currentOpts && currentOpts.length){"),
  },
  {
    name: 'v5.2: Go joins two far-apart rides with no walk step again',
    expect: 'v5.2: Go shows the walk between two rides that a dropped bus hop left',
    apply: h => h.replace('if(gap>150){', 'if(gap>1e9){'),
  },
  {
    name: 'v5.2: Go adds a walk step to every change, even on the same platform',
    expect: 'v5.2: a same-platform change gets no extra walk step',
    apply: h => h.replace('if(gap>150){', 'if(gap>=0){'),
  },
  {
    name: 'v5.2: Go says only "walk to" at a change, with no line to take',
    expect: 'v5.2: the Go walk at a change still says which line to take',
    apply: h => h.replace("badge=st.ref; sub+=` · ${t('take')} ${st.ref}`;", "sub+='';"),
  },
  {
    name: 'v5.2: Go times a hub walk by the street alone, below the hub floor',
    expect: 'v5.2: a hub change Go walks shows the card change minutes, the hub floor included',
    // V5.2 (final review): re-anchored, Go times the change with changeWalkMin now
    apply: h => h.replace('changeWalkMin(a.name,a.kind,a.ref,pm[i].name,pm[i].kind,pm[i].ref,gap), ref, bus});', 'gap*WALK_DETOUR/WALK, ref, bus});'),
  },
  {
    name: 'v5.2: a chosen time earlier than now is planned on today\'s service again',
    expect: "v5.2: a departure time earlier than now is tomorrow's service",
    apply: h => h.replace('if (!tomorrow) return weekdayType(todayWd);', 'return weekdayType(todayWd);'),
  },
  {
    name: 'v5.2: the search takes its day from its own anchor, so arrive-by set just before the time flips to tomorrow',
    expect: 'v5.2: arrive-by 09:00 set at 08:50 is today',
    apply: h => h.replace('const res = routeXY(o, d, pen, t0, near, day);',   // V5.2 (C4 fix round 1): re-anchored into search()
      "const res = routeXY(o, d, pen, t0, near, planDayType({ mode:'depart', min:t0 }, nowIstanbulMin(), istWeekday()));"),
  },
  {
    name: 'v5.2: "now" with a leftover minute is planned as tomorrow',
    expect: 'v5.2: "now" is today',
    apply: h => h.replace("const tomorrow = !!(when && when.mode !== 'now' && when.min != null && when.min < nowMin);",
      'const tomorrow = !!(when && when.min != null && when.min < nowMin);'),
  },
  {
    name: 'v5.2: the timeline asks for today\'s departures whatever day is planned',
    expect: 'v5.2: the timeline reads its departures on the planned day',
    apply: h => h.replace('toLat: s.toLat, toLng: s.toLng, day });', 'toLat: s.toLat, toLng: s.toLng });'),
  },
  {
    name: 'v5.2: a card forgets the day it was searched on, so a redraw after the chosen minute moves it to tomorrow',
    expect: 'v5.2: a plan keeps the day it was searched on when it is redrawn later',
    // V5.2 (final review): re-anchored, the card stamps the choice it was searched with too
    apply: h => h.replace('opts.forEach(x => { fillSiblings(x.it); x.it.dayType = day; x.it.dayWhen = when; });', 'opts.forEach(x => { fillSiblings(x.it); });'),
  },
  {
    name: 'v5.2: the timeline decides the day again on every redraw',
    expect: 'v5.2: a plan keeps the day it was searched on when it is redrawn later',
    // V5.2 (final review): re-anchored, the searched day now also needs the same Now / Depart / Arrive choice
    apply: h => h.replace('const day = useRouteDay((it.dayType && sameWhen) ? it.dayType : planDay());', 'const day = useRouteDay(planDay());'),
  },
  {
    name: 'v5.2: the detour filter measures from card 1 again, in the loop and after it',
    expect: 'v5.2: the detour filter measures from the fastest card, not card 1',
    apply: h => h.replace('optDoor({ it }) > 2.2 * Math.min(...opts.map(optDoor))', 'optDoor({ it }) > 2.2 * optDoor(opts[0])')
      .replace('const best=Math.min(...opts.map(optDoor));', 'const best=optDoor(opts[0]);'),
  },
  {
    name: 'v5.2: a slow card is dropped only after the loop, so it still uses up a slot',
    expect: 'v5.2: a dropped slow card frees its slot for another search',
    apply: h => h.replace('if(opts.length && optDoor({ it }) > 2.2 * Math.min(...opts.map(optDoor))){ if(!single){ counted++; if(++slowRun >= 2) break; } continue; }', ''),   // V5.2 (C4 fix round 1): re-anchored
  },
  {
    name: 'v5.2: the final detour pass measures from card 1, so a slow card kept before a faster one stays',
    expect: 'v5.2: the detour filter measures from the fastest card, not card 1',
    apply: h => h.replace('const best=Math.min(...opts.map(optDoor));', 'const best=optDoor(opts[0]);'),
  },
  {
    name: 'v5.2: alternatives penalise every line found so far again, never one line at a time',
    expect: 'v5.2: avoiding one line at a time finds an alternative that shares the first line',
    apply: h => h.replace('oneLine = lines.filter(r => !(penalty.size === 1 && penalty.has(r)));', 'oneLine = [];'),
  },
  {
    name: 'v5.2: a penalised search forgets the lines the rider avoided',
    expect: 'v5.2: a one-line search never brings back a line the rider avoided',
    apply: h => h.replace('const noLine = tripAvoidLines.size ? tripAvoidLines : null;', 'const noLine = (tripAvoidLines.size && !pen) ? tripAvoidLines : null;'),
  },
  {
    name: 'v5.2: a penalised search rides track a notice closes',
    expect: 'v5.2: a one-line search never brings back a line the rider avoided',
    apply: h => h.replace("if(nrEdges && nrEdges.has(u + '>' + e.to)) continue;", "if(nrEdges && !pen && nrEdges.has(u + '>' + e.to)) continue;"),
  },
  {
    name: 'v5.2: a penalised search forgets the modes the rider avoided',
    expect: 'v5.2: a one-line search never brings back a line the rider avoided',
    apply: h => h.replace('const avoid = avoidModes.size ? avoidModes : null;', 'const avoid = (avoidModes.size && !pen) ? avoidModes : null;'),
  },
  {
    name: 'v5.2: one-line searches run on past the time budget',
    expect: 'v5.2: one-line searches stay inside the time budget and the ceiling',
    apply: h => h.replace('if((opts.length >= 1 || walked) && elapsed() > ALT_BUDGET_MS) break;',
      'if((opts.length >= 1 || walked) && elapsed() > ALT_BUDGET_MS && !(oneLine && oneLine.length)) break;'),
  },
  {
    name: 'v5.2: one-line searches do not count against the search ceiling',
    expect: 'v5.2: one-line searches stay inside the time budget and the ceiling',
    apply: h => h.replace('const single = (oneLine && oneLine.length) ? oneLine.shift() : null;',
      'const single = (oneLine && oneLine.length) ? (k--, oneLine.shift()) : null;'),
  },
  {
    name: 'v5.2: a slow result dropped by the 2.2x filter does not count, so slow results keep the loop going',
    expect: 'v5.2: slow results still count, so the search stops at the counted bound',
    apply: h => h.replace('{ if(!single){ counted++; if(++slowRun >= 2) break; } continue; }', '{ if(!single){ if(++slowRun >= 2) break; } continue; }'),
  },
  {
    name: 'v5.2: slow results in a row never end the refills',
    expect: 'v5.2: two slow results in a row end the refills',
    apply: h => h.replace('if(++slowRun >= 2) break;', '++slowRun;'),
  },
  {
    name: 'v5.2: a kept result does not start the slow count again',
    expect: 'v5.2: two slow results in a row end the refills',
    apply: h => h.replace('if(!single) slowRun = 0;', ''),
  },
  {
    name: 'v5.2: every search is run again even when its answer cannot change',
    expect: 'v5.2: a search whose answer cannot change is not run again',
    apply: h => h.replace('if(same) return a.res;', ''),
  },
  {
    name: 'v5.2: a stored answer is reused even when the new penalty adds a line it rides',
    expect: 'v5.2: a search whose answer cannot change is not run again',
    apply: h => h.replace('if(!a.pen.has(x) && a.refs.has(x)){ same = false; break; }', ''),
  },
  {
    name: 'v5.2: a one-line card goes in front of card 1',
    expect: "v5.2: a 02:00 search keeps V5.0's first card",
    apply: h => h.replace('opts = mergeDuplicates(opts.concat([{ res: it.res || res, it, sig }]));',
      'opts = mergeDuplicates(single ? [{ res: it.res || res, it, sig }].concat(opts) : opts.concat([{ res: it.res || res, it, sig }]));'),
  },
  /* Task 7 (D3): the stations' own walking lists */
  {
    name: 'v5.2: stations make no list of their own again (18 Metrobüs stations without a street bus)',
    expect: 'v5.2: every Metrobüs station has a street-bus walk link',
    apply: h => h.replace("const m=nodeMeta[k]; if(!STATION_LIST_KINDS.has(m.kind)) continue;", "const m=nodeMeta[k]; if(!STATION_LIST_KINDS.has(m.kind) || m) continue;"),
  },
  {
    name: 'v5.2: every station makes its own list again, subway and Marmaray included (fix round 1)',
    expect: 'v5.2: only Metrobüs, tram and ferry stations make their own walking list',
    apply: h => h.replace("const m=nodeMeta[k]; if(!STATION_LIST_KINDS.has(m.kind)) continue;", "const m=nodeMeta[k]; if(m.kind==='bus') continue;"),
  },
  {
    name: 'v5.2: subway stations make their own list too',
    expect: 'v5.2: only Metrobüs, tram and ferry stations make their own walking list',
    apply: h => h.replace("const STATION_LIST_KINDS = new Set(['metrobus', 'tram', 'ferry']);", "const STATION_LIST_KINDS = new Set(['metrobus', 'tram', 'ferry', 'subway']);"),
  },
  {
    name: 'v5.2: only the Metrobüs makes its own list (trams and ferries left out)',
    expect: 'v5.2: only Metrobüs, tram and ferry stations make their own walking list',
    apply: h => h.replace("const STATION_LIST_KINDS = new Set(['metrobus', 'tram', 'ferry']);", "const STATION_LIST_KINDS = new Set(['metrobus']);"),
  },
  {
    name: 'v5.2: a station\'s list counts stops, not distinct lines (two directions of one line take two slots)',
    expect: 'v5.2: station links are real metres',
    apply: h => h.replace("if(refs.has(r)) continue; refs.add(r);", "refs.add(k2);"),
  },
  {
    name: 'v5.2: a station links a stop again that its own list already reached',
    expect: 'v5.2: station links are real metres',
    apply: h => h.replace("if(!G[k].some(e => e.to===k2)) walkLink(k, k2, dd);", "walkLink(k, k2, dd);"),
  },
  {
    name: 'v5.2: a station link is timed as half its real walk',
    expect: 'v5.2: station links are real metres',
    apply: h => h.replace("if(!G[k].some(e => e.to===k2)) walkLink(k, k2, dd);", "if(!G[k].some(e => e.to===k2)) walkLink(k, k2, dd/2);"),
  },
  {
    name: 'v5.2: a station link claims no metres at all (an instant walk)',
    expect: 'v5.2: the A* lower bound still holds with the new links',
    apply: h => h.replace("if(!G[k].some(e => e.to===k2)) walkLink(k, k2, dd);", "if(!G[k].some(e => e.to===k2)) walkLink(k, k2, 0);"),
  },
  {
    name: 'v5.2: the walk links take 4 per list, not 5',
    expect: 'v5.2: station links are real metres',
    apply: h => h.replace('const WALK_LINK_M = 170, WALK_LINKS_PER_STOP = 5;', 'const WALK_LINK_M = 170, WALK_LINKS_PER_STOP = 4;'),
  },
  {
    name: 'v5.2: the walk links reach 150 m, not 170 m',
    expect: 'v5.2: station links are real metres',
    apply: h => h.replace('const WALK_LINK_M = 170, WALK_LINKS_PER_STOP = 5;', 'const WALK_LINK_M = 150, WALK_LINKS_PER_STOP = 5;'),
  },
  {
    name: 'v5.2: a station with no bus stop near it stops the graph build',
    expect: 'v5.2: thin-data cities still build',
    apply: h => h.replace("if(!c.length) continue;", "if(!c.length) throw new Error('no bus stop near ' + m.name);"),
  },
  {
    name: 'v5.2: step-free no longer keeps the short bus (onto a station-side link)',
    expect: 'v5.2: step-free keeps the short bus onto a station-side walk link',
    apply: h => h.replace("if(stepFree || !leg || !leg.bus", "if(!leg || !leg.bus"),
  },
  /* V5.2 final-review fixes */
  {
    name: 'v5.2: Go rides the one-stop station between two changes again ("take T1" Kabataş to Kabataş)',
    expect: 'v5.2: Go skips a one-stop station between two changes, as the card does',
    apply: h => h.replace('if(j===i && a && j+1<pm.length){ i=j+1; continue; }', ''),
  },
  {
    name: 'v5.2: Go measures the change from the skipped station, not from the ride it got off',
    expect: 'v5.2: Go skips a one-stop station between two changes, as the card does',
    apply: h => h.replace('if(j===i && a && j+1<pm.length){ i=j+1; continue; }', 'if(j===i && a && j+1<pm.length){ a=pm[i]; i=j+1; continue; }'),
  },
  {
    name: 'v5.2: Go times a change by the walk alone, under the interchange buffer the timeline counts',
    expect: "v5.2: Go's change walk shows the timeline's minutes at a busy station",
    apply: h => h.replace('changeWalkMin(a.name,a.kind,a.ref,pm[i].name,pm[i].kind,pm[i].ref,gap), ref, bus});', 'changeMin(a.name,a.kind,a.ref,pm[i].name,pm[i].kind,pm[i].ref,gap,WALK), ref, bus});'),
  },
  {
    name: 'v5.2: the shared change minutes drop the interchange buffer',
    expect: "v5.2: Go's change walk shows the timeline's minutes at a busy station",
    apply: h => h.replace('return Math.max(transferBuffer(nameB), changeMin(', 'return (changeMin('),
  },
  {
    name: 'v5.2: a Go reroute searches the plan\'s day again (tomorrow, after the chosen minute)',
    expect: "v5.2: a Go reroute searches today's service, not the planned day",
    apply: h => h.replace('let res=null; try{ res=routeXY(from,to,null,undefined,undefined,day); }catch(e){}', 'let res=null; try{ res=routeXY(from,to); }catch(e){}'),
  },
  {
    name: 'v5.2: a rerouted card forgets the day it was searched on',
    expect: "v5.2: a Go reroute searches today's service, not the planned day",
    apply: h => h.replace('it.dayType=day; it.dayWhen={ mode:planWhen.mode, min:planWhen.min };', ''),
  },
  {
    name: 'v5.2: a Now/Depart/Arrive switch after a search keeps the searched day',
    expect: "v5.2: a Now/Depart/Arrive switch after a search times the card on the new choice's day",
    apply: h => h.replace("const dw = it.dayWhen, sameWhen = !!(dw && planWhen && dw.mode === planWhen.mode && (dw.mode === 'now' || dw.min === planWhen.min));",
      'const dw = it.dayWhen, sameWhen = true;'),
  },
  {
    name: 'v5.2: the card stamps the live choice, so an in-place time edit looks like the same choice',
    expect: "v5.2: a Now/Depart/Arrive switch after a search times the card on the new choice's day",
    apply: h => h.replace('const when = { mode: planWhen && planWhen.mode, min: planWhen && planWhen.min };', 'const when = planWhen;'),
  },
  /* ---- V6.0 Wave 0: the pre-start loader, the city files and the worker that keeps them. Run: MUT_ONLY="wave0:" ---- */
  {
    name: 'wave0: the loader takes any ?city= ("toString" too)',
    expect: "loader: tmPickCity follows pickCityId's rules",
    apply: h => h.replace("const ours = id => typeof id === 'string' && known.indexOf(id) >= 0;", "const ours = id => typeof id === 'string';"),
  },
  {
    name: 'wave0: a failed load leaves the loading screen with no message',
    expect: 'boot: a failed fetch shows a message with Retry',
    apply: h => h.replace('    }, showErr);', '    }, function(){});'),
  },
  {
    name: 'wave0: the loader asks for the data files without the build stamp',
    expect: "boot: the app starts on the loader's data",
    apply: h => h.replace("const url = p => p + '?v=' + BUILD;", 'const url = p => p;'),
  },
  {
    name: 'wave0: the failure message ignores the chosen language',
    expect: 'boot: the failure message follows the app language (Turkish, Arabic right-to-left)',
    apply: h => h.replace("try{ s = localStorage.getItem('irn_lang'); }catch(e){}", ''),
  },
  {
    name: 'wave0: the CSP hashes the app but not the loader',
    expect: 'page: both inline scripts are allowed by the CSP hash',
    apply: h => h.replace(/(script-src 'self' 'sha256-[A-Za-z0-9+/=]+') 'sha256-[A-Za-z0-9+/=]+'/, (m, keep) => keep),
  },
  {
    name: 'wave0: the page\'s stub for a city has a wrong line count',
    expect: "page: the city stubs built into the page match the city files",
    apply: h => h.replace(/("label":"Antalya","has":\{[^}]*\},"lineCount":)(\d+)/, (m, a, n) => a + (+n + 1)),
  },
  {
    name: 'wave0: the app opens a city other than the one the loader fetched',
    expect: "fav: a city that does not exist (\"toString\") never becomes the app's city",
    apply: h => h.replace('  if(window.__TM && cityKnown(window.__TM.id)) return window.__TM.id;', ''),
  },
  {
    name: 'wave0: a city file loses its bus directory',
    file: 'transit_data/city-ankara.json',
    expect: 'wave0: a city that says it has buses carries its bus list, and one that does not carries none',
    apply: h => h.replace(/"bus":\[[^]*\],"card":/, '"bus":[],"card":'),
  },
  {
    name: 'wave0: install no longer keeps the city files',
    file: 'sw.js',
    expect: "sw: install pre-caches the six city files and intercity at this build's ?v=",
    apply: h => h.replace('...BOOT_URLS.map(p =>', '...[].map(p =>'),
  },
  {
    name: 'wave0: the worker sends city files straight to the network',
    file: 'sw.js',
    expect: 'sw: a city file is served from the shell cache when offline',
    apply: h => h.replace('if (url.origin === location.origin && BOOT_FILE.test(url.pathname)) {', 'if (false) {'),
  },
  {
    name: 'wave0: offline, the worker hands out another build\'s copy of a city file',
    file: 'sw.js',
    expect: "sw: an old build's city file is not served to a new page",
    apply: h => h.replace(/(copied NOW, before the page reads it\s*return r;\s*)\} catch \(_\) \{ return Response\.error\(\); \}/, (m, keep) => keep +
      "} catch (_) { const c = await caches.open(SHELL), k = (await c.keys()).find(q => q.url.split('?')[0] === e.request.url.split('?')[0]); return k ? c.match(k.url) : Response.error(); }"),
  },
  /* the final review's fixes (11 Dec 2026) */
  {
    name: 'wave0: a data fetch that hangs never gives up',
    expect: 'boot: a fetch that never answers (tunnel, captive portal) ends in the message with Retry, not a blank page',
    apply: h => h.replace("const t = setTimeout(function(){ if(ac) ac.abort(); no(new Error('timeout ' + p)); }, WAIT);", 'const t = 0;'),
  },
  {
    name: 'wave0: install keeps the page from the browser\'s HTTP cache',
    file: 'sw.js',
    expect: "sw: install keeps the page only when it is this build's page, asked for past the HTTP cache",
    apply: h => h.replace('try { r = await fetch(base, { cache: mode }); }', 'try { r = await fetch(base); }'),
  },
  {
    name: 'wave0: install keeps an older build\'s page',
    file: 'sw.js',
    expect: "sw: install refuses an older build's page, so the old worker and its caches stay",
    apply: h => h.replace('if (text.indexOf(want) >= 0) {', 'if (true) {'),
  },
  {
    name: 'wave0: the Vision bot rebuilds the city files but does not commit them',
    file: '.github/workflows/planned.yml',
    expect: 'wave0: every bot that rebuilds the site also commits the city files',
    apply: h => h.replace(' transit_data/city-*.json index.html sw.js"', ' index.html sw.js"'),
  },
  /* ---- V6.0 Wave 1a: the Türkiye picker and the 81 provinces. Run: MUT_ONLY="wave1a:" ---- */
  {
    name: "wave1a: search ignores plate codes",
    file: "transit_data/src/24c-province-search.js",
    expect: "search: 6 and 06 give Ankara first",
    apply: h => h.replace("if (/^\\d{1,2}$/.test(n) && r.plate === n.padStart(2, '0')) return 0;", ""),
  },
  {
    name: "wave1a: search does not fold the dotless ı",
    file: "transit_data/src/24c-province-search.js",
    expect: "search: igdir finds Iğdır",
    apply: h => h.replace(".replace(/ı/g, 'i')", ""),
  },
  {
    name: "wave1a: Back from a region closes the whole picker",
    file: "transit_data/src/24c-province-search.js",
    expect: "back: a region steps back to the country",
    apply: h => h.replace("function provBackStep(level) { return level === 'region' ? 'country' : 'closed'; }", "function provBackStep(level) { return 'closed'; }"),
  },
  {
    name: "wave1a: the first visit skips the picker",
    file: "transit_data/src/24c-province-search.js",
    expect: "first run: no ?city= and no stored city opens the picker",
    apply: h => h.replace("  if (seen) return false;", "  return false;"),
  },
  {
    name: "wave1a: Recent grows past four",
    file: "transit_data/src/24c-province-search.js",
    expect: "recent: opening a province records it first",
    apply: h => h.replace(".slice(0, max || 4);", ".slice(0, (max || 4) + 1);"),
  },
  {
    name: "wave1a: reduce-motion still zooms",
    file: "transit_data/src/24c-province-search.js",
    expect: "motion: reduce-motion turns the region zoom",
    apply: h => h.replace("return reduce ? 'opacity 120ms ease-out' :", "return false ? 'opacity 120ms ease-out' :"),
  },
  {
    name: "wave1a: the worker keeps five provinces, not four",
    file: "sw.js",
    expect: "recent: a fifth province drops the oldest unpinned one",
    apply: h => h.replace("while (unpinned.length > RECENT_MAX)", "while (unpinned.length > RECENT_MAX + 1)"),
  },
  {
    name: "wave1a: a province with no fare table stops the app",
    expect: "shells: the app does not need a fare table",
    apply: h => h.replace("if(!f) return {};", "if(!f) return f;"),   // V6.0.2d: the {} now comes from fareInForce
  },
  /* the final review fixes (11 Dec 2026) */
  {
    name: "wave1a: the loader remembers a province before it has loaded",
    expect: "review fix 2: a province that fails to load is not remembered",
    apply: h => h.replace("  const url = p => p + '?v=' + BUILD;", "  try{ localStorage.setItem('irn_city', id); }catch(e){}\n  const url = p => p + '?v=' + BUILD;"),
  },
  {
    name: "wave1a: a finger-down prefetch takes a place in the recent four",
    file: "sw.js",
    expect: "review fix 3: a finger-down prefetch is answered but does not take",
    apply: h => h.replace("if (new URL(req.url).searchParams.has('pre')) {", "if (false) {"),
  },
  {
    name: "wave1a: Arabic search needs the hamza",
    file: "transit_data/src/24c-province-search.js",
    expect: "review fix 5: Arabic search works without hamza",
    apply: h => h.replace("\\u064b-\\u065f\\u0670", ""),
  },
  {
    name: "wave1a: the picker opens over a shared trip",
    file: "transit_data/src/24c-province-search.js",
    expect: "review fix 8 (owner: once for everyone)",
    apply: h => h.replace("if (/^#(go|invite)=/.test(hash || '')) return false;", ""),
  },
  /* ---- V6.0 Wave 1a.2: zoom on the Türkiye map. Run: MUT_ONLY="wave1a2:" ---- */
  {
    name: "wave1a2: the map zooms without limit",
    file: "transit_data/src/24c-province-search.js",
    expect: "zoom: never below the whole country (1) or above 8",
    apply: h => h.replace("const k = Math.min(8, Math.max(1, z.k * f));", "const k = Math.max(1, z.k * f);"),
  },
  {
    name: "wave1a2: the zoom moves the point under the finger",
    file: "transit_data/src/24c-province-search.js",
    expect: "zoom: the point under the finger or the mouse stays where it is",
    apply: h => h.replace("return provUserPan({ k, x: cx - ux * k, y: cy - uy * k }, 0, 0, W, H);", "return provUserPan({ k, x: z.x, y: z.y }, 0, 0, W, H);"),
  },
  /* ---- V6.0 Wave 1b: five provinces become full cities. Run: MUT_ONLY="wave1b:" ---- */
  {
    name: "wave1b: Konya's note forgets whose data it is",
    file: "transit_data/src/24c-province-search.js",
    expect: "labels: Konya says",
    apply: h => h.replace("if (city.dataSource) return { kind: 'source', asOf: city.dataSource.asOf, source: city.dataSource.label };", ""),
  },
  {
    name: "wave1b: a city without buses does not say so",
    file: "transit_data/src/24c-province-search.js",
    expect: "labels: Kayseri says its times are estimates",
    apply: h => h.replace("noBus: !(city.has && city.has.bus)", "noBus: false"),
  },
  {
    name: "wave1b: a city with no fare prices trips anyway",
    file: "transit_data/src/02-settings.js",
    expect: "fares: a city with no published fare",
    apply: h => h.replace("if(!fareKnown()) return { taps:0, tl:0, charged:0, refund:0, legs:[], noFare:true };", ""),
  },
  {
    name: "wave1b: the new cities say the network is running normally",
    file: "transit_data/src/17-boot.js",
    expect: "feeds: a city from a feed asks for no land-use or places file",
    apply: h => h.replace("if(CITY.shell || CITY.fromFeed){ body.innerHTML", "if(CITY.shell){ body.innerHTML"),
  },
  {
    name: "wave1b: Bozüyük's published fare goes missing",   // V6.0.1: Bozüyük publishes one (bozuyuk.bel.tr/profil/ucret-tarifesi)
    file: "transit_data/city-bilecik.json",
    expect: "every city can price a journey",
    apply: h => h.replace('"fare":{', '"farex":{'),
  },
  {
    name: "wave1b: a Konya tram lists a station twice",
    file: "transit_data/konya-lines.json",
    expect: "gtfs: Konya's trams list each station once",
    apply: h => { const L = JSON.parse(h); L[0].stations.push(L[0].stations[0]); return JSON.stringify(L); },
  },
  {
    name: "wave1b: the refresh job calls curl.exe on Linux",
    file: "transit_data/fetch-city-gtfs.cjs",
    expect: "refresh: the fetcher runs curl by the name the machine has",
    apply: h => h.replace("process.platform === 'win32' ? 'curl.exe' : 'curl'", "'curl.exe'"),
  },
  {
    name: "wave1b: a portal out of reach fails the monthly job",
    file: ".github/workflows/city-gtfs.yml",
    expect: "refresh: the monthly job fetches and processes both cities",
    apply: h => h.replace('if [ "$code" -eq 2 ]; then', 'if false; then'),
  },
  /* the final review's fixes */
  {
    name: "wave1b: two Gaziantep bus lines share a name",
    file: "transit_data/gaziantep-bus-directory.json",
    expect: "review: every bus line of a feed city has a name of its own",
    apply: h => { const D = JSON.parse(h); D[1].ref = D[0].ref; return JSON.stringify(D); },
  },
  {
    name: "wave1b: a shared adventure quotes 0 ₺ where no fare is published",
    file: "transit_data/src/14-alerts.js",
    expect: "review: where no fare is published",
    apply: h => h.replace("`+(fareKnown() ? ` · ${advFareTotal().tl} ₺` : '');", " · ${advFareTotal().tl} ₺`;"),
  },
  {
    name: "wave1b: the Cheapest chip shows where no fare is published",
    file: "transit_data/src/13-planner.js",
    expect: "review: where no fare is published",
    apply: h => h.replace(".filter(sv=> sv[0]!=='fare' || fareKnown());", ";"),
  },
  /* ---- V6.0 Wave 2: OpenStreetMap lines for the provinces. Run: MUT_ONLY="wave2:" ---- */
  {
    name: "wave2: a map-only province's note promises trips",
    file: "transit_data/src/24c-province-search.js",
    expect: "labels: an OpenStreetMap province says",
    apply: h => h.replace("n.mode === 'map_only' ? W.provMapOnly : (c.bus", "(c.bus"),   // V6.0.2b: the tail now also covers open-data lines
  },
  {
    name: "wave2: a map-only province plans trips anyway",
    file: "transit_data/src/14-alerts.js",
    expect: "planner: in a map-only province",
    apply: h => h.replace(/(function runRoute\(\)\{[\s\S]{0,200}?)if\(CITY\.routingMode === 'map_only'\)\{/, '$1if(false){'),   // runRoute's, not planAdventure's
  },
  {
    name: "wave2: a route line only goes to Overpass instead of its saved shape",
    file: "transit_data/src/16-intercity.js",
    expect: "bus panel: a route line only",
    apply: h => h.replace("const baked = ref && BUS_DIR.some(d => d.ref === ref && d.lineOnly) && BUS_GEOM && BUS_GEOM[ref];", "const baked = null;"),
  },
  {
    name: "wave2: an OpenStreetMap province loses its station markers",
    file: "transit_data/src/24e-province-shell.js",
    expect: "map: an OpenStreetMap province keeps",
    apply: h => h.replace("if (!(CITY.shell || CITY.osm)) return;", "if (!CITY.shell) return;"),
  },
  {
    name: "wave2: an unchecked fare is said to be unpublished",
    file: "transit_data/src/02-settings.js",
    expect: "fares: a province whose fares were not checked",
    apply: h => h.replace("function fareNoneText(){", "function fareNoneTextX(){"),
  },
  {
    name: "wave2: two Adana bus lines share a name",
    file: "transit_data/osm/adana.json",
    expect: "osm data: every province file",
    apply: h => { const o = JSON.parse(h); o.bus.dir[1].ref = o.bus.dir[0].ref; return JSON.stringify(o); },
  },
  {
    name: "wave2: a ferry ships with a nameless end",
    file: "transit_data/osm/canakkale.json",
    expect: "osm data: every province file",
    apply: h => { const o = JSON.parse(h); o.lines[0].stations[0].name = ''; return JSON.stringify(o); },
  },
  {
    name: "wave2: the weekly job calls curl.exe on Linux",
    file: "transit_data/fetch-osm-transit.cjs",
    expect: "refresh: the weekly job",
    apply: h => h.replace("process.platform === 'win32' ? 'curl.exe' : 'curl'", "'curl.exe'"),
  },
  {
    name: "wave2: a partial weekly run is processed",
    file: ".github/workflows/osm-transit.yml",
    expect: "refresh: the weekly job",
    apply: h => h.replace('if [ "$code" -eq 2 ]; then', 'if false; then'),
  },
  /* the Wave 2 final review's fixes */
  {
    name: "wave2: İstanbul's lines with no stop list say 'Stops not mapped'",
    file: "transit_data/src/16-intercity.js",
    expect: "review: the saved-shape",
    apply: h => h.replace("const baked = ref && BUS_DIR.some(d => d.ref === ref && d.lineOnly) && BUS_GEOM && BUS_GEOM[ref];", "const baked = ref && BUS_GEOM && BUS_GEOM[ref];"),
  },
  {
    name: "wave2: the Adventure planner plans in a map-only province",
    file: "transit_data/src/14-alerts.js",
    expect: "review: the Adventure planner",
    apply: h => h.replace("function planAdventure(){\n  if(CITY.routingMode === 'map_only'){", "function planAdventure(){\n  if(false){").replace("function planAdventure(){\r\n  if(CITY.routingMode === 'map_only'){", "function planAdventure(){\r\n  if(false){"),
  },
  {
    name: "wave2: an OpenStreetMap province draws no station markers",
    file: "transit_data/src/24c-province-search.js",
    expect: "review: an OpenStreetMap province draws",
    apply: h => h.replace("if (!city || !(city.shell || city.osm)) return [];", "if (!city || !city.shell) return [];"),
  },
  {
    name: "wave2: an unnamed OSM stop gets a made-up Turkish name",
    file: "transit_data/src/07-routing.js",
    expect: "review: a stop position with no name",
    apply: h => h.replace("((typeof CITY !== 'undefined' && CITY.osm) ? t('busStopUnnamed') : line.ref+' durağı')", "(line.ref+' durağı')"),
  },
  /* ---- V6.0 Wave 3: the Report stale data link. Run: MUT_ONLY="wave3:" ---- */
  {
    name: "wave3: the stale-data link opens an empty box",
    file: "transit_data/src/19-assistant.js",
    expect: "stale data: the feedback box opens with the province already named",
    apply: h => h.replace("if(ta && typeof prefill === 'string' && prefill && !ta.value.trim()){ ta.value = prefill; fbPrefill = prefill; }", ""),
  },
  {
    name: "wave3: the stale-data link replaces what the rider typed",
    file: "transit_data/src/19-assistant.js",
    expect: "stale data: the feedback box opens with the province already named",
    apply: h => h.replace("&& prefill && !ta.value.trim()){ ta.value = prefill;", "&& prefill){ ta.value = prefill;"),
  },
  {
    name: "wave3: the province note loses its stale-data link",
    file: "transit_data/src/24e-province-shell.js",
    expect: "stale data: every province note carries the link",
    apply: h => h.replace("openFeedback(t('staleDataPrefill').replace('{p}', CITY.label))", "openFeedback()"),
  },
  {
    name: "wave3: a report that is only the filled-in start is sent",
    file: "transit_data/src/19-assistant.js",
    expect: "stale data: a report that is still only the filled-in start",
    apply: h => h.replace("if(fbPrefill && ta.value.trim() === fbPrefill.trim()){", "if(false){"),
  },
  {
    name: "wave3: the note wires a stale-data link it never built",
    file: "transit_data/src/24e-province-shell.js",
    expect: "stale data: the note builds the link it wires",
    apply: h => h.replace("'<a href=\"#feedback\" class=\"prov-stale\">' + svgEsc(t('staleData')) + '</a>' +", ""),
  },
  /* ---- V6.0.1: fixes, clarity and honesty. Run: MUT_ONLY="v601:" ---- */
  {
    name: "v601: a cleared trip leaves its A/B pins",
    file: "transit_data/src/16-intercity.js",
    expect: "v601: clearTrip clears the route",
    apply: h => h.replace("routeLayer.clearLayers(); endpointLayer.clearLayers(); ++routeToken;\n  abandonSearch();".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "routeLayer.clearLayers(); ++routeToken;\n  abandonSearch();".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: leaving the trip view keeps the route on the map",
    file: "transit_data/src/15-ui-wiring.js",
    expect: "v601: the Clear button uses clearTrip",
    apply: h => h.replace("if(prevTab === 'active' && t !== 'active' && typeof leaveTrip === 'function') leaveTrip();".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: Intercity lists the other lines first",
    file: "transit_data/src/16-intercity.js",
    expect: "v601: intercity lines through the province come first",
    apply: h => h.replace("(icThrough(l, refs) ? here : other).push(l);".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "(icThrough(l, refs) ? other : here).push(l);".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: Intercity draws every line bright",
    file: "transit_data/src/16-intercity.js",
    expect: "v601: in the Intercity tab the other lines are faint",
    apply: h => h.replace("pl._icFull * 0.25".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "pl._icFull * 1".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: the mask never fades out",
    file: "transit_data/src/24c-province-search.js",
    expect: "v601: borders — unproject undoes project",
    apply: h => h.replace("if (z >= 12) return 0;".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "if (z >= 99) return 0;".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: the borders state is a let again",
    file: "transit_data/src/24g-borders.js",
    expect: "v601: borders — setTab may call bordersShow",
    apply: h => h.replace("var bordersGroup = null, bordersMask = null, bordersWanted = true;".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "let bordersGroup = null, bordersMask = null, bordersWanted = true;".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: the borders stay on in the 3D Environment",
    file: "transit_data/src/15-ui-wiring.js",
    expect: "v601: borders — the overlay is drawn",
    apply: h => h.replace("bordersShow(t !== 'env')".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "bordersShow(true)".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: the base map loses its country border",
    file: "transit_data/src/08-basemap-vector.js",
    expect: "v601: borders — the base map draws country borders",
    apply: h => h.replace("id: 'boundary-country'".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "id: 'boundary-cntry'".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: a province with no airport lists none",
    /* the airports test reads the built page */
    expect: "v601: airports — a province with none lists the three nearest",
    apply: h => h.replace("if(rows.length || !center) return rows;".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "return rows;".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: an unchecked airport gets a board button",
    /* the airports test reads the built page */
    expect: "v601: airports — every province shows its own airports",
    apply: h => h.replace("rows.push({ code: a.code, name: a.name, board: !!airBoardFor(a.code), lat: a.lat, lng: a.lng }); seen.add(a.code); }".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "rows.push({ code: a.code, name: a.name, board: true, lat: a.lat, lng: a.lng }); seen.add(a.code); }".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: names go back to the bounding-box centre",
    file: "transit_data/src/24c-province-search.js",
    expect: "v601: picker — every province's name and dot sit inside",
    apply: h => h.replace("  return [best.x, best.y];\n}".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "  return [x0 + w / 2, y0 + h / 2];\n}".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: region names go back to the mean of capitals",
    file: "transit_data/src/24c-province-search.js",
    expect: "v601: picker — each region's name sits inside that region",
    apply: h => h.replace("  let best = pts[0], bd = Infinity;\n  for (const p of pts) { const d = (p[0] - mx) ** 2 + (p[1] - my) ** 2; if (d < bd) { bd = d; best = p; } }\n  return best;".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "  return [mx, my];".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: the region view resets before it sets its level",
    file: "transit_data/src/24d-province-picker.js",
    expect: "v601: picker — the region view records its level",
    apply: h => h.replace("  ppLevel = 'region'; ppRegion = region;   // first: ppUserReset reads the level for the − and ⤢ buttons (V6.0.1)\n  ppUserReset();".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "  ppUserReset();\n  ppLevel = 'region'; ppRegion = region;".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: a shell shows 0 / 0 / 0 again",
    file: "transit_data/src/24c-province-search.js",
    expect: "v601: a shell province's stats card counts its hubs",
    apply: h => h.replace("  if (!city || !city.shell) return null;\n  const P = city.pois || {};".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "  return null;\n  const P = city.pois || {};".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: the note lists piers inland",
    file: "transit_data/src/24c-province-search.js",
    expect: "v601: the province note names only the kinds of hub",
    apply: h => h.replace("  if ((P.piers || []).length) out.push('pier');".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "  out.push('pier');".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: the Boats tab shows without ferries",
    file: "transit_data/src/15-ui-wiring.js",
    expect: "v601: the Boats tab is hidden",
    apply: h => h.replace("if(!(CITY.lines || []).some(l => l.kind === 'ferry')){".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "if(false){".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: Samsun charges the full fare on a transfer",
    file: "transit_data/src/02-settings.js",
    expect: "v601: Samsun — 30",
    apply: h => h.replace("const f = tierFare(tiers, n), amt = (chain===0 || !FARE.xferDiff) ? f : Math.max(0, f - chainMax);".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "const f = tierFare(tiers, n), amt = f;".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: the strip claims published frequencies everywhere",
    file: "transit_data/src/13-planner.js",
    expect: "v601: the trip strip says",
    apply: h => h.replace("t(HAS.lineTiming && !(CITY.rail && c.level === 'low') ? 'ttEst' : 'ttEstNone')".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "t('ttEst')".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: zooming out opens the picker again",
    file: "transit_data/src/24d-province-picker.js",
    expect: "v601: no zoom gesture opens the Türkiye picker",
    apply: h => h.replace("/* V6.0.1 (owner, 12 Dec 2026): zooming out no longer opens the picker; the city name and the second Map tap do */".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n"), "map.getContainer().addEventListener('wheel', () => openProvincePicker({ reason: 'pull' }));".split("\n").join(h.includes("\r\n") ? "\r\n" : "\n")),
  },
  {
    name: "v601: a shard runs every row",
    file: "transit_data/testkit/verify-suite.cjs",
    expect: "v601: the break-check splits into shards",
    apply: h => { const a = "const inShard = idx => !SHARD || idx % +SHARD[2] === +SHARD[1];", i = h.lastIndexOf(a); return i < 0 ? h : h.slice(0, i) + "const inShard = idx => true;" + h.slice(i + a.length); },   // the last copy: this row quotes the line
  },
  {
    name: "v601: (fix) Kırşehir, with no railway, lists a line as running through it",
    expect: "v601: \"Through {p}\" lists only lines",
    apply: h => h.replace("const IC_PROV = {", "const IC_PROV = {\"kirsehir\":[\"YHT İST–ANK\"],"),
  },
  {
    name: "v601: (fix) leaving the trip view mid-journey clears the trip and stops Go guidance",
    file: "transit_data/src/16-intercity.js",
    expect: "v601: while Go guidance runs",
    apply: h => h.replace("function leaveTrip(){\n  if(goState) return;", "function leaveTrip(){\n").replace("function leaveTrip(){\r\n  if(goState) return;", "function leaveTrip(){\r\n"),
  },
  {
    name: "v601: (fix) Clear during a journey leaves Go guidance running",
    file: "transit_data/src/16-intercity.js",
    expect: "v601: while Go guidance runs",
    apply: h => h.replace("  if(goState) exitGo();   // V6.0.1 (final review)", "  // V6.0.1 (final review)"),
  },
  {
    name: "v601: (fix) the Samsun note drops the pay-the-difference rule",
    expect: "v601: the Samsun fare note states the transfer rule",
    apply: h => h.replace("and to a dearer one you pay the difference (after 1 hour, 9₺)", "and to a dearer one you pay its full fare"),
  },
  {
    name: "v601: (fix) Clear leaves the adventure planner's rows and result",
    file: "transit_data/src/16-intercity.js",
    expect: "v601: clearTrip clears the route",
    apply: h => h.replace("advStops=[null,null]; lastAdv=null; rebuildAdvRows();", ""),
  },
  {
    name: "v601: (fix) Clear leaves the #go= link in the address bar",
    file: "transit_data/src/16-intercity.js",
    expect: "v601: Clear drops a shared",
    apply: h => h.replace("history.replaceState(history.state, '', location.pathname + location.search)", "0"),
  },
  {
    name: "v601: (fix) the picker works the label points out again on the phone (PROV_LABELS unused)",
    file: "transit_data/src/24d-province-picker.js",
    expect: "v601: the province label points are worked out at build time",
    apply: h => h.replace("PROV_LABELS[slug] || provLabelPoint(", "provLabelPoint("),
  },
  {
    name: "v601: (fix) the page ships a label point for a province that is not there",
    expect: "v601: the province label points are worked out at build time",
    apply: h => h.replace("const PROV_LABELS = {", "const PROV_LABELS = {\"zz\":[0,0],"),
  },
  {
    name: "v601: (fix) stepping out to Türkiye resets the zoom buttons before the level is country",
    file: "transit_data/src/24d-province-picker.js",
    expect: "v601: stepping out to Türkiye sets the level",
    apply: h => h.replace("  ppLevel = 'country'; ppRegion = null;   // first:", "  ppUserReset(); ppLevel = 'country'; ppRegion = null;   // first:"),
  },
  {
    name: "v601: (fix) in Arabic the pill strip fades over the first pill",
    expect: "v601: in Arabic the pill strip fades at its end",
    apply: h => h.replace("[dir=\"rtl\"] .pp-strip{", "[dir=\"rtl\"] .pp-stripx{"),
  },
  {
    name: "v601: (fix) the picker legend is hidden from screen readers",
    file: "transit_data/src/24d-province-picker.js",
    expect: "v601: a screen reader hears the picker legend",
    apply: h => h.replace("id=\"ppLegend\"></div>", "id=\"ppLegend\" aria-hidden=\"true\"></div>"),
  },
  {
    name: "v601: (fix) a MUT_SHARD the break-check cannot honour runs anyway",
    file: "transit_data/testkit/verify-suite.cjs",
    expect: "v601: a MUT_SHARD the break-check cannot honour stops it",
    apply: h => { const a = "if (process.env.MUT_SHARD && (!SHARD ||", i = h.lastIndexOf(a); return i < 0 ? h : h.slice(0, i) + "if (false && process.env.MUT_SHARD && (!SHARD ||" + h.slice(i + a.length); },   // the last copy: this row quotes the line
  },
  /* ---- V6.0.2a (13 Dec 2026): small checks against official sources ---- */
  {
    name: "v602a: Atatürk (ISL), closed to passengers, is offered as a nearest airport again",
    expect: "v602a: airports with no passengers in DHMİ",
    apply: h => h.replace("const AIRPORTS_TR = [", "const AIRPORTS_TR = [{\"code\":\"ISL\",\"name\":\"İstanbul Atatürk Havalimanı\",\"lat\":40.97812,\"lng\":28.82313,\"p\":\"istanbul\"},"),
  },
  {
    name: "v602a: Adana lists Şakirpaşa (ADA) as its own airport again",
    file: "transit_data/city-adana.json",
    expect: "v602a: Adana, whose own airport is closed to passengers, offers Çukurova",
    apply: h => h.replace("\"airports\":[]", "\"airports\":[{\"code\":\"ADA\",\"label\":\"Adana (ADA)\",\"name\":\"Adana Şakirpaşa Havalimanı\",\"lat\":36.98241,\"lng\":35.28147}]"),
  },
  {
    name: "v602a: the joint-use Kayseri airport (ASR) drops out of the nearest-airport pool",
    expect: "v602a: the joint civil-military airports DHMİ counts",
    apply: h => h.replace("{\"code\":\"ASR\",\"name\":\"Kayseri Erkilet Havalimanı\",\"lat\":38.77341,\"lng\":35.49792,\"p\":\"kayseri\"},", ""),
  },
  {
    name: "v602a: the Uludağ Teleferik is priced at its old 500 ₺",
    file: "transit_data/city-bursa.json",
    expect: "v602a: the Uludağ Teleferik costs what bursateleferik.com.tr publishes",
    apply: h => h.replace("\"lineFares\":{\"TF\":{\"tam\":625,\"ogrenci\":315}}", "\"lineFares\":{\"TF\":{\"tam\":500,\"ogrenci\":250}}"),
  },
  {
    name: "v602a: a cable car with no published price is charged as a tram ride",
    file: "transit_data/src/02-settings.js",
    expect: "v602a: the Kartepe Teleferik publishes no price",
    apply: h => h.replace("if(lf && lf.unpriced){ push(0,0,0,'unpriced'); continue; }", ""),
  },
  {
    name: "v602a: the fare row says nothing about the unpriced cable-car ticket",
    file: "transit_data/src/02-settings.js",
    expect: "v602a: the Kartepe Teleferik publishes no price",
    apply: h => h.replace("if(fe.unpriced && fe.unpriced.length) html +=", "if(false) html +="),
  },
  {
    name: "v602a: Kayseri T2 stops short at Talas Belediyesi (17 of the operator's 18 stops)",
    file: "transit_data/kayseri-lines.json",
    expect: "v602a: Kayseri T2 runs Cumhuriyet Meydanı – Talas Cemil Baba",
    apply: h => h.replace(",{\"name\":\"Talas Cemil Baba\",\"lat\":38.68849,\"lng\":35.55458}", ""),
  },
  {
    name: "v602a: refetching for T2 quietly changes Kayseri T1",
    file: "transit_data/kayseri-lines.json",
    expect: "v602a: Kayseri T1, T3 and T4 are as Wave 1b shipped them",
    apply: h => h.replace("\"stations\":[{\"name\":\"Organize Sanayi\"", "\"stations\":[{\"name\":\"Organize Sanayi Bölgesi\""),
  },
  {
    name: "v602a: (review) the unpriced Kartepe ride is shown as a free transfer",
    file: "transit_data/src/02-settings.js",
    expect: "v602a: (review) an unpriced leg is labelled",
    apply: h => h.replace("if(fl.note==='unpriced') return { cls:'unpriced', text:t('fareUnpricedLeg') };", ""),
  },
  {
    name: "v602a: (review) the multi-stop fare total forgets the unpriced legs",
    file: "transit_data/src/14-alerts.js",
    expect: "v602a: (review) the multi-stop plan",
    apply: h => h.replace("(f.unpriced||[]).forEach(r=>{ if(!unpriced.includes(r)) unpriced.push(r); });", ""),
  },
  /* ---- V6.0.2b: buses from Trabzon and Balıkesir open data. Run: MUT_ONLY="v602b:" ---- */
  {
    name: "v602b: a stop on the left-hand side is matched too",
    file: "transit_data/opendata-bus.cjs",
    expect: "v602b: a stop is matched to a route only within 20 m",
    apply: h => h.replace("(side === 'right' && !p.right)", "false"),
  },
  {
    name: "v602b: a stop far from the route is matched",
    file: "transit_data/opendata-bus.cjs",
    expect: "v602b: a stop is matched to a route only within 20 m",
    apply: h => h.replace("if (p.dist > maxM || ", "if ("),
  },
  {
    name: "v602b: matched stops are left in file order, not ride order",
    file: "transit_data/opendata-bus.cjs",
    expect: "v602b: a stop is matched to a route only within 20 m",
    apply: h => h.replace("return hits.sort((a, b) => a.along - b.along || a.i - b.i).map(h => h.stop);", "return hits.map(h => h.stop);"),
  },
  {
    name: "v602b: HATTI / GİDİŞ / DÖNÜŞ make two names different lines",
    file: "transit_data/opendata-bus.cjs",
    expect: "v602b: line names compare equal",
    apply: h => h.replace(".replace(/_/g, ' ').replace(WORDS, '$1').replace(/[()]/g, ' ')", ".replace(/_/g, ' ').replace(/[()]/g, ' ')"),
  },
  {
    name: "v602b: Bandırma's open-data routes are used",
    file: "transit_data/opendata-bus.cjs",
    expect: "v602b: Balıkesir keeps only the lines its stop file names",
    apply: h => h.replace("p.lines.length && !p.path.some(isBandirma) && !isBandirma(p.name)", "p.lines.length"),
  },
  {
    name: "v602b: a line code joins a route that has a name of its own",
    file: "transit_data/opendata-bus.cjs",
    expect: "v602b: Balıkesir keeps only the lines its stop file names",
    apply: h => h.replace("if (only && only.bare) {", "if (r && r.size >= 1) { const only = [...r.values()][0];"),
  },
  {
    name: "v602b: Trabzon stop names keep their numeric code",
    file: "transit_data/opendata-bus.cjs",
    expect: "v602b: Trabzon directions come from G / D features",
    apply: h => h.replace(".trim().replace(/^\\d+\\s+/, '')", ".trim()"),
  },
  {
    name: "v602b: a Trabzon direction with fewer than two stops enters the graph",
    file: "transit_data/opendata-bus.cjs",
    expect: "v602b: Trabzon directions come from G / D features",
    apply: h => h.replace("if (s.stops.length < 2) { dirsNoStops++; continue; }", "if (!s.stops.length) { dirsNoStops++; continue; }"),
  },
  {
    name: "v602b: an open-data ref already used by OSM is merged silently",
    file: "transit_data/opendata-bus.cjs",
    expect: "v602b: mergeBus replaces, adds, and refuses a ref used twice",
    apply: h => h.replace("if (clash.length) throw", "if (false) throw"),
  },
  {
    name: "v602b: Trabzon's note calls the official lines community-mapped",
    file: "transit_data/src/24c-province-search.js",
    expect: "v602b: Trabzon's note names the open data",
    apply: h => h.replace("(c.bus || c.trolleybus || !od) ? W.provOsmEstimated : W.provOdEstimated", "W.provOsmEstimated"),
  },
  {
    name: "v602b: Trabzon's note says no buses are mapped",
    file: "transit_data/src/24c-province-search.js",
    expect: "v602b: Trabzon's note names the open data",
    apply: h => h.replace("if (!c.bus && !c.trolleybus && !od) parts.push(W.provOsmNoBus);", "if (!c.bus && !c.trolleybus) parts.push(W.provOsmNoBus);"),
  },
  {
    name: "v602b: the bus list drops the open-data note",
    file: "transit_data/src/16-intercity.js",
    expect: "v602b: the bus list says where open-data lines come from",
    apply: h => h.replace("if (od) out.push(t('busOdNote')", "if (false) out.push(t('busOdNote')"),
  },
  {
    name: "v602b: Trabzon's built city loses its open-data source",
    file: "transit_data/city-trabzon.json",
    expect: "v602b: Trabzon's built city has the 117 official lines",
    apply: h => { const F = JSON.parse(h); delete F.city.openData; return JSON.stringify(F); },
  },
  {
    name: "v602b: a Bandırma stop slips into Balıkesir's open data",
    file: "transit_data/opendata/balikesir.json",
    expect: "v602b: Balıkesir adds city and district lines",
    apply: h => { const O = JSON.parse(h); O.bus.graph[0].stops.push([40.35, 27.97, 'LİMAN']); return JSON.stringify(O); },
  },
  /* ---- V6.0.2c: Adana M1, Sakarya ADARAY, Eskişehir EsTram. Run: MUT_ONLY="v602c:" ---- */
  {
    name: "v602c: a stop far from the track is taken",
    file: "transit_data/rail-lines.cjs",
    expect: "v602c: stops are taken by position within 30 m",
    apply: h => h.replace("if (!pr || pr.d > maxM) continue;", "if (!pr) continue;"),
  },
  {
    name: "v602c: stops by position are left in pool order",
    file: "transit_data/rail-lines.cjs",
    expect: "v602c: stops are taken by position within 30 m",
    apply: h => h.replace("sort((x, y) => x.pr.s - y.pr.s ||", "sort((x, y) => 0 ||"),
  },
  {
    name: "v602c: a ring line does not come back round its loop",
    file: "transit_data/rail-lines.cjs",
    expect: "v602c: a ring line goes out to its far end",
    apply: h => h.replace("  if (ring) {", "  if (false) {"),
  },
  {
    name: "v602c: a ring is drawn back along its trunk",
    file: "transit_data/rail-lines.cjs",
    expect: "v602c: a ring line goes out to its far end",
    apply: h => h.replace("track = out.path.concat(back.path.slice(1, pr.i + 1), [pr.at]);", "track = out.path.concat(back.path.slice(1));"),
  },
  {
    name: "v602c: a stop beside the track that the route misses passes silently",
    file: "transit_data/rail-lines.cjs",
    expect: "v602c: a stop beside the line’s track that the route does not pass stops the build",
    apply: h => h.replace("if (missed.length) throw", "if (false) throw"),
  },
  {
    name: "v602c: ways that end close together are not joined",
    file: "transit_data/rail-lines.cjs",
    expect: "v602c: two of the line’s ways that end within 20 m",
    apply: h => h.replace("const SNAP_M = 20", "const SNAP_M = 0"),
  },
  {
    name: "v602c: a ring need not pass its far end",
    file: "transit_data/rail-lines.cjs",
    expect: "v602c: a ring line starts at its first end and passes its far end",
    apply: h => h.replace("!stations.some(s => k(s.name) === k(ends[1]))", "false"),
  },
  {
    name: "v602c: title case without the Turkish ı",
    file: "transit_data/rail-lines.cjs",
    expect: "v602c: Turkish title case keeps İ and ı right",
    apply: h => h.replace("w.slice(1).toLocaleLowerCase('tr')", "w.slice(1).toLowerCase()"),
  },
  {
    name: "v602c: the usual gap is the longest one",
    file: "transit_data/rail-timing.cjs",
    expect: "v602c: a timing row from departures",
    apply: h => h.replace("row.off = g[Math.floor(g.length / 2)];", "row.off = g[g.length - 1];"),
  },
  {
    name: "v602c: a departure after midnight sorts first",
    file: "transit_data/rail-timing.cjs",
    expect: "v602c: a departure after midnight counts after the evening ones",
    apply: h => h.replace("if (ms.some(m => m < 180) && ms.some(m => m >= 1200))", "if (false)"),
  },
  {
    name: "v602c: the monthly OSM refresh sends a rail province back to its bus tier",
    file: "transit_data/process-osm-transit.cjs",
    expect: "v602c: the monthly OSM refresh keeps a province with verified rail plannable",
    apply: h => h.replace("if (railSlugs.includes(r.slug))", "if (false)"),
  },
  {
    name: "v602c: the province note leaves out the rail",
    file: "transit_data/src/24c-province-search.js",
    expect: "v602c: Adana’s note keeps its buses’ estimate",
    apply: h => h.replace("' ' + tail + rail;", "' ' + tail;"),
  },
  {
    name: "v602c: the province screen does not hand the note its rail words",
    file: "transit_data/src/24e-province-shell.js",
    expect: "v602c: the province screen hands the note every word it uses",
    apply: h => h.replace("'provRailTimed', ", ""),
  },
  {
    name: "v602c: a plan in Adana calls OSM bus legs published frequencies",
    file: "transit_data/src/13-planner.js",
    expect: "v601: the trip strip says",
    apply: h => h.replace("HAS.lineTiming && !(CITY.rail && c.level === 'low')", "HAS.lineTiming"),
  },
  {
    name: "v602c: Eskişehir loses EsTram’s fare",
    file: "transit_data/city-eskisehir.json",
    expect: "v602c: EsTram’s fare is the operator’s",
    apply: h => { const F = JSON.parse(h); delete F.city.fare; F.city.noFare = 'unchecked'; return JSON.stringify(F); },
  },
  {
    name: "v602c: Sakarya goes back to map only",
    file: "transit_data/city-sakarya.json",
    expect: "v602c: the three provinces keep their stations",
    apply: h => { const F = JSON.parse(h); F.city.routingMode = 'map_only'; return JSON.stringify(F); },
  },
  {
    name: "v602c: two EsTram stops swap places on line 8",
    file: "transit_data/eskisehir-lines.json",
    expect: "v602c: on every new line the stations run forward",
    apply: h => { const L = JSON.parse(h), st = L.find(l => l.ref === '8').stations; [st[2], st[3]] = [st[3], st[2]]; return JSON.stringify(L); },
  },
  {
    name: "v602c: Uluönder joins line 1",
    file: "transit_data/eskisehir-lines.json",
    expect: "v602c: the nine EsTram lines carry the operator’s numbers and ends",
    apply: h => { const L = JSON.parse(h), l = L.find(x => x.ref === '1'); l.stations.push({ name: 'Uluönder', lat: 39.78955, lng: 30.48509 }); return JSON.stringify(L); },
  },
  /* ---- V6.0.2d: fares up to the operators' tables (18 Dec 2026). Run: MUT_ONLY="v602d:" ---- */
  {
    name: "v602d: Ankara still charges the old 35 ₺",
    file: "transit_data/city-ankara.json",
    expect: "v602d: Ankara charges EGO",
    apply: h => { const O = JSON.parse(h); O.city.fare.cards.tam.base = 35; return JSON.stringify(O); },
  },
  {
    name: "v602d: Ankara's student transfer is the old 10 ₺",
    file: "transit_data/city-ankara.json",
    expect: "v602d: Ankara charges EGO",
    apply: h => { const O = JSON.parse(h); O.city.fare.cards.ogrenci.xfer = [10]; return JSON.stringify(O); },
  },
  {
    name: "v602d: Bursa's transfer is the old 23 ₺",
    file: "transit_data/city-bursa.json",
    expect: "v602d: Bursa charges Burulaş",
    apply: h => { const O = JSON.parse(h); O.city.fare.cards.tam.xfer = [23]; return JSON.stringify(O); },
  },
  {
    name: "v602d: Antalya's student fare is the old 15 ₺",
    file: "transit_data/city-antalya.json",
    expect: "v602d: Antalya charges AntalyaKart",
    apply: h => { const O = JSON.parse(h); O.city.fare.cards.ogrenci.base = 15; return JSON.stringify(O); },
  },
  {
    name: "v602d: Ankara's note still quotes 35 ₺ + 17 ₺",
    expect: "v602d: the fare notes name the new tariffs",
    apply: h => h.replace("40₺ per boarding + 20₺ per transfer", "35₺ per boarding + 17₺ per transfer"),
  },
  {
    name: "v602d: a dated tariff switches on by UTC, three hours late",
    file: "transit_data/src/02-settings.js",
    expect: "v602d: fare.next = { from",
    apply: h => h.replace("new Date(now.getTime() + 3*3600e3)", "new Date(now.getTime())"),
  },
  {
    name: "v602d: a dated tariff never switches on",
    file: "transit_data/src/02-settings.js",
    expect: "v602d: fare.next = { from",
    apply: h => h.replace("if(day < f.next.from) return f;", "if(day < f.next.from || true) return f;"),
  },
  {
    name: "v602d: the switched-on table keeps its from date",
    file: "transit_data/src/02-settings.js",
    expect: "v602d: fare.next = { from",
    apply: h => h.replace("delete n.from; return n;", "return n;"),
  },
  {
    name: "v602d: the app reads CITY.fare and skips the date switch",
    file: "transit_data/src/02-settings.js",
    expect: "v602d: the app takes its fare table through fareInForce",
    apply: h => h.replace("const FARE = fareInForce(CITY.fare, new Date());", "const FARE = CITY.fare || {};"),
  },
  /* ---- İstanbul's anonymous card (23 Dec 2026). Run: MUT_ONLY="anoncard:" ---- */
  {
    name: "anoncard: the anonymous card gets the transfer discount",
    file: "transit_data/city-istanbul.json",
    expect: "anoncard: İstanbul sells an anonymous card",
    apply: h => { const O = JSON.parse(h), c = O.city.fare.cards.anonim; c.xfer = [34.4, 26.42, 17.18]; delete c.noXfer; return JSON.stringify(O); },
  },
  {
    name: "anoncard: the anonymous card gets the Marmaray refund",
    file: "transit_data/city-istanbul.json",
    expect: "anoncard: no distance refund on Marmaray",
    apply: h => { const O = JSON.parse(h); delete O.city.fare.cards.anonim.noRefund; return JSON.stringify(O); },
  },
  {
    name: "anoncard: a bank card gets the Marmaray refund again",
    file: "transit_data/city-istanbul.json",
    expect: "anoncard: a bank card is not a personalised",
    apply: h => { const O = JSON.parse(h); delete O.city.fare.cards.bank.noRefund; return JSON.stringify(O); },
  },
  {
    name: "anoncard: the planner ignores noRefund",
    file: "transit_data/src/02-settings.js",
    expect: "anoncard: no distance refund on Marmaray",
    apply: h => h.replace("card.noRefund ? upfront : bandFare(band,n)*bScale", "bandFare(band,n)*bScale"),
  },
  {
    name: "anoncard: the fare row says nothing about an unregistered card",
    file: "transit_data/src/02-settings.js",
    expect: "anoncard: the fare row tells a rider",
    apply: h => h.replace("if(anon && anon.tl>fe.tl)", "if(false)"),
  },
  {
    name: "anoncard: the line shows even when both cards pay the same",
    file: "transit_data/src/02-settings.js",
    expect: "anoncard: the fare row tells a rider",
    apply: h => h.replace("if(anon && anon.tl>fe.tl)", "if(anon)"),
  },
  {
    name: "anoncard: Settings does not explain the card",
    file: "transit_data/src/02-settings.js",
    expect: "anoncard: every language explains both cards",
    apply: h => h.replace("if(c.hintKey) bits.push(t(c.hintKey));", ""),
  },
  {
    name: "anoncard: the fare row squeezes the comparison beside the price again",
    file: "transit_data/app.template.html",
    expect: "anoncard: the fare row wraps",
    apply: h => h.replace(".rfare{display:flex;flex-wrap:wrap;", ".rfare{display:flex;"),
  },
  /* ---- V6.2: İstanbul's boat fares by line (23 Dec 2026). Run: MUT_ONLY="ferryfare:" ---- */
  {
    name: "ferryfare: the Adalar cost the old 171.89",
    file: "transit_data/city-istanbul.json",
    expect: "ferryfare: every İstanbul boat line charges",
    apply: h => { const O = JSON.parse(h); O.city.fare.ferryFares["Adalar (Bostancı)"].tam = 171.89; return JSON.stringify(O); },
  },
  {
    name: "ferryfare: a boat line loses its fare",
    file: "transit_data/city-istanbul.json",
    expect: "ferryfare: every İstanbul boat line charges",
    apply: h => { const O = JSON.parse(h); delete O.city.fare.ferryFares["Haliç Hattı"]; return JSON.stringify(O); },
  },
  {
    name: "ferryfare: Dentur gets Şehir Hatları's transfer price",
    file: "transit_data/city-istanbul.json",
    expect: "ferryfare: no transfer price on the Adalar",
    apply: h => { const O = JSON.parse(h); O.city.fare.ferryFares["Üsküdar–Beşiktaş"].xfer = true; return JSON.stringify(O); },
  },
  {
    name: "ferryfare: the first boat transfer is charged as the second",
    file: "transit_data/src/02-settings.js",
    expect: "ferryfare: after a metro or bus",
    apply: h => h.replace("fx[Math.min(chain, fx.length)-1]", "fx[Math.min(chain+1, fx.length)-1]"),
  },
  {
    name: "ferryfare: an anonymous card gets the boat transfer price",
    file: "transit_data/src/02-settings.js",
    expect: "ferryfare: no transfer price on the Adalar",
    apply: h => h.replace("chain>0 && !card.noXfer && FARE.ferryXfer[fareCard]", "chain>0 && (FARE.ferryXfer[fareCard] || FARE.ferryXfer.tam)"),
  },
  /* ---- V6.0.3: honest plan cards, picker names, language switch. Run: MUT_ONLY="v603:" ---- */
  { name: "v603: a dateless line says soon again", file: "transit_data/src/11a-planned-panel.js",
    expect: "v603: a line with no date says so in the box",
    apply: h => h.replace("${yr || '—'}</b>", "${yr || t('soonWord')}</b>") },
  { name: "v603: the station box counts what happens to be mapped", file: "transit_data/src/11a-planned-panel.js",
    expect: "v603: with no published station count the box shows",
    apply: h => h.replace("(line.stationNames && line.stationNames.length) || 0;", "(line.stationNames && line.stationNames.length) || line.stations.length || 0;") },
  { name: "v603: a mapped length passes for a published one", file: "transit_data/src/11a-planned-panel.js",
    expect: "v603: a length measured off the map says",
    apply: h => h.replace("${pub ? distUnit() :", "${true ? distUnit() :") },
  { name: "v603: a tunnel date is shown as the opening year", file: "transit_data/src/11a-planned-panel.js",
    expect: "v603: a target that is not an opening",
    apply: h => h.replace("line.target && line.target.opening === false ? '' :", "false ? '' :") },
  { name: "v603: a whole project's list passes for this stage's", file: "transit_data/src/11a-planned-panel.js",
    expect: "v603: an official list longer than this stage",
    apply: h => h.replace("? 'vWholeStns' :", "? 'vOfficialStns' :") },
  { name: "v603: the joining station is counted", file: "transit_data/src/11a-planned-panel.js",
    expect: "v603: the station where an extension joins its parent line",
    apply: h => h.replace("r.joins = !official && parentKeys.has(key(r.name));", "r.joins = false;") },
  { name: "v603: mapped stations pass for the line's stations", file: "transit_data/src/11a-planned-panel.js",
    expect: "v603: with no published count the list says",
    apply: h => h.replace("'vStations' : 'vMappedSoFar'", "'vStations' : 'vStations'") },
  { name: "v603: no thread under a long-term plan's dots", file: "transit_data/src/08-map.js",
    expect: "v603: a long-term plan is drawn with a continuous thread",
    apply: h => h.replace("bare:true, thread:true }", "bare:true }") },
  { name: "v603: the line is framed where the card is mid-slide", file: "transit_data/src/18b-sheet-drag.js",
    expect: "v603: the line is framed above the card",
    apply: h => h.replace("const settled = pr && typeof dragHeights === 'function' ? Math.min(p.scrollHeight, dragHeights(p).low) : 0;", "const settled = 0;") },
  { name: "v603: Settings' offline maps keep the old language", file: "transit_data/src/01-i18n.js",
    expect: "v603: a language change redraws Settings",
    apply: h => h.replace("try{ offRender(); }catch(e){}", "try{ }catch(e){}") },
  { name: "v603: an open line card is redrawn by moving the map", file: "transit_data/src/12-strip-maps.js",
    expect: "v603: refreshOpenLine redraws an open line card without moving the map",
    apply: h => h.replace("openLine(lastLine, { keepView:true })", "openLine(lastLine)") },
  { name: "v603: the picker's region strip keeps the old language", file: "transit_data/src/24d-province-picker.js",
    expect: "v603: an open picker redraws",
    apply: h => h.replace("if (ppLevel === 'country') ppRegionStrip();", "") },
  { name: "v603: a running line card's English is back", file: "transit_data/src/12-strip-maps.js",
    expect: "v603: a running line card says",
    apply: h => h.replace("${t('lnNoConn')}", "Terminus-to-terminus · no mid-line interchanges.") },
  { name: "v603: picker names in drawing units again", file: "transit_data/app.template.html",
    expect: "v603: the picker names are sized in screen pixels",
    apply: h => h.replace("font:700 calc(15px * var(--pp-u,1)", "font:700 calc(15px") },
  { name: "v603: picker names grow without a cap", file: "transit_data/src/24c-province-search.js",
    expect: "v603: zooming in makes the names a little bigger",
    apply: h => h.replace("Math.min(Math.sqrt(Math.max(1, k)), 1.6)", "Math.sqrt(Math.max(1, k))") },
  { name: "v603: French loses a new word",
    expect: "v603: every new word exists in all four languages",
    apply: h => h.replace('vJoinsLine:"rejoint {l}",', '') },

  /* ---- V6.0.4: M12 opened, the opening watcher, the due-date card, the weekly Vision job. Run: MUT_ONLY="v604:" ---- */
  { name: 'v604: a passed opening date is never "overdue"', file: 'transit_data/src/11a-planned-panel.js',
    expect: 'v604: a target date that has passed is "overdue"; a future one, an end-of-month one not yet over, and a non-opening are not',
    apply: h => h.replace("return (next ? Date.parse(next + 'T00:00:00') : Date.parse(d.slice(0, 10) + 'T23:59:59')) < Date.now();", 'return false;') },
  { name: 'v604: the Vision card keeps saying "Target" after the date', file: 'transit_data/src/11a-planned-panel.js',
    expect: 'v604: the Vision card says "Was due … not yet confirmed open" instead of "Target" once the date passed',
    apply: h => h.replace("planOverdue(tg) ? t('vWasDue') : t('vTarget')", "t('vTarget')") },
  { name: 'v604: the alerts row keeps "Opens" after the day', file: 'transit_data/src/17-boot.js',
    expect: 'v604: the alerts list says the same for an opening whose day has passed',
    apply: h => h.replace("${due ? t('vWasDue') : t('opensOn')}", "${t('opensOn')}") },
  { name: 'v604: the stations that are not open yet are left off the line card', file: 'transit_data/src/12-strip-maps.js',
    expect: 'v604: the line card shows the not-open stations in the notices box',
    apply: h => h.replace('box.innerHTML = live ? notYetOpenHTML(line) + lineNoticesHTML(', 'box.innerHTML = live ? lineNoticesHTML(') },
  { name: 'v604: Turkish loses a new word',
    expect: 'v604: every new word exists in all four languages',
    apply: h => h.replace('vWasDue:"Beklenen tarih", ', '') },
  { name: 'v604: a project OpenStreetMap stops matching is dropped again', file: 'transit_data/process-planned.cjs',
    expect: 'v604: a project OpenStreetMap no longer matches keeps its last alignment, and is reported',
    apply: h => h.replace("if (!prev || !prev.paths || !prev.paths.length || !prev.geometry || prev.geometry.kind === 'none') return false;", 'return false;') },
  { name: 'v604: railway=planned ways are ignored again', file: 'transit_data/process-planned.cjs',
    expect: "v604: a way a mapper tags railway=planned counts as proposed (Antalya's 4th stage was retagged so in Dec 2026)",
    apply: h => h.replace("(/^(proposed|planned)$/.test(t.railway) ? 'proposed' : null)", "(t.railway === 'proposed' ? 'proposed' : null)") },
  { name: 'v604: the watcher ignores Metro İstanbul\'s list', file: 'transit_data/check-openings.cjs',
    expect: 'v604: watcher: flags a line Metro İstanbul runs that the app does not, a passed target date, and a lost match',
    apply: h => h.replace('if (inService) for (const r of inService) if (!run.has(r))', 'if (false) for (const r of inService) if (!run.has(r))') },
  { name: 'v604: the watcher flags a date that is not an opening', file: 'transit_data/check-openings.cjs',
    expect: 'v604: watcher: flags a line Metro İstanbul runs that the app does not, a passed target date, and a lost match',
    apply: h => h.replace("tg && tg.opening !== false && (tg.date || tg.end)", 'tg && (tg.date || tg.end)') },
  { name: 'v604: the watcher misses lost matches', file: 'transit_data/check-openings.cjs',
    expect: 'v604: watcher: flags a line Metro İstanbul runs that the app does not, a passed target date, and a lost match',
    apply: h => h.replace('if (l.geometry && l.geometry.kept)', 'if (false)') },
  { name: 'v604: the watcher job cannot write its issue', file: '.github/workflows/openings-watch.yml',
    expect: "v604: the daily watcher job runs on GitHub and writes one issue, with no secret beyond GitHub's own token",
    apply: h => h.replace('issues: write', 'issues: read') },
  { name: 'v604: the weekly job no longer lists lost matches', file: '.github/workflows/planned.yml',
    expect: 'v604: the weekly job lists lost matches for a person, and the six-city pin no longer blocks its refresh',
    apply: h => h.replace('["lostMatch", ', '[') },

  /* ---- V6.1: TurkMaps AI private test (relay/src/ai.mjs + the assistant's relay loop). Run: MUT_ONLY="v61:" ---- */
  { name: 'v61: Cloud AI ignores the developer switch', file: 'transit_data/src/19-assistant.js',
    expect: 'v61: Cloud AI is on only when the owner switched it on, with the developer switch on, outside the Play build',
    apply: h => h.replace("return !PLAY_APP && devOn() && lsStr('irn_ai_cloud') === '1';", "return !PLAY_APP && lsStr('irn_ai_cloud') === '1';") },
  { name: 'v61: Cloud AI runs in the Play build', file: 'transit_data/src/19-assistant.js',
    expect: 'v61: Cloud AI is on only when the owner switched it on, with the developer switch on, outside the Play build',
    apply: h => h.replace("return !PLAY_APP && devOn() && lsStr('irn_ai_cloud') === '1';", "return devOn() && lsStr('irn_ai_cloud') === '1';") },
  { name: 'v61: the tool results are not sent back', file: 'transit_data/src/19-assistant.js',
    expect: 'v61: the phone runs the tools the relay asks for and sends their results back, round after round, until an answer',
    apply: h => h.replace('rounds.push({ calls: r.calls, results });', 'rounds.push({ calls: r.calls, results: [] });') },
  { name: 'v61: the phone keeps asking the relay', file: 'transit_data/src/19-assistant.js',
    expect: "v61: anything other than an answer (the relay's own fallback, an error, too many rounds) leaves it to the phone",
    apply: h => h.replace('for(let i = 0; i < 5; i++){\n    let r; try{ r = await post(', 'for(let i = 0; i < 9; i++){\n    let r; try{ r = await post(').replace('for(let i = 0; i < 5; i++){\r\n    let r; try{ r = await post(', 'for(let i = 0; i < 9; i++){\r\n    let r; try{ r = await post(') },
  { name: "v61: the model's text is shown as markup", file: 'transit_data/src/19-assistant.js',
    expect: "v61: the model's **bold** shows as bold, and nothing else it writes becomes markup",
    apply: h => h.replace('function aiReplyHTML(s){ return svgEsc(s).replace(', 'function aiReplyHTML(s){ return String(s).replace(') },
  { name: 'v61: the relay lets any number through', file: 'relay/src/ai.mjs',
    expect: 'ai relay: a number in the answer must come from a tool result, as digits (Arabic-Indic too); line names are not numbers',
    apply: h => h.replace('export function verifyReplyNumbers(replyText, results, extraTexts) {', 'export function verifyReplyNumbers(replyText, results, extraTexts) { return { ok: true };') },
  { name: 'v61: the relay runs without the rate limiter', file: 'relay/src/ai.mjs',
    expect: 'ai relay: with no rate limiter or no daily counter it refuses (fails closed) and the phone answers',
    apply: h => h.replace('if (!env.AI_RATE_LIMITER) return toDevice("limiter_unavailable", headers, 503);', '') },
  { name: 'v61: the relay passes on a tool the app does not have', file: 'relay/src/ai.mjs',
    expect: "ai relay: the model's tool calls go back to the phone, only for the app's own tools, and the day's use is counted",
    apply: h => h.replace('if (!TOOL_NAMES.has(fn.name) || !args) continue;', 'if (!args) continue;') },
  { name: 'v61: the relay lets any website call it', file: 'relay/src/ai.mjs',
    expect: "ai relay: the app's pages may call it from a browser; other sites get no permission",
    apply: h => h.replace('if (origin && list.includes(origin)) Object.assign(h,', 'if (origin) Object.assign(h,') },
  { name: 'v61: a cut-off answer is shown', file: 'relay/src/ai.mjs',
    expect: "ai relay: an answer cut off by the length limit is not shown (half a route misleads); the limit leaves room for GLM's reasoning",
    apply: h => h.replace('if (fin === "length") return toDevice("cut_off", headers);', '') },
  { name: 'v61: any model may be asked for', file: 'relay/src/ai.mjs',
    expect: 'ai relay: the benchmark may choose one of the three shortlisted models, nothing else',
    apply: h => h.replace('const model = SHORTLIST.has(body.model) ? body.model :', 'const model = body.model ? body.model :') },

  /* ---- V6.1.1: TurkMaps AI memory, "like this", the airport rule and the facts Q&A. Run: MUT_ONLY="v611:" ---- */
  { name: 'v611: the phone does not send the conversation', file: 'transit_data/src/19-assistant.js',
    expect: 'v611: the phone sends the conversation so far and what is on screen with every question',
    apply: h => h.replace('rounds, history: where.history || [], screen: where.screen || null });', 'rounds, history: [], screen: where.screen || null });') },
  { name: 'v611: the phone remembers every exchange', file: 'transit_data/src/19-assistant.js',
    expect: 'v611: the phone remembers the last four exchanges, trimmed, and nothing older',
    apply: h => h.replace("return prev.concat([{ q: q.slice(0, 500), a: String(a || '').slice(0, 800) }]).slice(-4);", "return prev.concat([{ q: q.slice(0, 500), a: String(a || '').slice(0, 800) }]);") },
  { name: 'v611: an answer is not remembered', file: 'transit_data/src/19-assistant.js',
    expect: 'v611: the answer loop sends the history and the screen, remembers each answer, and forgets on a new province',
    apply: h => h.replace('if(said) aiHist = aiHistPush(aiHist, q, said);', '') },
  { name: 'v611: the screen summary drops the open line', file: 'transit_data/src/19-assistant.js',
    expect: 'v611: "like this": what is on screen is summarised (a planned route, an open line or station, a dropped pin), or nothing',
    apply: h => h.replace('if(st.line) o.open_line = { ref: st.line.ref, name: st.line.name };', '') },
  { name: 'v611: "the airport" picks one', file: 'transit_data/src/19-assistant.js',
    expect: 'v611: "the airport" in a province with two asks which one; a named airport or a one-airport province does not',
    apply: h => h.replace('if(own.length < 2) return null;', 'return null;') },
  { name: 'v611: a named airport is asked about anyway', file: 'transit_data/src/19-assistant.js',
    expect: 'v611: "the airport" in a province with two asks which one; a named airport or a one-airport province does not',
    apply: h => h.replace('if(words.some(w => f.includes(w))) return null;', '') },
  { name: "v611: the rider's own \"the airport\" is not checked", file: 'transit_data/src/19-assistant.js',
    expect: 'v611: the phone itself asks "which airport?" from the rider\'s own words, remembers it, and does not call the relay',
    apply: h => h.replace('const amb = aiAirportAmbiguity(q, airportsList(CITY_ID, CITY.airports || [], AIRPORTS_TR, CITY.center));\n      if(amb){', 'const amb = null;\n      if(amb){').replace('const amb = aiAirportAmbiguity(q, airportsList(CITY_ID, CITY.airports || [], AIRPORTS_TR, CITY.center));\r\n      if(amb){', 'const amb = null;\r\n      if(amb){') },
  { name: "v611: an extension's project counts as the line's contract", file: 'transit_data/src/19-assistant.js',
    expect: 'v611: city totals, projects with contract values, and an honest "not published" for anything else',
    apply: h => h.replace('const contracts = mine.filter(p => !extension(p) && p.contract_value_try).map(shortForms);', 'const contracts = mine.map(shortForms);') },
  { name: 'v611: the project list is sent whole and gets cut off', file: 'transit_data/src/19-assistant.js',
    expect: 'v611: every facts answer fits the 4000 characters the phone sends back, so it arrives whole and its numbers can be checked',
    apply: h => h.replace("const shortForms = p => { const o = { title: p.title,", "const shortForms = p => { const o = { ...p, title: p.title,") },
  { name: 'v611: the facts lose their source line', file: 'transit_data/src/19-assistant.js',
    expect: "v611: a line's facts come from the official fact sheet with their source, plus what the map itself shows, labelled",
    apply: h => h.replace("const onMap = ml ? Object.assign({}, ml, { note: \"from TurkMaps' own map, not an official figure\" }) : null;", 'const onMap = ml || null;') },
  { name: 'v611: a contract value is passed off as the cost', file: 'transit_data/src/19-assistant.js',
    expect: 'v611: city totals, projects with contract values, and an honest "not published" for anything else',
    apply: h => h.replace('it is not the total cost of the line.', 'it is the cost of the line.') },
  { name: 'v611: the relay drops the history', file: 'relay/src/ai.mjs',
    expect: 'ai relay v6.1.1: the conversation so far goes to the model as earlier turns, and what is on screen with the question',
    apply: h => h.replace('...history.flatMap((h) => [{ role: "user", content: h.q }, { role: "assistant", content: h.a }]),', '') },
  { name: 'v611: the relay takes any amount of history', file: 'relay/src/ai.mjs',
    expect: 'ai relay v6.1.1: history is cut to four turns and screen to 1500 characters; junk in either is ignored',
    apply: h => h.replace('.slice(-4).map((x) => ({ q: x.q.trim().slice(0, 500), a: x.a.trim().slice(0, 800) }));', '.map((x) => ({ q: x.q, a: x.a }));') },
  { name: "v611: a number from the rider's question counts", file: 'relay/src/ai.mjs',
    expect: "ai relay v6.1.1: a number from an earlier answer or from the screen may be repeated; one from the rider's own question may not",
    apply: h => h.replace('history.map((h) => h.a));', 'history.map((h) => h.a + " " + h.q));') },
  { name: 'v611: thousands separators are not read', file: 'relay/src/ai.mjs',
    expect: 'ai relay v6.1.1: big official numbers written with thousands separators are the same numbers',
    apply: h => h.replace('export function ungroupThousands(text) {', 'export function ungroupThousands(text) { return String(text || "");') },
  /* ---- the AI's fall-back note (owner, 21 Dec 2026: "yes add that note"). Run: MUT_ONLY="fallnote:" ---- */
  { name: 'fallnote: the relay\'s reason is dropped', file: 'transit_data/src/19-assistant.js',
    expect: 'fallnote: the phone learns why the AI did not answer (the relay\'s reason, or no connection)',
    apply: h => h.replace("if(r && r.status === 'fallback_to_device') return fail(r.reason || null);", "if(r && r.status === 'fallback_to_device') return null;") },
  { name: 'fallnote: every reason reads as "a problem"', file: 'transit_data/src/19-assistant.js',
    expect: 'fallnote: the reason is said in plain words (limit, fact check, connection, other)',
    apply: h => h.replace("const r = String(reason || '');", "const r = String(reason || ''); return 'aiWhyOther';") },
  { name: 'fallnote: the note is shown to riders too', file: 'transit_data/src/19-assistant.js',
    expect: 'fallnote: the chat says so before the map answers: AI gave up, or AI off on this device (owner only)',
    apply: h => h.replace('}else if(!PLAY_APP && devOn()) note = t("aiCloudOffNote");', '}else note = t("aiCloudOffNote");') },
  { name: 'fallnote: the note is never said', file: 'transit_data/src/19-assistant.js',
    expect: 'fallnote: the chat says so before the map answers: AI gave up, or AI off on this device (owner only)',
    apply: h => h.replace('if(note) aiSay(', 'if(false) aiSay(') },
  /* ---- V6.1.1.2: old copies of the map are refused (23 Dec 2026). Run: MUT_ONLY="v6112:" ---- */
  { name: 'v6112: a months-old copy is taken as data', file: 'transit_data/overpass.cjs',
    expect: 'v6112: an answer from a months-old copy is not data, and the log says how old it was',
    apply: h => h.replace("    if (old) return { ok: false, transient: true, reason: old };", "    if (false) return { ok: false, transient: true, reason: old };") },
  { name: 'v6112: an undated answer is trusted', file: 'transit_data/overpass.cjs',
    expect: 'v6112: an answer that does not say how old it is cannot be trusted either',
    apply: h => h.replace("if (!Number.isFinite(t)) return 'an answer", "if (!Number.isFinite(t)) return null && 'an answer") },
  { name: 'v6112: the limit is longer than the weekly jobs, so a refresh can go backwards', file: 'transit_data/overpass.cjs',
    expect: 'v6112: a copy minutes or a day behind is fine; the limit is shorter than the weekly jobs, so a refresh cannot go backwards',
    apply: h => h.replace('const MAX_COPY_AGE_DAYS = 3;', 'const MAX_COPY_AGE_DAYS = 30;') },
  { name: 'v6112: an old copy fails the job instead of trying the next mirror', file: 'transit_data/overpass.cjs',
    expect: 'v6112: askOverpass passes over an old copy and takes the up-to-date one',
    apply: h => h.replace("if (old) return { ok: false, transient: true, reason: old };", "if (old) return { ok: false, transient: false, reason: old };") },
  { name: 'v6112: one city of the planned lines comes from an old copy', file: 'transit_data/planned-lines.json',
    expect: 'v6112: the planned lines on the map are not from an old copy (each city within 60 days of the newest)',
    apply: h => { const P = JSON.parse(h); for (const l of P.cities.kocaeli) if (l.geometry) l.geometry.osmBase = '2026-06-01T08:52:28Z'; return JSON.stringify(P); } },
];

const original = fs.readFileSync(SRC, 'utf8');
/* V6.0: a row with `file` breaks that data file (e.g. transit_data/city-istanbul.json, where a city's lines and bus directory live
   since Wave 0) instead of index.html. The broken copy goes to its own temp file and the suite reads it through RAYNET_FILES
   (testkit/helpers.cjs read()); the page stays the real one. */
const TMP_DATA = path.join(os.tmpdir(), 'raynet-mutant-' + process.pid + '.json');
const fileText = {};
const textOf = f => (fileText[f] ??= fs.readFileSync(path.join(ROOT, f), 'utf8'));
let caughtCount = 0;
const problems = [];

console.log('Mutation check - each row must FAIL the named test.\n');

/* MUT_ONLY=<text>: run only the rows whose name contains it (a quick look at new rows; the full run takes over an hour). */
const ONLY = process.env.MUT_ONLY || '';
/* MUT_SHARD=i/n (V6.0.1): run only rows i, i+n, i+2n, … of the whole list, so CI can run n parts side by side; together they are
   every row exactly once. With no MUT_SHARD, all rows. */
const SHARD = /^(\d+)\/(\d+)$/.exec(process.env.MUT_SHARD || '');
const inShard = idx => !SHARD || idx % +SHARD[2] === +SHARD[1];
/* a value it cannot honour stops the run: 9/8 would run no rows (and pass), a typo would run every row past CI's time limit */
if (process.env.MUT_SHARD && (!SHARD || +SHARD[2] < 1 || +SHARD[1] >= +SHARD[2])) {
  console.error('MUT_SHARD must be i/n with 0 <= i < n (e.g. 3/8), not "' + process.env.MUT_SHARD + '"');
  process.exit(2);
}
const ROW_LIMIT_MS = 10 * 60 * 1000;   // one row's whole-suite run; a normal one takes 5-20 s
/* A row that times out is run ONCE more before it is reported. The limit is wall-clock time, and a laptop that goes to sleep
   (Modern Standby) mid-row freezes the suite with it: on waking the frozen row is past the limit at once. V5.2's full run
   (7-8 Dec 2026, 17 hours across a night's standby) reported four V4.9 notice rows "timed out" for exactly that, one per wake-up
   (03:02, 03:44, 07:50, 13:01); each is caught in about 15 s when run awake. A real hang times out again, so it is still reported. */
const ROW_TRIES = 2;
rows: for (const m of MUTATIONS.filter((x, idx) => (!ONLY || x.name.includes(ONLY)) && inShard(idx))) {
  const before = m.file ? textOf(m.file) : original;
  const mutated = m.apply(before);
  if (mutated === before) {
    console.log('  ??  ' + m.name);
    console.log('      SKIPPED - the anchor no longer exists in ' + (m.file || 'index.html') + '; update the mutation.');
    problems.push(m.name + ' (stale anchor)');
    continue;
  }
  let rowEnv;
  if (m.file) {
    fs.writeFileSync(TMP_DATA, mutated);
    rowEnv = { ...process.env, RAYNET_FILES: JSON.stringify({ [m.file]: TMP_DATA }) };
    delete rowEnv.RAYNET_HTML;
  } else {
    fs.writeFileSync(TMP, mutated);
    rowEnv = { ...process.env, RAYNET_HTML: TMP };
    delete rowEnv.RAYNET_FILES;
  }

  let out = '';
  for (let attempt = 1; attempt <= ROW_TRIES; attempt++) try {
    /* --test-reporter=tap: the "not ok N - name" lines below are TAP. Node 26 prints its "spec" format even when the output is
       piped, so without asking for TAP every row read as "not caught" (21 Nov 2026: 0 of 579 caught, the suite itself fine). */
    /* --test-timeout / --test-force-exit: a mutation can leave a test waiting on a promise that never settles
       ("a double press starts two location watches" did). With no limit the whole run stopped there for hours
       (21 Nov 2026). Now that test fails as "not ok … test timed out" - which is a catch - and the run goes on.
       Only on Node 22+: on GitHub's Node 20 the same two flags made "let a swatch also activate its chip" hang for the
       whole 6-hour job limit (PR #48, 22 Nov 2026), and without them Node 20 had always run that row in seconds. */
    const hangGuard = +process.versions.node.split('.')[0] >= 22 ? ['--test-timeout=60000', '--test-force-exit'] : [];
    out = execFileSync(process.execPath, ['--test', '--test-reporter=tap', ...hangGuard, ...SUITES], {
      cwd: ROOT,
      /* the last line of defence: one row may never hold the whole run (a full suite takes well under a minute) */
      timeout: ROW_LIMIT_MS, killSignal: 'SIGKILL',
      env: rowEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      /* execFileSync buffers 1MB by default. A mutation that breaks the whole script fails most
         of the suite at once, and each failure carries a TAP diagnostic block with a stack — at
         93 tests that runs past 1MB, execFileSync throws ENOBUFS, and the truncated stdout no
         longer contains the "not ok" line we are looking for. Five catastrophic mutations
         reported themselves UNCAUGHT for exactly that reason: the suite was working and the
         instrument reading it was not. A verification tool that under-reports as the suite
         grows is worse than none. */
      maxBuffer: 256 * 1024 * 1024,
    });
    break;
  } catch (e) {
    out = (e.stdout || '') + (e.stderr || '');
    // A non-zero exit is the NORMAL case here: the suite is supposed to fail. Losing the output
    // is not, and it looks identical to "not caught" unless we say so.
    if (e.code === 'ETIMEDOUT' || (e.signal === 'SIGKILL' && !out.includes('not ok'))) {
      if (attempt < ROW_TRIES) {
        console.log('  ..  ' + m.name + ' - timed out once (a sleep mid-row looks the same); running it again');
        continue;
      }
      console.log('  ??  ' + m.name);
      console.log('      TIMED OUT - the suite ran for over ' + ROW_LIMIT_MS / 60000 + ' minutes on this break, ' + ROW_TRIES + ' times, and was stopped.');
      problems.push(m.name + ' (timed out)');
      continue rows;
    }
    if (e.code === 'ENOBUFS' || /maxBuffer/i.test(String(e.message || ''))) {
      console.log('  ??  ' + m.name);
      console.log('      UNREADABLE - the suite\'s output overran the buffer, so this row proves nothing.');
      problems.push(m.name + ' (output truncated)');
      continue rows;
    }
    break;   // the normal case: the suite failed, and its output is read below
  }

  const escaped = m.expect.replace(/[.*+?^${}()|[\]\\]/g, ch => '\\' + ch);
  const caught = new RegExp('^not ok \\d+ - ' + escaped, 'm').test(out);
  if (caught) {
    console.log('  ok  ' + m.name);
    console.log('      caught by: "' + m.expect + '"');
    caughtCount++;
  } else {
    console.log('  !!  ' + m.name);
    console.log('      expected "' + m.expect + '" to fail, but the suite stayed green');
    problems.push(m.name + ' (not caught)');
  }
}

try { fs.unlinkSync(TMP); } catch { /* best effort */ }
try { fs.unlinkSync(TMP_DATA); } catch { /* best effort */ }

console.log('\n' + caughtCount + '/' + (ONLY ? MUTATIONS.filter(x => x.name.includes(ONLY)).length : MUTATIONS.length) + ' defects caught');
if (problems.length) {
  console.log('unresolved:\n  - ' + problems.join('\n  - '));
}
process.exit(problems.length ? 1 : 0);
