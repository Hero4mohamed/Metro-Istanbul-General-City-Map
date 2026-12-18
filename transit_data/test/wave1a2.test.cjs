'use strict';
/* V6.0 Wave 1a.2 (owner, 12 Dec 2026): zoom in and out on the Türkiye map to see the regions better, plus small fixes from the
   Wave 1a final review (rotation, Tab, Arabic arrow, Escape in search, the Home pin). */
const { test } = require('node:test');
const assert = require('node:assert');
const H = require('../testkit/helpers.cjs');

const SEARCH_SRC = () => H.read('transit_data/src/24c-province-search.js');
const PZ = () => new Function(SEARCH_SRC() + '\nreturn { provUserZoom, provUserPan };')();
const SRC = f => H.read('transit_data/src/' + f);
const W = 1000, HH = 600;
/* where a map point lands on the drawing area, for a zoom state {k, x, y} */
const at = (z, u) => [z.x + z.k * u[0], z.y + z.k * u[1]];

test('zoom: + doubles the zoom around the middle of the map', () => {
  const z = PZ().provUserZoom({ k: 1, x: 0, y: 0 }, 2, W / 2, HH / 2, W, HH);
  assert.deepStrictEqual(z, { k: 2, x: -500, y: -300 });
});

test('zoom: the point under the finger or the mouse stays where it is', () => {
  const { provUserZoom } = PZ();
  const z0 = { k: 2, x: -300, y: -100 }, c = [320, 210];
  const u = [(c[0] - z0.x) / z0.k, (c[1] - z0.y) / z0.k];
  const z1 = provUserZoom(z0, 1.5, c[0], c[1], W, HH);
  const p = at(z1, u);
  assert.ok(Math.abs(p[0] - c[0]) < 1e-6 && Math.abs(p[1] - c[1]) < 1e-6, 'moved to ' + p);
});

test('zoom: never below the whole country (1) or above 8, and the map never leaves the frame', () => {
  const { provUserZoom } = PZ();
  assert.deepStrictEqual(provUserZoom({ k: 1, x: 0, y: 0 }, 0.5, 100, 100, W, HH), { k: 1, x: 0, y: 0 });
  assert.strictEqual(provUserZoom({ k: 6, x: -2500, y: -1500 }, 4, 500, 300, W, HH).k, 8);
  const z = provUserZoom({ k: 2, x: -500, y: -300 }, 0.5, 0, 0, W, HH);
  assert.deepStrictEqual(z, { k: 1, x: 0, y: 0 }, 'zooming back out ends framed');
});

test('pan: dragging moves the zoomed map, but not past its edges; at 1 nothing moves', () => {
  const { provUserPan } = PZ();
  assert.deepStrictEqual(provUserPan({ k: 2, x: -500, y: -300 }, 100, -50, W, HH), { k: 2, x: -400, y: -350 });
  assert.deepStrictEqual(provUserPan({ k: 2, x: -500, y: -300 }, 900, 900, W, HH), { k: 2, x: 0, y: 0 });
  assert.deepStrictEqual(provUserPan({ k: 2, x: -500, y: -300 }, -900, -900, W, HH), { k: 2, x: -1000, y: -600 });
  assert.deepStrictEqual(provUserPan({ k: 1, x: 0, y: 0 }, 50, 50, W, HH), { k: 1, x: 0, y: 0 });
});

test('zoom: the map has +, − and a reset button, named in four languages', () => {
  const page = H.read('transit_data/src/24d-province-picker.js');
  for (const id of ['ppZin', 'ppZout', 'ppZreset']) assert.ok(page.includes('id="' + id + '"'), id);
  const V = H.i18nValues();
  for (const l of ['en', 'tr', 'ar', 'fr']) for (const k of ['provZoomIn', 'provZoomOut', 'provZoomReset'])
    assert.ok(typeof V[l][k] === 'string' && V[l][k].length > 1, l + '.' + k);
});

test('zoom: the mouse wheel and a pinch zoom the map; a drag pans it and is not taken for a tap', () => {
  const s = SRC('24d-province-picker.js');
  assert.match(s, /addEventListener\('wheel', [^\n]*\{ passive: false \}\)/, 'no wheel zoom on the picker');
  assert.match(s, /touches\.length === 2/, 'no pinch zoom on the picker');
  assert.match(s, /ppDragged/, 'a drag would still open the province under the finger');
});

test('zoom: a new level starts from the whole view again', () => {
  const s = SRC('24d-province-picker.js');
  for (const fn of ['ppShowCountry', 'ppShowRegion']) {
    const body = s.slice(s.indexOf('function ' + fn + '('), s.indexOf('\n}', s.indexOf('function ' + fn + '(')));
    assert.match(body, /ppUserReset\(\)/, fn + ' keeps the old zoom');
  }
  /* V6.0.3: in screen pixels (--pp-u), and against the label zoom (--pp-zl) so they grow a little as you zoom in, never shrink */
  assert.match(H.read('transit_data/app.template.html'), /\.pp-pl\{[^}]*calc\(12px \* var\(--pp-u,1\) \/ var\(--pp-s,1\) \/ var\(--pp-zl,1\)\)/, 'names grow with the zoom instead of staying readable');
});

/* ---- small fixes from the Wave 1a final review ---- */
test('fix: turning the phone re-fits the map', () => {
  assert.match(SRC('24d-province-picker.js'), /addEventListener\('resize'/);
});
test('fix: Tab stays inside the open picker (it is a modal dialog)', () => {
  assert.match(SRC('23-a11y.js'), /\{ id: 'provPicker',\s+cls: 'show', modal: true,/);
});
test('fix: the breadcrumb arrow points the right way in Arabic', () => {
  assert.match(H.read('transit_data/app.template.html'), /\[dir="rtl"\] \.pp-crumb-sep\{[^}]*scaleX\(-1\)/);
});
test('fix: Escape in the search box clears the search first', () => {
  assert.match(SRC('24d-province-picker.js'), /if \(e\.key === 'Escape' && q\.value\)/);
});
test('fix: the Home pin is cleared from the worker when there is no Home place', () => {
  assert.match(SRC('24d-province-picker.js'), /slugs: home \? \[home\] : \[\]/);
});
