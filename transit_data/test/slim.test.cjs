/* The page ships long comments as their first line (slim-comments.cjs). That may never change what the app does or says. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const H = require('../testkit/helpers.cjs');
const slim = require('../slim-comments.cjs');

test('slim: a long comment keeps its first line with words, and code, texts and short comments are left alone', () => {
  assert.strictEqual(slim('a();\n  /* why\n     and more */\nb();\n'), 'a();\n  /* why */\nb();\n');
  assert.strictEqual(slim('/* =====\n   TITLE\n   more\n   ===== */\r\nb();'), '/* TITLE */\r\nb();');
  assert.strictEqual(slim('/* ==X-START==\n words */\nb();'), '/* ==X-START== */\nb();');
  for (const same of ['/* one line */\na();', 'a(); /* after code\n goes on */\nb();', '/* before\n code */ a();', 'const u = "https://x.test/*";\nb(); // */'])
    assert.strictEqual(slim(same), same);
});
/* Put something that cannot be parsed where each shortened comment stands. If the file still parses, the "comment" is really part of a text
   the app shows, and shortening it would change that text. */
test('slim: everything that is shortened really is a comment, in every source file', () => {
  const dir = path.join(H.DATA, 'src'), bad = [];
  let n = 0;
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.js'))) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8'), re = /^[ \t]*\/\*(?:(?!\*\/)[^])*\*\/[ \t]*(?=\r?$)/gm;
    new vm.Script(slim(s));
    for (let m; (m = re.exec(s));) {
      if (!m[0].includes('\n')) continue;
      n++;
      try { new vm.Script(s.slice(0, m.index) + ' @@ ' + s.slice(m.index + m[0].length)); bad.push(f + ': ' + m[0].slice(0, 60)); } catch (e) { /* as it should */ }
    }
  }
  assert.ok(n > 500, 'only ' + n + ' long comments were looked at');
  assert.deepStrictEqual(bad, []);
});
test('slim: the page is built with it', () => {
  const long = (H.appScript().match(/^[ \t]*\/\*(?:(?!\*\/)[^])*\*\/[ \t]*\r?$/gm) || []).filter(c => c.includes('\n'));
  assert.ok(long.length < 60, long.length + ' long comments are still in the page');
});
