/* Shared loaders for the test suite.
 *
 * Everything here reads the BUILT artifact (index.html + sw.js), not the template. The
 * template is the source you edit; index.html is what a user actually receives, and every
 * outage this project has had was a defect that existed only after the build step ran.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const DATA = path.join(ROOT, 'transit_data');

/* RAYNET_FILES (V6.0): the mutation check's way to break a DATA file rather than the page, now that the cities' data lives in
   transit_data/city-<id>.json. A JSON map { "<repo-relative path>": "<path of the broken copy>" }; read() hands out the copy. */
const OVERRIDE = (() => { try { return process.env.RAYNET_FILES ? JSON.parse(process.env.RAYNET_FILES) : {}; } catch (e) { return {}; } })();
const read = p => fs.readFileSync(OVERRIDE[p.split(path.sep).join('/')] || path.join(ROOT, p), 'utf8');
const readData = f => read('transit_data/' + f);
const json = f => JSON.parse(readData(f));
const exists = p => fs.existsSync(path.join(ROOT, p));

// RAYNET_HTML lets the mutation check point the suite at a deliberately broken copy, so we can
// prove each test fails when its defect is present. A green suite that cannot fail proves nothing.
let _html = null;
const html = () => (_html ??= process.env.RAYNET_HTML
  ? fs.readFileSync(process.env.RAYNET_HTML, 'utf8')
  : read('index.html'));

/** The one inline <script> that is the entire application. */
function appScript() {
  const m = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/.exec(html());
  if (!m) throw new Error('no inline <script> found in index.html');
  return m[1];
}

/** The one <style> block. */
function appStyle() {
  const m = /<style[^>]*>([\s\S]*?)<\/style>/.exec(html());
  if (!m) throw new Error('no <style> found in index.html');
  return m[1];
}

/** The pre-start loader (V6.0 Wave 0): the second inline <script>, after the app held as text/plain. */
function loaderScript() {
  const all = [...html().matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
  if (all.length < 2) throw new Error('no loader <script> after the app in index.html');
  return all[1][1];
}

/** The data files the shipped loader fetches: { cities: {id: path}, intercity: path }, read out of the built loader. */
function bootFiles() {
  const L = loaderScript(), head = 'const FILES = ', at = L.indexOf(head);
  if (at < 0) throw new Error('FILES not found in the loader');
  const line = L.slice(at + head.length, L.indexOf('\n', at)).trim();   // one line of JSON, then ';' (and '\r' on a Windows checkout)
  return JSON.parse(line.replace(/;$/, ''));
}

/** Cities as the app sees them: since V6.0 each city's full data lives in transit_data/city-<id>.json, fetched by the loader.
 *  Keyed in the loader's order, which is the order of CITY_IDS. */
let _cities = null;
/* V6.0 Wave 1a: 75 more provinces are "shell" cities (no lines of their own). Tests about the six cities' networks keep
   reading the six; pass { shells: true } for all 81. */
function cities(opts) {
  const withShells = !!(opts && opts.shells);
  if (!withShells && _cities) return _cities;
  const out = {};
  for (const [id, p] of Object.entries(bootFiles().cities)) {
    const c = JSON.parse(read(p)).city;
    if (withShells || !c.shell) out[id] = c;
  }
  return withShells ? out : (_cities = out);
}

/** The per-city stubs the page carries (the JSON in `const CITIES = (s => …)(<stubs>);`). */
function cityStubs() {
  const A = appScript(), at = A.indexOf('const CITIES = (s =>');
  if (at < 0) throw new Error('the CITIES stub line is not in the page');
  const start = A.indexOf('))({', at) + 3;
  let depth = 0, inStr = false, i = start;
  for (; i < A.length; i++) {
    const c = A[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}') { depth--; if (!depth) break; }
  }
  return JSON.parse(A.slice(start, i + 1));
}

/** What the loader puts on window.__TM before the app runs, for tests that evaluate the whole app script in a vm. */
function bootData(id) {
  const F = bootFiles(), f = JSON.parse(read(F.cities[id]));
  return { id, city: f.city, bus: f.bus, card: f.card, intercity: JSON.parse(read(F.intercity)) };
}

/** Every i18n dictionary in the built page as {lang:{key:value}} — values, not just names.
 *  The literal is read out of the SHIPPED page and evaluated, so what gets asserted is what a
 *  reader is handed rather than what the source meant to say. */
function i18nValues() {
  const s = appScript();
  const m = s.match(/const I18N = \{[\s\S]*?\n\};/);
  if (!m) throw new Error('I18N literal not found in the built page');
  return new Function('return ' + m[0].replace('const I18N = ', '').replace(/;$/, ''))();
}

/** Every i18n dictionary in the built page, keyed by language code, as Sets of key names.
 *  Built on i18nValues rather than on a regex sweep of the source. The old scanner keyed off
 *  the comma before each entry, so it could not see a key that followed a block comment, and
 *  it skipped quoted keys ("ttl:Service suspended") altogether. Both surfaced as keys missing
 *  from a dictionary that in fact had them, and a coverage test is worth nothing if the gaps
 *  it reports are not real. */
function i18n() {
  const values = i18nValues();
  const out = {};
  for (const lang of Object.keys(values)) out[lang] = new Set(Object.keys(values[lang]));
  return out;
}

/**
 * Executable code only: comments and literal string bodies blanked out, so a scanner does not
 * mistake prose for source. `${...}` interpolations inside template literals are KEPT — a large
 * share of this codebase's real calls live in there, and dropping them would hide true defects.
 * Regex literals are skipped too, since alternations like /(a|b)/ read as calls otherwise.
 */
function codeOnly(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  // a '/' starts a regex (not a division) when the last meaningful char opens an expression
  const REGEX_OK = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^', '\n']);
  let lastReal = '\n';

  const skipString = (quote) => {
    i++;                                        // opening quote
    while (i < n && src[i] !== quote) {
      if (src[i] === '\\') { i += 2; continue; }
      if (quote === '`' && src[i] === '$' && src[i + 1] === '{') {
        out += ' ';
        i += 2;
        let depth = 1;
        const start = i;
        while (i < n && depth > 0) {            // copy the interpolation through verbatim
          if (src[i] === '{') depth++;
          else if (src[i] === '}') depth--;
          if (depth > 0) i++;
        }
        out += src.slice(start, i);
        i++;                                    // closing }
        continue;
      }
      i++;
    }
    i++;                                        // closing quote
    out += ' ';
  };

  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; out += ' '; continue; }
    if (c === '"' || c === "'" || c === '`') { skipString(c); lastReal = '"'; continue; }
    if (c === '/' && REGEX_OK.has(lastReal)) {  // regex literal
      let j = i + 1, inClass = false, closed = false;
      while (j < n) {
        const e = src[j];
        if (e === '\\') { j += 2; continue; }
        if (e === '[') inClass = true;
        else if (e === ']') inClass = false;
        else if (e === '/' && !inClass) { closed = true; break; }
        else if (e === '\n') break;
        j++;
      }
      if (closed) { i = j + 1; while (i < n && /[a-z]/.test(src[i])) i++; out += ' '; lastReal = ')'; continue; }
    }
    out += c;
    if (!/\s/.test(c)) lastReal = c;
    i++;
  }
  return out;
}

module.exports = { ROOT, DATA, read, readData, json, exists, html, appScript, loaderScript, bootFiles, bootData, appStyle, cities, cityStubs, i18n, i18nValues, codeOnly };
