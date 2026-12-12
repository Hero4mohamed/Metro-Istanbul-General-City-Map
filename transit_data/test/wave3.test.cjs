'use strict';
/* V6.0 Wave 3: timetables. The portal survey found no new official feed (Map Building/Ai opinions/All-Turkey/
   Wave3-Timetable-Portal-Survey-2026-12-12.md), so this wave ships the in-app "Report stale data" link (design section 8). */
const test = require('node:test');
const assert = require('node:assert');
const H = require('../testkit/helpers.cjs');
const SRC = f => H.read('transit_data/src/' + f);

function feedbackFn(ta) {
  const s = SRC('19-assistant.js'), at = s.indexOf('function openFeedback(');
  let i = s.indexOf('{', at), d = 0;
  for (; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) break; }
  const doc = { getElementById: id => (id === 'fbText' ? ta : null), querySelector: () => null };
  return new Function('openSettings', 'document', 'setTimeout', s.slice(at, i + 1) + '\nreturn openFeedback;')(() => {}, doc, () => {});
}
test('stale data: the feedback box opens with the province already named, and never overwrites what the rider typed', () => {
  const empty = { value: '' };
  feedbackFn(empty)('Stale data in Malatya: ');
  assert.strictEqual(empty.value, 'Stale data in Malatya: ');
  const typed = { value: 'my own words' };
  feedbackFn(typed)('Stale data in Malatya: ');
  assert.strictEqual(typed.value, 'my own words');
  const plain = { value: '' };
  feedbackFn(plain)();
  assert.strictEqual(plain.value, '', 'the ordinary "Report a problem" opens an empty box as before');
});
test('stale data: every province note carries the link, in four languages', () => {
  assert.match(SRC('24e-province-shell.js'), /openFeedback\(t\('staleDataPrefill'\)\.replace\('\{p\}', CITY\.label\)\)/);
  const V = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(V[l].staleData && V[l].staleDataPrefill && V[l].staleDataPrefill.includes('{p}'), l);
});

/* ---- the Wave 3 review ---- */
test('stale data: the note builds the link it wires (without it the handler would throw and the note vanish in every province)', () => {
  const s = SRC('24e-province-shell.js');
  assert.match(s, /'<a href="#feedback" class="prov-stale">' \+ svgEsc\(t\('staleData'\)\) \+ '<\/a>'/);
  assert.match(s, /box\.querySelector\('\.prov-stale'\)\.addEventListener/);
});
test('stale data: a report that is still only the filled-in start is refused like an empty one; the start carries no bracketed hint', () => {
  const s = SRC('19-assistant.js');
  assert.match(s, /if\(fbPrefill && ta\.value\.trim\(\) === fbPrefill\.trim\(\)\)\{ feedbackNote\('fbEmpty'\);/);
  const V = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) assert.ok(!/[()]/.test(V[l].staleDataPrefill), l);
});
