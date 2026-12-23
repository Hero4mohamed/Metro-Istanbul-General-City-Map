/* The monthly accessibility job (fetch-accessibility.cjs), 23 Dec 2026.
 *
 * What went wrong:
 *  - 1 Nov and 1 Dec 2026: "İBB fetch failed: fetch failed". GitHub's servers cannot reach data.ibb.gov.tr (net-probe,
 *    24 Oct), so the job failed and emailed about nothing the owner could fix.
 *  - 1 Oct: "OSM enrichment skipped: HTTP 429", and the file was written with every wheelchair tag empty. The
 *    file held none then (none since Jul 2026), so nothing was lost, but the same run would have wiped any it had.
 *  - an İBB answer with no records would have replaced 164 stations with none.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createRequire } = require('node:module');
const H = require('../testkit/helpers.cjs');

const FILE = 'transit_data/fetch-accessibility.cjs';
const A = (() => {
  const m = { exports: {} }, abs = path.join(H.ROOT, FILE);
  new Function('module', 'exports', 'require', '__dirname', H.read(FILE))(m, m.exports, createRequire(abs), path.dirname(abs));
  return m.exports;
})();
const { isOutOfReach, outOfReach } = require('../source-reach.cjs');
const noSleep = async () => {};

const rec = (name, ele, line = 'M2') => ({ 'Istasyon Adi': name, 'Asansor Sayisi': ele, 'Yuruyen Merdiven Sayisi': 2, 'Istasyon Buyuklugu': 100, 'Hat Adi': line, 'Ilce Adi': 'X' });
const ibbJson = recs => ({ success: true, result: { records: recs } });
const osmJson = tags => ({ elements: tags.map(([name, wheelchair]) => ({ tags: { name, wheelchair } })) });
const by = (arr, name) => arr.find(r => r.name === name);

test('access: when OpenStreetMap does not answer, the wheelchair tags and stations of the last good run are kept', () => {
  const ibb = A.parseIBB(ibbJson([rec('Taksim', 4), rec('Ada', 0)]));
  const good = A.merge(ibb, A.parseOSM(osmJson([['Ada', 'yes'], ['Sirkeci', 'limited']])), []);
  assert.strictEqual(by(good, 'Ada').stepFree, true);
  const later = A.merge(ibb, null, good);
  assert.deepStrictEqual(later, good, 'a month without OpenStreetMap must change nothing');
});

test('access: when OpenStreetMap does answer, its new tags replace the old ones, and a tag that is gone is gone', () => {
  const ibb = A.parseIBB(ibbJson([rec('Taksim', 4), rec('Ada', 0)]));
  const prev = A.merge(ibb, A.parseOSM(osmJson([['Ada', 'yes'], ['Sirkeci', 'limited']])), []);
  const next = A.merge(ibb, A.parseOSM(osmJson([['Ada', 'no']])), prev);
  assert.strictEqual(by(next, 'Ada').wheelchair, 'no');
  assert.strictEqual(by(next, 'Ada').stepFree, false);
  assert.strictEqual(by(next, 'Sirkeci'), undefined);
});

test('access: elevator counts always come from the new İBB answer, never from the old file', () => {
  const prev = A.merge(A.parseIBB(ibbJson([rec('Taksim', 4)])), null, []);
  const next = A.merge(A.parseIBB(ibbJson([rec('Taksim', 0)])), null, prev);
  assert.strictEqual(by(next, 'Taksim').elevators, 0);
  assert.strictEqual(by(next, 'Taksim').stepFree, false);
});

test('access: İBB out of reach (no connection, 429, 5xx, a block page) is retried, then ends as "out of reach"', async () => {
  const net = new Error('fetch failed'); net.cause = { code: 'UND_ERR_CONNECT_TIMEOUT', message: 'Connect Timeout Error' };
  for (const get of [async () => { throw net; }, async () => ({ status: 503, body: '' }), async () => ({ status: 429, body: '' }), async () => ({ status: 200, body: '<html>maintenance</html>' })]) {
    let calls = 0;
    await assert.rejects(A.askIBB({ get: (...a) => { calls++; return get(...a); }, sleep: noSleep }), isOutOfReach);
    assert.strictEqual(calls, 3);
  }
});

test('access: a moved dataset or an answer with no stations is a genuine failure, so it still emails', async () => {
  for (const r of [{ status: 404, body: '' }, { status: 200, body: '{"success":false}' }, { status: 200, body: JSON.stringify(ibbJson([])) }])
    await assert.rejects(A.askIBB({ get: async () => r, sleep: noSleep }), e => !isOutOfReach(e), JSON.stringify(r));
});

test('access: a far shorter İBB list than the one held is refused', () => {
  const held = Array.from({ length: 164 }, (_, i) => ({ name: 'S' + i, elevators: 1 }));
  assert.throws(() => A.refuseShrunk(100, held), e => !isOutOfReach(e) && /100/.test(e.message));
  A.refuseShrunk(160, held); A.refuseShrunk(170, held); A.refuseShrunk(5, []);
});

test('access: the run writes nothing and exits 2 when İBB is out of reach; writes with the old tags when only OpenStreetMap is', async () => {
  const ibb = A.parseIBB(ibbJson([rec('Taksim', 4), rec('Ada', 0)]));
  const prev = A.merge(ibb, A.parseOSM(osmJson([['Ada', 'yes']])), []);
  let wrote = null; const io = { read: () => prev, write: a => { wrote = a; }, log: () => {} };
  assert.strictEqual(await A.run({ ...io, ibb: async () => { throw outOfReach('no connection'); }, osm: async () => osmJson([]) }), 2);
  assert.strictEqual(wrote, null);
  assert.strictEqual(await A.run({ ...io, ibb: async () => ibb, osm: async () => { throw outOfReach('busy'); } }), 0);
  assert.strictEqual(by(wrote, 'Ada').wheelchair, 'yes');
  wrote = null;
  assert.strictEqual(await A.run({ ...io, ibb: async () => ibb, osm: async () => osmJson([]) }), 0);
  assert.strictEqual(by(wrote, 'Ada').wheelchair, 'yes', 'an empty answer is not "no station has a tag"');
  wrote = null;
  assert.strictEqual(await A.run({ ...io, ibb: async () => ibb, osm: async () => { throw new Error('HTTP 400: parse error'); } }), 1);
  assert.strictEqual(wrote, null, 'our own broken query fails the job');
});

test('access: OpenStreetMap is asked through the shared client, and the workflow makes "out of reach" a warning', () => {
  const s = H.read(FILE), y = H.read('.github/workflows/accessibility.yml').replace(/\r\n/g, '\n');
  assert.match(s, /askOverpass\(/);
  assert.doesNotMatch(s, /kumi\.systems/);
  assert.match(y, /"\$code" -eq 2/);
  assert.match(y, /reached=false/);
  for (const step of ['Rebuild site with refreshed data', 'Verify the rebuilt artifact', 'Commit if changed'])
    assert.match(y, new RegExp('- name: ' + step + '\\n(?:\\s+id: \\w+\\n)?\\s+if: steps\\.fetch\\.outputs\\.reached != \'false\''), step);
  assert.match(y, /Publish to Pages\n\s+if: steps\.fetch\.outputs\.reached != 'false' &&/);
});
