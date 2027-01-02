/* Structural integrity of the BUILT page.
 *
 * Every check here exists because the corresponding defect actually shipped. This is a
 * regression suite, not a wish list.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');

/* --- 1. The app parses -------------------------------------------------------------
   A patch script once expanded a "$&" inside a replacement string, splicing the matched
   source into the middle of a regex literal. index.html still loaded, Leaflet still loaded,
   and the entire application was dead: no map, no panels, stats stuck at 0. Nothing in the
   toolchain noticed. */
test('the inline application script parses', () => {
  assert.doesNotThrow(() => new vm.Script(H.appScript(), { filename: 'index.html#inline' }));
});

test('the service worker parses', () => {
  assert.doesNotThrow(() => new vm.Script(H.read('sw.js'), { filename: 'sw.js' }));
});

/* --- 2. The stylesheet is structurally whole ---------------------------------------
   An edit once left a stray comment terminator mid-sentence, silently killing every rule
   after it. (Writing this very comment reproduced the bug in the test file itself.) */
test('CSS comments and braces balance', () => {
  const css = H.appStyle();
  const open = (css.match(/\/\*/g) || []).length;
  const close = (css.match(/\*\//g) || []).length;
  assert.strictEqual(open, close, 'unbalanced CSS comments: ' + open + ' open vs ' + close + ' close');

  const stripped = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:[^"\\]|\\[\s\S])*"/g, '""')
    .replace(/'(?:[^'\\]|\\[\s\S])*'/g, "''");
  const ob = (stripped.match(/\{/g) || []).length;
  const cb = (stripped.match(/\}/g) || []).length;
  assert.strictEqual(ob, cb, 'unbalanced CSS braces: ' + ob + ' open vs ' + cb + ' close');
});

/* --- 3. Build tokens were all replaced --------------------------------------------- */
test('no build tokens survive into the shipped page', () => {
  const left = [...new Set([...H.html().matchAll(/__[A-Z][A-Z0-9_]*__/g)].map(m => m[0]))];
  assert.deepStrictEqual(left, [], 'unreplaced tokens: ' + left.join(', '));
});

/* --- 4. Every element the code reaches for actually exists -------------------------
   Catches a renamed or dropped id, which otherwise fails silently at run time. */
test('every getElementById target exists in the markup', () => {
  const html = H.html();
  const script = H.appScript();
  const ids = new Set(
    [...script.matchAll(/getElementById\(\s*['"]([\w-]+)['"]\s*\)/g)].map(m => m[1])
  );
  // An id is legitimate if it is in the served markup OR the script builds it at run time —
  // the mobile shell and the itinerary's progress note both create their elements.
  const created = new Set([
    ...[...script.matchAll(/\.id\s*=\s*['"]([\w-]+)['"]/g)].map(m => m[1]),
    ...[...script.matchAll(/id=\\?["']([\w-]+)\\?["']/g)].map(m => m[1]),
  ]);
  const missing = [...ids]
    .filter(id => html.indexOf('id="' + id + '"') < 0 && !created.has(id))
    .sort();
  assert.deepStrictEqual(missing, [], 'referenced, but neither in the markup nor created: ' + missing.join(', '));
});

/* --- 5. No calls to functions that do not exist ------------------------------------
   escapeHtml(...) was called 57 times and never defined anywhere; this codebase escapes
   with svgEsc. Every assistant answer threw, and the surrounding catch turned it into a
   polite "I couldn't match that" - a silent wrong answer rather than a visible crash. */
const BROWSER_GLOBALS = new Set([
  'require', 'eval', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'String', 'Number', 'Boolean',
  'Array', 'Object', 'Date', 'Math', 'JSON', 'Promise', 'Set', 'Map', 'WeakMap', 'WeakSet', 'RegExp',
  'Error', 'Symbol', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'BigInt',
  'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
  'fetch', 'alert', 'confirm', 'prompt', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI',
  'decodeURI', 'btoa', 'atob', 'structuredClone', 'queueMicrotask', 'matchMedia', 'getComputedStyle',
  'AbortController', 'Intl', 'URL', 'URLSearchParams', 'Headers', 'Request', 'Response', 'Blob',
  'FileReader', 'IntersectionObserver', 'ResizeObserver', 'MutationObserver', 'CustomEvent', 'Event',
  'KeyboardEvent', 'MouseEvent', 'TouchEvent', 'PointerEvent', 'Image', 'Audio', 'Worker',
  'Notification', 'navigator', 'document', 'window', 'console', 'localStorage', 'sessionStorage',
  'history', 'location', 'performance', 'screen', 'caches', 'crypto', 'DOMParser', 'XMLSerializer',
  'Uint8Array', 'Uint16Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'Int32Array', 'ArrayBuffer', 'DataView', 'TextEncoder', 'TextDecoder',
  'Proxy', 'Reflect', 'globalThis', 'isSecureContext', 'ServiceWorkerRegistration', 'Element',
  'HTMLElement', 'Node', 'NodeList', 'FormData', 'Option',
  'L',                       // Leaflet, loaded from the CDN before this script
]);
const KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'function', 'new', 'await', 'do',
  'else', 'delete', 'void', 'in', 'of', 'instanceof', 'yield', 'throw', 'case', 'with', 'super',
  'this', 'import', 'export', 'class', 'try', 'finally', 'const', 'let', 'var', 'async',
]);

test('no call to an undefined global', () => {
  const s = H.codeOnly(H.appScript() + '\n' + H.read('transit_data/walk.js') + '\n' + H.read('transit_data/day-money.js') + '\n' + H.read('transit_data/tourist.js') + '\n' + H.read('transit_data/boat-trips.js'));   // the page, and the walk and Tourist mode it fetches later; prose and string bodies are not source
  const declared = new Set();
  const collect = (re) => {
    for (const m of s.matchAll(re)) {
      if (!m[1]) continue;
      for (const raw of m[1].split(/[,\s]+/)) {
        const name = raw.replace(/[^\w$].*$/, '').trim();
        if (name && /^[A-Za-z_$]/.test(name)) declared.add(name);
      }
    }
  };
  collect(/\bfunction\s+([A-Za-z_$][\w$]*)/g);
  collect(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g);
  collect(/\bclass\s+([A-Za-z_$][\w$]*)/g);
  collect(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g);
  collect(/\bfunction\s*[\w$]*\s*\(([^)]*)\)/g);       // parameters
  collect(/\(([^()]*)\)\s*=>/g);                        // arrow parameters
  collect(/([A-Za-z_$][\w$]*)\s*=>/g);                  // single arrow parameter
  collect(/\b(?:const|let|var)\s*\{([^}]*)\}/g);        // destructured object
  collect(/\b(?:const|let|var)\s*\[([^\]]*)\]/g);       // destructured array

  // Lookbehind, not a consumed prefix character: in nested calls like `aiSay(escapeHtml(`, a
  // consuming pattern eats the "(" as part of the OUTER match and never sees the inner call —
  // which is precisely the call that was undefined.
  const called = new Set(
    [...s.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]{2,})\s*\(/g)].map(m => m[1])
  );
  const missing = [...called]
    .filter(n => !declared.has(n) && !BROWSER_GLOBALS.has(n) && !KEYWORDS.has(n))
    .sort();
  assert.deepStrictEqual(missing, [], 'called but never defined: ' + missing.join(', '));
});

/* A reference to a deleted VARIABLE is exactly as fatal as a call to a deleted function, and
   the check above only looked for calls. Deleting HW_CACHE while refactoring the router left
   `for(const k in HW_CACHE)` behind in the bus-loading path; the suite stayed green and the
   browser threw a ReferenceError the moment the lazy bus data landed — killing bus routing on
   every visit. Only SCREAMING_CASE names are checked: this project uses that convention for
   module-level data tables, which are the ones that get renamed and left dangling, and
   restricting it that way keeps the check free of false positives. */
test('no reference to an undefined shared data table', () => {
  /* codeOnly() keeps `${…}` interpolations, because they ARE code — but a string literal
     nested inside one survives with them, and `'date TBC'` then reads as a reference to a
     table called TBC. Strip quoted runs as well; nothing inside quotes can be a reference. */
  const s = H.codeOnly(H.appScript())
    .replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
  const declared = new Set();
  for (const m of s.matchAll(/\bfunction\s+([A-Z][A-Z0-9_]{2,})\b/g)) declared.add(m[1]);
  /* One statement can declare several names — `const GAP=46, PADX=30, TY=64;` — and reading
     only the first turns every later one into a false alarm. Take the whole declaration list
     and pick out each name that begins a declarator. */
  for (const m of s.matchAll(/\b(?:const|let|var)\s+([^;\n]+)/g)) {
    for (const part of m[1].split(',')) {
      const name = /^\s*([A-Z][A-Z0-9_]{2,})\s*(?:=|$)/.exec(part);
      if (name) declared.add(name[1]);
    }
  }
  // build-time tokens are injected as `const X = {...}` too, so the same scan covers them
  const used = new Set();
  for (const m of s.matchAll(/(?<![.\w$])([A-Z][A-Z0-9_]{2,})(?![\w$])/g)) used.add(m[1]);

  const KNOWN = new Set(['NaN', 'Infinity', 'JSON', 'Math', 'Object', 'Array', 'String', 'Number',
    'Boolean', 'Date', 'RegExp', 'Error', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'Symbol',
    'Intl', 'URL', 'Blob', 'FormData', 'Headers', 'Request', 'Response', 'AbortController',
    'TextEncoder', 'TextDecoder', 'Uint8Array', 'Int16Array', 'Int32Array', 'Float32Array', 'Float64Array',
    'Float64Array', 'ArrayBuffer', 'DataView', 'Function', 'Proxy', 'Reflect', 'BigInt',
    'DOMParser', 'XMLHttpRequest', 'WebSocket', 'Worker', 'Notification', 'Image', 'Audio',
    'CustomEvent', 'Event', 'KeyboardEvent', 'MouseEvent', 'L', 'GET', 'POST', 'PUT', 'DELETE',
    'UTC', 'ID', 'URI', 'HTML', 'CSS', 'API', 'OK']);
  const missing = [...used].filter(n => !declared.has(n) && !KNOWN.has(n)).sort();
  assert.deepStrictEqual(missing, [],
    'referenced but never defined: ' + missing.join(', '));
});

/* --- 6. Supply chain and secrets ---------------------------------------------------- */
test('the page loads no file from a CDN or any other host (V4.3); anything that ever does must be integrity-pinned', () => {
  // Leaflet and the three typefaces are shipped with the app, so a visit sends nothing to a file host. If a CDN file is ever added
  // again it must carry integrity AND crossorigin (SRI without crossorigin is not enforced at all) - and this test then needs
  // the host's name added to the privacy policy, which the test in privacy.test.cjs also insists on.
  const tags = [...H.html().matchAll(/<(?:script|link)[^>]+(?:src|href)="https?:\/\/[^"]*"[^>]*>/g)].map(m => m[0])
    .filter(t => !/rel="(?:canonical|alternate|me|help)"/.test(t) && !/rel="manifest"/.test(t));
  const outside = tags.filter(t => !/property=|<a /.test(t));
  const unpinned = outside.filter(t => !/integrity="sha\d{3}-/.test(t) || !/crossorigin/.test(t));
  assert.deepStrictEqual(unpinned.map(t => t.slice(0, 80)), [], 'a script or stylesheet from another host, without enforced SRI');
  assert.deepStrictEqual(outside.map(t => t.slice(0, 80)), [], 'the page loads a file from another host again; ship it with the app instead (vendor/README.md)');
});

test('no API key is baked into the shipped page (except, once, the PUBLIC Firebase web key in const FIREBASE)', () => {
  /* V4.6.3: Google's Firebase web key looks like any Google key (AIza...) but is public by design: it only names the project, and
     firebase/firestore.rules protect the data. It is allowed exactly once, inside const FIREBASE, and nowhere else. */
  const html = H.html(), fb = /const FIREBASE = \{"apiKey":"(AIza[0-9A-Za-z_-]{20,})","projectId":"[a-z0-9-]+"\};/.exec(html);
  const found = html.match(/sk-ant-[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{20,}/g) || [];
  const bad = found.filter((k, i) => !(fb && k === fb[1] && found.indexOf(k) === i));
  assert.deepStrictEqual(bad, [], 'secret-shaped string found in the build');
});

/* --- 7. the split source assembles into exactly what ships -------------------------
   The application lives in transit_data/src/*.js and is concatenated, in filename order, into
   the one inline script. Nothing enforces that relationship at run time, so an orphaned file, a
   stray name that sorts wrongly, or an edit to the built page instead of the source would all
   go unnoticed. Assembling here and comparing is the check. */
const fs = require('node:fs');
const path = require('node:path');

test('the shipped script is exactly the concatenated source', () => {
  const src = path.join(H.DATA, 'src');
  assert.ok(fs.existsSync(src), 'transit_data/src is missing');
  const files = fs.readdirSync(src).filter(f => f.endsWith('.js')).sort();
  assert.ok(files.length >= 5, 'expected the app to be split across several files, found ' + files.length);

  const assembled = require('../slim-comments.cjs')(files.map(f => fs.readFileSync(path.join(src, f), 'utf8')).join(''));
  const shipped = H.appScript();

  // the build substitutes data tokens into the source, so compare the parts that cannot move:
  // every source file's first and last non-blank line must appear in the shipped script, in order
  let cursor = 0;
  const drift = [];
  for (const f of files) {
    const body = require('../slim-comments.cjs')(fs.readFileSync(path.join(src, f), 'utf8')).split('\n').map(l => l.replace(/\r$/, ''));   // the build ships long comments as one line
    const anchor = body.find(l => l.trim().length > 20 && !l.includes('__'));
    if (!anchor) continue;
    const at = shipped.indexOf(anchor, cursor);
    if (at < 0) drift.push(f + ': its content is not in the shipped script');
    else cursor = at;
  }
  assert.deepStrictEqual(drift, [], drift.join('; '));

  // and the assembled length must match once tokens are accounted for: the shipped script can
  // only be LONGER, never shorter, because substitution replaces short tokens with real data
  assert.ok(shipped.length >= assembled.length - 200,
    'the shipped script is shorter than its source — a file is not being concatenated');
});

/* --- 7. Design tokens ----------------------------------------------------------------
 * A second visual experience is only possible if the palette lives in one place. It did not:
 * the same "positive" green was written out as a literal in the fare chip, the open-now badge,
 * the step-free badge, the active tab and the mobile nav, each with a second copy under
 * body.light — and components that never got that second copy rendered a pale dark-theme ink on
 * a light background, every one of them below the WCAG AA contrast threshold.
 *
 * These guard the extraction rather than the appearance: a new rule that writes one of these
 * inks as a literal re-creates exactly the problem that was just removed, and nothing else in
 * the suite would notice.
 */
const SEMANTIC_INKS = {
  '#7CF0BE': '--ok-ink',      '#067A54': '--ok-ink',
  '#F5A623': '--warn-ink',    '#7A5200': '--warn-ink',
  '#F08287': '--danger-ink',  '#A32227': '--danger-ink',
  '#FCD97C': '--gold-ink',    '#B45309': '--gold-ink',
  '#DDB9FF': '--violet-ink',  '#7C3AED': '--violet-ink',
  '#0369A1': '--sky-ink',
  '#FF9AA6': '--crimson-ink', '#B4121F': '--crimson-ink',
};

function styleBlock() {
  const m = /<style>([\s\S]*?)<\/style>/.exec(H.html());
  assert.ok(m, 'no <style> block in the shipped page');
  return m[1];
}

test('no rule re-hardcodes a colour that has a semantic token', () => {
  const css = styleBlock();
  const offenders = [];
  css.split('\n').forEach((ln, i) => {
    if (/--[a-z0-9-]+\s*:/.test(ln)) return;              // the token definitions themselves
    if (/conic-gradient|linear-gradient|radial-gradient/.test(ln)) return;  // brand artwork, deliberately literal
    for (const lit in SEMANTIC_INKS) {
      if (new RegExp(lit, 'i').test(ln))
        offenders.push('line ' + (i + 1) + ': ' + lit + ' should be var(' + SEMANTIC_INKS[lit] + ') — ' + ln.trim().slice(0, 70));
    }
  });
  assert.deepStrictEqual(offenders, [],
    'colour literals that already have a token:\n  ' + offenders.join('\n  '));
});

test('every semantic ink is defined for both themes', () => {
  const css = styleBlock();
  const inks = [...new Set(Object.values(SEMANTIC_INKS))];
  const root = /:root\{([\s\S]*?)\n  \}/.exec(css);
  const light = /body\.light\{([\s\S]*?)\n  \}/.exec(css);
  assert.ok(root && light, 'the :root or body.light token block could not be found');
  const missing = [];
  for (const ink of inks) {
    if (!new RegExp(ink + '\s*:').test(root[1])) missing.push(ink + ' (dark)');
    /* A token with no light value silently falls back to the dark one, which is precisely the
       defect this replaced — an ink meant for a dark surface, painted on a light one. */
    if (!new RegExp(ink + '\s*:').test(light[1])) missing.push(ink + ' (light)');
  }
  assert.deepStrictEqual(missing, [], 'semantic inks missing a definition: ' + missing.join(', '));
});

test('token coverage of the stylesheet does not regress', () => {
  const css = styleBlock();
  let defining = 0, inRules = 0;
  for (const ln of css.split('\n')) {
    /* rgba(var(--gold-rgb),.15) is tokenised, not a literal. Counting it as one made the
       measure punish exactly the refactor it exists to encourage. */
    const n = (ln.match(/#[0-9a-fA-F]{3,6}\b/g) || []).length + (ln.match(/rgba?\((?!var)/g) || []).length;
    if (/--[a-z0-9-]+\s*:/.test(ln)) defining += n; else inRules += n;
  }
  const pct = Math.round(100 * defining / (defining + inRules));
  /* A ratchet, not a target. It started at 15%; the floor exists so that adding a screenful of
     new literals cannot quietly undo the extraction. Raise it when the number genuinely rises. */
  assert.ok(pct >= 24,
    'token coverage fell to ' + pct + '% (' + defining + ' defining vs ' + inRules +
    ' inside rules) — new colour literals are being added faster than they are tokenised');
});

/* --- 8. Visual experiences -----------------------------------------------------------
 * A second experience is only worth having if it is a different argument, not a different
 * palette. "Paper" states that the map is a document: opaque cards instead of translucent
 * glass, hairline rules instead of bloom, small radii, and near-monochrome chrome so the line
 * colours carry the meaning. Its whole claim is readability, so that claim is enforced here
 * rather than asserted in a comment.
 */
/* Merges EVERY block with this selector. An experience may declare its tokens in more than one
   place — Paper states its palette next to the colour reasoning and its type ramp next to the
   density reasoning — and reading only the first block reported the second half as missing. */
/* A block ends at its FIRST closing brace, and comments are removed before matching.

   It used to end at the next "\n  }", which only works if every rule is written across several
   lines. Paper has a one-line rule, `body.paper{--r-pill:6px;}`, with no newline before its
   brace — so the match ran on past it and swallowed the whole of the NEXT token block, which
   was Atlas's, the day Atlas was inserted after Paper. Paper then appeared to define tokens it
   does not, and two of its guarantees (it restates the whole palette; it clears AA) kept
   passing against a palette with a hole in it. The mutation suite caught that, not the tests. */
function tokenBlock(css, selector) {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = new RegExp('(?:^|[\\s}])' + selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}', 'g');
  const out = {};
  let m, found = false;
  while ((m = re.exec(bare)) !== null) {
    found = true;
    for (const d of m[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  }
  assert.ok(found, 'token block not found: ' + selector);
  return out;
}
const srgb = (h) => { h = h.replace('#', '').trim(); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)); };
const relLum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a, b) => { const L1 = relLum(a), L2 = relLum(b);
  return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };

test('every declared experience has a stylesheet and a control', () => {
  const script = H.appScript(), html = H.html();
  const m = /const UI_STYLES = \[([^\]]+)\]/.exec(script);
  assert.ok(m, 'UI_STYLES is gone — the experiences are no longer enumerated');
  const styles = [...m[1].matchAll(/'([a-z]+)'/g)].map(x => x[1]);
  assert.ok(styles.includes('neon'), 'the default experience is missing from the list');
  const css = H.appStyle();
  const missing = [];
  for (const s of styles) {
    if (s !== 'neon' && !new RegExp('body\.' + s + '\{').test(css)) missing.push(s + ' (no token block)');
    // an experience nobody can select is an experience nobody has
    if (html.indexOf('data-uis="' + s + '"') < 0) missing.push(s + ' (no control)');
  }
  assert.deepStrictEqual(missing, [], 'declared but not deliverable: ' + missing.join(', '));
});

test('Paper restates the whole palette, not part of it', () => {
  const css = H.appStyle();
  const base = tokenBlock(css, ':root');
  const dark = tokenBlock(css, 'body.paper');
  const light = tokenBlock(css, 'body.paper.light');
  /* A token the experience does not restate silently inherits the default's — which is how a
     "new" palette ends up with the old neon green in it. Every colour token that :root defines
     must be answered by the dark variant. */
  const colourish = Object.keys(base).filter(k => /^(--(?:ok|warn|danger|gold|violet|sky|crimson)-(?:ink|rgb)|--accent|--accent-2|--text|--muted|--dim|--panel|--obsidian|--stroke|--stroke-2|--surface|--surface-2|--track|--ring|--btn-ink|--grad-accent|--gold)$/.test(k));
  const unanswered = colourish.filter(k => !(k in dark));
  assert.deepStrictEqual(unanswered, [],
    'Paper inherits these from the default palette instead of restating them: ' + unanswered.join(', '));
  assert.ok(Object.keys(light).length >= 15, 'the Paper light variant is too thin to be a palette');
});

test('Paper meets AA on its own surface, in both themes', () => {
  const css = H.appStyle();
  for (const [label, sel] of [['dark', 'body.paper'], ['light', 'body.paper.light']]) {
    const t = tokenBlock(css, sel);
    const bg = srgb(t['--obsidian']);
    const fails = [];
    for (const k of Object.keys(t)) {
      /* --btn-ink is deliberately excluded: it is the ink ON a button's accent fill, not on the
         page, so measuring it against the surface asks the wrong question — it scored 1.04
         because near-black on near-black is exactly what it should be behind an accent. It is
         checked against --accent below instead. */
      if (k === '--btn-ink') continue;
      if (!/-ink$|^--text$|^--muted$|^--dim$|^--accent$/.test(k)) continue;
      if (!/^#[0-9a-fA-F]{6}$/.test(t[k])) continue;
      const r = contrast(srgb(t[k]), bg);
      if (r < 4.5) fails.push(k + ' ' + r.toFixed(2) + ' on ' + t['--obsidian']);
    }
    // the button ink has to be readable on the accent it sits on
    if (/^#[0-9a-fA-F]{6}$/.test(t['--btn-ink'] || '') && /^#[0-9a-fA-F]{6}$/.test(t['--accent'] || '')) {
      const r = contrast(srgb(t['--btn-ink']), srgb(t['--accent']));
      if (r < 4.5) fails.push('--btn-ink ' + r.toFixed(2) + ' on --accent ' + t['--accent']);
    }
    /* The point of this variant is that it can be read. The default light theme ships
       --gold-ink at 4.31; a palette written from scratch has no excuse for shipping a tier
       under the threshold. */
    assert.deepStrictEqual(fails, [], 'Paper ' + label + ' has tiers below WCAG AA: ' + fails.join(', '));
  }
});

test('Paper is a structural change, not only a palette', () => {
  const css = H.appStyle();
  /* Whole rules, not matching LINES. A multi-line selector puts the declarations on later
     lines, so a line filter looking for "body.paper" never saw backdrop-filter:none at all and
     reported it missing while it sat two lines below. */
  const rules = (css.match(/body\.paper[^{]*\{[^}]*\}/g) || [])
    .filter(r => !/^\s*body\.paper(\.light)?\s*\{/.test(r))     // the token blocks are not structure
    .join('\n');
  /* If this ever reduces to token declarations alone, Paper has become the thing the brief
     explicitly rules out: blue changed to purple. */
  assert.ok(/backdrop-filter\s*:\s*none/.test(rules),
    'Paper no longer turns off the glass — its central claim is opaque cards over the map');
  assert.ok(/border-radius\s*:\s*[0-6]px/.test(rules), 'Paper no longer flattens the corner radius');
  assert.ok(rules.split('\n').length >= 12,
    'Paper has shrunk to a palette swap; it is meant to restate shape and elevation too');
});

/* --- 9. The size ramp -----------------------------------------------------------------
 * 143 font-size declarations sat on eight tiers between 7.5 and 10.5 px. That is a scale, so
 * it became one. Padding deliberately did not: it runs to 96 distinct values across 157
 * declarations, which is per-component tuning, and snapping it onto four steps would have
 * redesigned the default while claiming to extract it.
 *
 * The ramp's value is that ONE restatement reaches all 143 — which is also its risk, since a
 * typo in a tier resizes a third of the interface at once.
 */
const FS_RAMP = { '--fs-1': '7.5px', '--fs-2': '7.8px', '--fs-3': '8px', '--fs-4': '8.5px',
                  '--fs-5': '9px', '--fs-6': '9.5px', '--fs-7': '10px', '--fs-8': '10.5px' };

test('the size ramp still holds the values it replaced', () => {
  const root = tokenBlock(H.appStyle(), ':root');
  const wrong = [];
  for (const k in FS_RAMP) {
    if (root[k] !== FS_RAMP[k]) wrong.push(k + ' is ' + (root[k] || '(missing)') + ', was ' + FS_RAMP[k]);
  }
  assert.deepStrictEqual(wrong, [],
    'the default type scale has moved — 143 declarations changed size: ' + wrong.join(', '));
});

test('no rule hard-codes a size the ramp already covers', () => {
  const css = H.appStyle();
  const sizes = new Set(Object.values(FS_RAMP));
  const offenders = [];
  css.split('\n').forEach((ln, i) => {
    // an experience restates the ramp by declaring the tokens; that is the mechanism, not a leak
    if (/--fs-\d\s*:/.test(ln)) return;
    if (/body\.(paper|calm|large-text)/.test(ln)) return;
    for (const m of ln.matchAll(/font-size:\s*([0-9.]+px)/g))
      if (sizes.has(m[1])) offenders.push('line ' + (i + 1) + ': ' + m[1] + ' — ' + ln.trim().slice(0, 60));
  });
  assert.deepStrictEqual(offenders, [],
    'sizes written as literals that the ramp covers:\n  ' + offenders.join('\n  '));
});

test('Paper restates the whole ramp, upward', () => {
  const css = H.appStyle();
  const paper = tokenBlock(css, 'body.paper');
  const px = v => parseFloat(String(v).replace('px', ''));
  const missing = Object.keys(FS_RAMP).filter(k => !(k in paper));
  /* A partly-restated ramp is worse than none: some tiers lift and others do not, so the type
     hierarchy the default established quietly inverts. */
  assert.deepStrictEqual(missing, [], 'Paper restates only part of the type scale: ' + missing.join(', '));
  const shrunk = Object.keys(FS_RAMP).filter(k => px(paper[k]) < px(FS_RAMP[k]));
  assert.deepStrictEqual(shrunk, [],
    'Paper makes these tiers SMALLER than the default, which is the opposite of its claim: ' + shrunk.join(', '));
  // and the ramp must stay ordered, or tier 8 stops being bigger than tier 1
  const vals = Object.keys(FS_RAMP).map(k => px(paper[k]));
  for (let i = 1; i < vals.length; i++)
    assert.ok(vals[i] >= vals[i - 1], 'Paper’s ramp is not monotonic at --fs-' + (i + 1));
});

test('the uniform radii are tokens, not repeated literals', () => {
  const css = H.appStyle();
  const root = tokenBlock(css, ':root');
  assert.strictEqual(root['--r-pill'], '99px', '--r-pill has moved from the value it replaced');
  assert.strictEqual(root['--r-round'], '50%', '--r-round has moved from the value it replaced');
  const leaks = [];
  css.split('\n').forEach((ln, i) => {
    if (/--r-(pill|round)\s*:/.test(ln)) return;
    for (const m of ln.matchAll(/border-radius:\s*(99px|50%)\s*[;}]/g))
      leaks.push('line ' + (i + 1) + ': ' + m[1]);
  });
  assert.deepStrictEqual(leaks, [], 'pill/circle radii written as literals again: ' + leaks.join(', '));
});

/* --- 10. a disrupted line is MARKED, not replaced ---------------------------------------------
   The overlay used to be a red-cased yellow caution band: measured on the shipped page it drew
   at 8.1px over B2's own 3.5px line — 2.3x its width, fully opaque, in colours belonging to no
   line on the map. You could see that something was wrong and could no longer see what it was
   wrong on: a suspended B2 read as an orange line matching nothing in the legend.

   V4.8.1 (19 Nov 2026): the owner asked for the red-and-yellow caution band back. It returns keeping the lesson above: the
   line's OWN colour runs down the middle of the band, so you can still see which line the fault is on. These tests now hold that. */
test('the caution band still says which line it is on: the line\'s own colour runs down its middle', () => {
  const src = H.appScript().replace(/\r\n/g, '\n');
  const core = src.match(/const core = Math\.max\([\d.]+, base \* ls\);/);
  assert.ok(core, 'the marking no longer measures itself against the line\'s drawn weight');
  const seamW = src.match(/const seamW\s*= Math\.max\([\d.]+, core \* ([\d.]+)\);/);
  assert.ok(seamW, 'the band has no strip of the line\'s own colour any more');
  assert.ok(parseFloat(seamW[1]) >= 0.5, 'the line\'s colour down the middle is ' + seamW[1] + ' of its width — too thin to tell which line it is');
  assert.ok(/const seam\s*= sharedPolyline\(line, 0, coords, \{ renderer:hazardRenderer, color:line\.color, weight:seamW,\s*\n\s*opacity:1,/.test(src),
    'the strip down the middle is not in the line\'s own colour, fully opaque');
  assert.ok(src.indexOf('yellow.addTo(disruptionLayer); seam.addTo(disruptionLayer)') > 0, 'the line\'s colour is drawn UNDER the yellow, so it is hidden');
});

test('the caution band is red and yellow, and only a little wider than the line', () => {
  const src = H.appScript().replace(/\r\n/g, '\n');
  assert.ok(/const yellow= sharedPolyline\(line, 0, coords, \{ renderer:hazardRenderer, color:'#F5C518'/.test(src), 'the yellow band is gone');
  assert.ok(/const red\s*= sharedPolyline\(line, 0, coords, \{ renderer:hazardRenderer, color:'#D42A2A'/.test(src), 'the red casing is gone');
  const yel = src.match(/const yelW = core \+ ([\d.]+);/), red = src.match(/const redW = yelW \+ ([\d.]+);/);
  assert.ok(yel && red, 'the band no longer sizes itself from the line');
  assert.ok(parseFloat(yel[1]) + parseFloat(red[1]) <= 6, 'the band is ' + (parseFloat(yel[1]) + parseFloat(red[1])) + ' px wider than the line: it swallows the map around it');
});

test('a suspended line is dashed, and gets its own dash back', () => {
  const src = H.appScript();
  assert.ok(/const SUSP_DASH = '3,6';/.test(src), 'a suspended line no longer reads differently from a running one');
  /* Restoring a REMEMBERED dash is the whole mechanism for "back online": hard-coding null
     would flatten every line that is legitimately dashed — ferries, planned lines, branches. */
  assert.ok(/if\(o\._normDash === undefined\) o\._normDash = o\.pl\.options\.dashArray \|\| null;/.test(src),
    'the line\'s original dash is not remembered, so clearing a fault cannot restore it');
  assert.ok(/const want = susp\.has\(o\.ref\) \? SUSP_DASH : o\._normDash;/.test(src),
    'a line that recovers is not put back to its own styling');
  // canvas does not repaint on a style change unless the weight moved
  assert.ok(/o\.pl\.setStyle\(\{ dashArray: want \}\);\s*\n\s*o\.pl\.redraw\(\);/.test(src),
    'the dash change is never painted — canvas only repaints itself when the weight changes');
  // and a line down end-to-end must not ALSO get a stripe down its whole length
  assert.ok(/const bands = suspended \? \[\] : disruptionPaths\(d\)/.test(src),
    'a fully suspended line is dashed AND striped end to end — twice the ink, no extra information');
});

/* --- 11. the basemaps must stay keyless, and must stay capped ---------------------------------
   This is a public static site: a key written into the page is a key given away, so a provider
   that needs one cannot be used here at all. CARTO started enforcing exactly that and did it
   with HTTP 200 — a valid PNG whose content was the words "API KEY REQUIRED", for a measured
   29% of tiles in one İstanbul viewport. Nothing in the app could see it.

   maxNativeZoom is the other half. Esri's tile pyramids stop carrying data at a depth the
   service metadata does not admit to (Dark Gray Canvas advertises LOD 23 and ends at z16);
   without the cap Leaflet requests tiles that come back, again with HTTP 200, reading "Map data
   not yet available". Two providers, same trap. */
test('every basemap is keyless and depth-capped', () => {
  const src = H.appScript();
  assert.ok(!/cartocdn/.test(src), 'a CARTO basemap is back — it serves placeholders without an API key');
  /* the raster maps are in two tables now: RASTER_BASES (the regraded Esri pair, which is also what a vector map falls back
     to) and BASES (the choice between vector and raster, plus satellite) */
  const blocks = ['RASTER_BASES', 'BASES'].map(n => {
    const m = src.match(new RegExp('const ' + n + ' = \\{[\\s\\S]*?\\n\\};'));
    assert.ok(m, 'the ' + n + ' table is gone');
    return m[0];
  });
  const block = [blocks.join('\n')];
  assert.ok(!/[?&](api_?key|access_?token|key)=/i.test(block[0]),
    'a basemap URL carries a key — this page is public, so that key is published with it');
  // the vector map's own tile, font and style addresses are public too
  for (const c of ['VEC_TILEJSON', 'VEC_GLYPHS']) {
    const m = src.match(new RegExp('const ' + c + ' = ([^;]+);'));
    assert.ok(m, c + ' is gone');
    assert.ok(!/[?&](api_?key|access_?token|key)=/i.test(m[1]), c + ' carries a key — the page is public, so that key is published with it');
  }
  const layers = (block[0].match(/L\.tileLayer\(|new AtlasTiles\(/g) || []).length;
  const caps = (block[0].match(/maxNativeZoom:\s*\d+/g) || []).length;
  assert.ok(layers >= 3, 'expected the dark, light and satellite basemaps, found ' + layers);
  assert.strictEqual(caps, layers,
    `${layers} basemaps but ${caps} maxNativeZoom caps — an uncapped layer requests tiles past its ` +
    'coverage and gets a "Map data not yet available" placeholder at HTTP 200');
});

/* --- 12. Atlas: the default experience ------------------------------------------------------
   The map and the chrome designed as one object, and a regrade of the basemap rather than a
   filter over it. These guard what is easy to lose: that it IS the default, that it restates
   its palette completely, that it meets AA on its own surface, and that it is a structural
   argument and not a recolour. */
test('Neon is the default experience, and the others are still selectable', () => {
  const script = H.appScript(), html = H.html();
  assert.ok(/const DEFAULT_UI_STYLE = 'neon';/.test(script), 'Neon (the dark grey-and-black look) is no longer the default');
  const m = /const UI_STYLES = \[([^\]]+)\]/.exec(script);
  const styles = [...m[1].matchAll(/'([a-z]+)'/g)].map(x => x[1]);
  for (const s of ['atlas', 'neon', 'calm', 'paper'])
    assert.ok(styles.includes(s), s + ' is gone from the experiences — nothing is to be removed, only the default moves');
  assert.ok(html.indexOf('data-uis="atlas"') >= 0 && html.indexOf('data-uis="neon"') >= 0, 'a control is missing');
  // a saved choice always wins: only a device with NO saved style moves to the new default
  /* Pin the INITIALISER itself. The same ternary also appears in setUiStyle(), so matching it
     anywhere was satisfied by that copy and removing the one that reads the saved choice at
     boot left this green — found by the mutation suite, not by this test. */
  assert.ok(/localStorage\.getItem\('irn_uistyle'\);\s*return UI_STYLES\.indexOf\(v\) >= 0 \? v : DEFAULT_UI_STYLE;/.test(script),
    'a saved experience no longer takes precedence over the default at boot');
});

test('Atlas restates the whole palette, in both themes', () => {
  const css = H.appStyle();
  const base = tokenBlock(css, ':root');
  const dark = tokenBlock(css, 'body.atlas');
  const light = tokenBlock(css, 'body.atlas.light');
  const colourish = Object.keys(base).filter(k => /^(--(?:ok|warn|danger|gold|violet|sky|crimson)-(?:ink|rgb)|--accent|--accent-2|--text|--muted|--dim|--panel|--obsidian|--stroke|--stroke-2|--surface|--surface-2|--track|--ring|--btn-ink|--grad-accent|--gold)$/.test(k));
  const dMissing = colourish.filter(k => !(k in dark)), lMissing = colourish.filter(k => !(k in light));
  assert.deepStrictEqual(dMissing, [], 'Atlas (night) inherits these from the neon palette: ' + dMissing.join(', '));
  assert.deepStrictEqual(lMissing, [], 'Atlas (day) inherits these from the neon palette: ' + lMissing.join(', '));
});

test('Atlas meets AA on its own surface, in both themes', () => {
  const css = H.appStyle();
  for (const [label, sel] of [['night', 'body.atlas'], ['day', 'body.atlas.light']]) {
    const t = tokenBlock(css, sel);
    const bg = srgb(t['--obsidian']), fails = [];
    for (const k of Object.keys(t)) {
      if (k === '--btn-ink') continue;                   // measured against the accent gradient below
      if (!/-ink$|^--text$|^--muted$|^--dim$|^--accent$/.test(k)) continue;
      if (!/^#[0-9a-fA-F]{6}$/.test(t[k])) continue;
      const r = contrast(srgb(t[k]), bg);
      if (r < 4.5) fails.push(k + ' ' + r.toFixed(2) + ' on ' + t['--obsidian']);
    }
    /* the gradient is what buttons actually paint, so BOTH of its stops are checked, not just
       --accent: a pretty gradient whose lighter end fails under white ink is a real defect */
    const stops = [...(t['--grad-accent'] || '').matchAll(/#[0-9a-fA-F]{6}/g)].map(x => x[0]);
    assert.ok(stops.length >= 2, label + ': --grad-accent has no readable stops');
    for (const st of stops) {
      const r = contrast(srgb(t['--btn-ink']), srgb(st));
      if (r < 4.5) fails.push('--btn-ink ' + r.toFixed(2) + ' on gradient stop ' + st);
    }
    assert.deepStrictEqual(fails, [], 'Atlas ' + label + ' has tiers below WCAG AA: ' + fails.join(', '));
  }
});

test('Atlas is a structural change, not only a palette', () => {
  const css = H.appStyle();
  const rules = (css.match(/body\.atlas[^{]*\{[^}]*\}/g) || [])
    .filter(r => !/^\s*body\.atlas(\.light)?\s*\{/.test(r)).join('\n');
  assert.ok(/border-radius\s*:\s*16px/.test(rules), 'Atlas no longer sets its card radius');
  assert.ok(/box-shadow\s*:\s*0 1px 2px/.test(rules), 'Atlas no longer replaces the neon bloom with a quiet shadow');
  assert.ok(/body\.atlas \.leaflet-bar a\{background:var\(--panel\)/.test(css),
    'the zoom controls are hard-coded dark again — by day they sit as dark chips on a pale map');
  assert.ok(rules.split('\n').length >= 10, 'Atlas has shrunk to a palette swap');
});

test('line outlines replace the glow, and the glow comes back for the other experiences', () => {
  const src = H.appScript();
  assert.ok(/function applyLineStyle\(\)/.test(src), 'applyLineStyle is gone');
  assert.ok(/o\.base = o\.coreBase \+ \(o\.solidCasing \? CASING_PAD_PLANNED : CASING_PAD\);/.test(src), 'Atlas no longer sizes the outline from the core');
  assert.ok(/\} else \{\s+o\.base = o\.glowBase;/.test(src),
    'the other experiences no longer get their glow width back — switching away from Atlas would leave outlines behind');
  // the outline is the glow polyline repurposed: a second polyline per path would double the canvas work
  assert.ok(/linePolys\.push\(glowE, coreE\)/.test(src), 'each path no longer shares one polyline between glow and outline');
  // a dashed line must get a dashed outline, or a solid one under it hides "not in normal service"
  /* ...but only for a LIVE line. A line that is not yet running is dashed by design, so the
     ambiguity this guards against does not exist for it, and a dashed outline on a busy map is
     hard to follow: its outline stays continuous (solidCasing). Both halves are pinned. */
  assert.ok(/dashArray:o\.solidCasing \? null : \(\(o\.pair && o\.pair\.pl\.options\.dashArray\) \|\| null\)/.test(src),
    'the outline no longer follows its line\'s dash — a suspended line would look ordinary again');
});

test('everything drawn on the map follows the BASEMAP, not the UI theme', () => {
  const src = H.appScript();
  assert.ok(/function mapTone\(\)\{ return curBaseKey === 'dark' \? 'night'/.test(src), 'the map tone no longer derives from the basemap');
  // labels: ink and halo come from the tone, not from literals tuned for one background
  assert.ok(/tctx\.strokeStyle = T\.halo;/.test(src) && /T\.labelMulti : T\.label/.test(src),
    'station labels are hard-coded again — white text on a pale map is unreadable');
  assert.ok(!/tctx\.strokeStyle = "rgba\(7,10,16,0\.92\)"/.test(src), 'the dark-only label halo is back');
  // setBase must re-tone, or switching the basemap leaves the old outlines and labels behind
  assert.ok(/curBaseKey=b;[\s\S]{0,200}applyMapTone\(\);/.test(src), 'setBase no longer re-applies the map tone');
});
