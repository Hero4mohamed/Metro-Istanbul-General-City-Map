/* A comment of several lines is shipped as its first line only (V6.6). The explanations stay in src/; in the page they were 197 KB that
 * every visitor downloaded, 77 KB of it after compression. Used by build.cjs, checked by test/slim.test.cjs.
 * Only a comment that has its lines to itself is shortened, and never one inside a text. The first line with words in it stays, because the
 * tests and the break-checks find their way in the page by those lines. */
module.exports = js => js.replace(/^([ \t]*)\/\*((?:(?!\*\/)[^])*)\*\/[ \t]*(?=\r?$)/gm, (all, pad, body) => {
  const lines = body.split(/\r?\n/);
  return lines.length < 2 ? all : pad + '/* ' + (lines.find(l => /[A-Za-z]/.test(l)) || '').trim() + ' */';
});
