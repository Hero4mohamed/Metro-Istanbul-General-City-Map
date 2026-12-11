'use strict';
/* V6.0 Wave 0: the "moved as is" proof.
 *
 * Reads V5.2's shipped index.html (the merge commit f8fa22d), lifts the four data literals the
 * page carried (CITIES, INTERCITY_LINES_JSON, BUS_ALL, CARD_IMG) and writes one sha256 per piece
 * to test/fixtures/wave0-data-hashes.json. Wave 0 moves that data into transit_data/city-<id>.json;
 * test/wave0.test.cjs then proves every file holds exactly the bytes V5.2 shipped.
 *
 * The fixture also fingerprints the data inputs at that commit: the pin holds only while they are unchanged (see pinVerdict).
 *
 * Run once:  node transit_data/testkit/wave0-snapshot.cjs   (the fixture is committed)
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const FROM = 'f8fa22d';
const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'transit_data', 'test', 'fixtures', 'wave0-data-hashes.json');

/** sha256 hex of JSON.stringify(value): key order and spacing exactly as the build writes them. */
function canonHash(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/** The JSON literal after `const NAME = ` in src, found by bracket matching that skips strings,
 *  so a `};` inside a string value (a URL, a note) can never end it early. */
function literalAt(src, name) {
  const head = 'const ' + name + ' = ';
  const at = src.indexOf(head);
  if (at < 0) throw new Error(name + ' literal not found');
  let i = at + head.length, depth = 0, inStr = false;
  const start = i;
  for (; i < src.length; i++) {
    const c = src[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') { depth--; if (depth === 0) return JSON.parse(src.slice(start, i + 1)); }
  }
  throw new Error(name + ' literal never closes');
}

function snapshot(html) {
  const cities = literalAt(html, 'CITIES');
  const intercity = literalAt(html, 'INTERCITY_LINES_JSON');
  const bus = literalAt(html, 'BUS_ALL');
  const card = literalAt(html, 'CARD_IMG');
  const out = { from: null, cities: {}, intercity: canonHash(intercity) };
  for (const id of Object.keys(cities)) {
    out.cities[id] = {
      city: canonHash(cities[id]),
      bus: canonHash(bus[id] || []),
      card: canonHash((card.cities || {})[id] || null),
    };
  }
  return out;
}

/* The data inputs: every transit_data/*.json the build may read, except its own output (city-*.json), files that never reach a
   city file (the live notices, the province list). Taking too many only turns the pin off sooner; taking too few could let a bot's
   refresh fail the pin, so the list is "everything but". Hashed with \r removed, so a Windows checkout matches CI's. */
/* provenance.json (credits, freshness) and the province files (V6.0 Wave 1a) never reach the six cities' files either */
const NOT_INPUT = f => /^city-[a-z]+\.json$/.test(f) || /^disruptions/.test(f) || /^province/.test(f) || f === 'provenance.json' || f === 'legal-config.json';   // nor the legal pages' config (app version, contact)
const sha = buf => crypto.createHash('sha256').update(buf.toString('utf8').replace(/\r/g, '')).digest('hex');

/** {file: sha} for the inputs at a git commit. */
function inputsAt(ref) {
  const names = execFileSync('git', ['ls-tree', '--name-only', ref, 'transit_data/'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').map(s => s.trim().replace(/^transit_data\//, '')).filter(f => /^[^/]+\.json$/.test(f) && !NOT_INPUT(f)).sort();
  const out = {};
  for (const f of names) out[f] = sha(execFileSync('git', ['show', ref + ':transit_data/' + f], { cwd: ROOT, maxBuffer: 256 << 20 }));
  return out;
}

/** {file: sha} for the named inputs as they are on disk now; a missing file is left out. */
function inputHashes(names) {
  const out = {};
  for (const f of names) { const p = path.join(ROOT, 'transit_data', f); if (fs.existsSync(p)) out[f] = sha(fs.readFileSync(p)); }
  return out;
}

/** Whether the pin still applies: only while every input the fixture fingerprinted is unchanged. */
function pinVerdict(fix, now) {
  const changed = Object.keys(fix.inputs || {}).filter(f => now[f] !== fix.inputs[f]).sort();
  return { check: changed.length === 0, changed };
}

/* After Wave 0, a release that changes a city's data ON PURPOSE re-pins the fixture to the files it ships:
     node transit_data/testkit/wave0-snapshot.cjs --from-files
   (V5.2's page no longer holds the newer data, so the git snapshot can't). Do it only for a deliberate data change. */
function snapshotFiles() {
  const dir = path.join(ROOT, 'transit_data');
  const names = fs.readdirSync(dir).filter(f => /\.json$/.test(f) && !NOT_INPUT(f)).sort();
  const out = { from: 'files', inputs: inputHashes(names), cities: {}, intercity: canonHash(JSON.parse(fs.readFileSync(path.join(dir, 'intercity-lines.json'), 'utf8'))) };
  for (const f of fs.readdirSync(dir).filter(f => /^city-[a-z]+\.json$/.test(f)).sort()) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    out.cities[f.slice(5, -5)] = { city: canonHash(j.city), bus: canonHash(j.bus), card: canonHash(j.card) };
  }
  return out;
}

if (require.main === module && process.argv.includes('--from-files')) {
  fs.writeFileSync(OUT, JSON.stringify(snapshotFiles(), null, 2) + '\n');
  console.log('re-pinned', path.relative(ROOT, OUT), 'to the current city files');
} else if (require.main === module) {
  const commit = execFileSync('git', ['rev-parse', FROM], { cwd: ROOT, encoding: 'utf8' }).trim();
  const html = execFileSync('git', ['show', FROM + ':index.html'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  const snap = snapshot(html);
  snap.from = commit;
  snap.inputs = inputsAt(commit);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(snap, null, 2) + '\n');
  console.log('wrote', path.relative(ROOT, OUT), 'cities:', Object.keys(snap.cities).join(','));
}

module.exports = { canonHash, literalAt, snapshot, inputsAt, inputHashes, pinVerdict };
