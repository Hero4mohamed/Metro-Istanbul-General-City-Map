'use strict';
/* V6.0.2b: download the bus files of the municipal open-data portals that process-opendata-bus.cjs reads.
 * Raw files go to transit_data/opendata/raw/ (not committed: 12 MB, and the portal is the source); manifest.json records each
 * file's URL, size, sha256 and fetch time, and the processed opendata/<slug>.json carries the same hashes.
 * The portals reset connections now and then (the A02 probe saw it too), so each download is tried a few times.
 *
 * Usage: node fetch-opendata-bus.cjs */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const OUT = path.join(__dirname, 'opendata', 'raw');
const UA = 'TurkMaps-data-check/1.0';
const SOURCES = require('./opendata-sources.json').sources;

async function get(url) {
  let last;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = Buffer.from(await r.arrayBuffer());
      if (!b.length) throw new Error('empty body');
      return b;
    } catch (e) { last = e; await new Promise(res => setTimeout(res, 3000 * attempt)); }
  }
  throw new Error(url + ': ' + last.message);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const manifest = {};
  for (const s of SOURCES) for (const f of s.files) {
    const b = await get(f.url);
    fs.writeFileSync(path.join(OUT, f.file), b);
    manifest[f.file] = { url: f.url, bytes: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex'), fetchedAt: new Date().toISOString() };
    console.log(f.file, b.length, 'bytes');
  }
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
})().catch(e => { console.error(e.message); process.exit(1); });
