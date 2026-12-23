/* A pull request that changes the app must add an entry to transit_data/updates.json (23 Dec 2026).
 * That entry is both the note riders read (Settings > App & data > Updates) and the version number the app shows. The number used to be
 * typed by hand and stayed at V6.0 for eight releases.
 *
 * Usage (the Tests workflow, on pull requests): node transit_data/testkit/check-update-note.cjs origin/main
 */
const { execFileSync } = require('node:child_process');

/* only the app's own code: refreshed data, tests and jobs are not a release */
const isApp = f => /^transit_data\/(src\/|app\.template\.html$|sw\.template\.js$)/.test(f);
const missingNote = (files, before, now) => files.some(isApp) && before === now;

module.exports = { missingNote };

if (require.main === module) {
  const base = process.argv[2] || 'origin/main', git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
  const newest = ref => { let s; try { s = git('show', ref + ':transit_data/updates.json'); } catch (_) { return null; } return JSON.parse(s).versions[0].v; };
  const files = git('diff', '--name-only', base + '...HEAD').split('\n').filter(Boolean), before = newest(base), now = newest('HEAD');
  if (missingNote(files, before, now)) {
    console.error('This changes the app, but transit_data/updates.json still starts with ' + now + '.\nAdd an entry at the top (version, date, what changed, in the four languages) and rebuild: it is the version the app shows.');
    process.exit(1);
  }
  console.log('update note: ' + (files.some(isApp) ? before + ' -> ' + now : 'not needed, the app itself is unchanged'));
}
