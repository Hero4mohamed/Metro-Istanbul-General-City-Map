'use strict';
/* V6.0 Wave 1b: Konya and Gaziantep from their own GTFS feeds, their fares, and verified rail in five more cities.
   Plan: docs/superpowers/plans/2026-12-12-v6-0-wave-1b.md */
const { test } = require('node:test');
const assert = require('node:assert');
const H = require('../testkit/helpers.cjs');

/* ---------- Task 1: fetching the feeds ---------- */
const F = require('../fetch-city-gtfs.cjs');
/* the shape the two portals' CKAN API answered on 12 Dec 2026 (Konya keeps last year's file beside this year's) */
const KONYA_PKG = { name: 'toplu-tasima-gtfs-verileri', license_title: 'Creative Commons Atıf 4.0 Uluslararası (CC BY 4.0)', resources: [
  { name: 'gtfs_11_2026.zip', format: 'ZIP', url: 'https://acikveri.konya.bel.tr/dataset/x/resource/a/download/gtfs_11_2026.zip', created: '2026-11-18T06:23:46.812851', last_modified: '2026-11-18T06:23:46.768982' },
  { name: 'gtfs_11_2025.zip', format: 'ZIP', url: 'https://acikveri.konya.bel.tr/dataset/x/resource/b/download/gtfs_11_2025.zip', created: '2025-11-10T12:51:32.976989', last_modified: '2025-11-10T12:51:32.945912' },
  { name: 'readme.pdf', format: 'PDF', url: 'https://acikveri.konya.bel.tr/x.pdf', created: '2026-12-01T00:00:00', last_modified: null } ] };
const GAZ_PKG = { name: 'toplu-ulasim-gtfs-verileri', license_title: 'Gaziantep Açık Veri Lisansı', resources: [
  { name: 'attached_gtfs.zip', format: 'ZIP', url: 'https://acikveri.gaziantep.bel.tr/dataset/y/resource/c/download/gtfs.zip', created: '2025-04-09T13:17:10.244919', last_modified: '2026-08-20T06:41:09.719410' } ] };

test('gtfs fetch: the newest zip is taken, never an older year or another kind of file', () => {
  assert.strictEqual(F.pickResource(KONYA_PKG.resources).name, 'gtfs_11_2026.zip');
  assert.strictEqual(F.pickResource(GAZ_PKG.resources).name, 'attached_gtfs.zip');
  assert.strictEqual(F.pickResource([{ format: 'PDF', name: 'x.pdf', created: '2026-01-01' }]), null);
});

test('gtfs fetch: meta names the url, the portal\'s upload date (never calendar.txt) and the licence', () => {
  const k = F.metaFor('konya', KONYA_PKG, F.pickResource(KONYA_PKG.resources), '2026-12-12T03:00:00Z');
  assert.deepStrictEqual(k, { city: 'konya', url: KONYA_PKG.resources[0].url, publishedAt: '2026-11-18', licence: 'Creative Commons Atıf 4.0 Uluslararası (CC BY 4.0)', dataset: 'toplu-tasima-gtfs-verileri', fetchedAt: '2026-12-12T03:00:00Z' });
  const g = F.metaFor('gaziantep', GAZ_PKG, F.pickResource(GAZ_PKG.resources), '2026-12-12T03:00:00Z');
  assert.strictEqual(g.publishedAt, '2026-08-20', 'an updated file counts from its update, not its first upload');
  assert.strictEqual(g.licence, 'Gaziantep Açık Veri Lisansı');
});

test('gtfs fetch: only the two known portals are asked', () => {
  assert.deepStrictEqual(Object.keys(F.SOURCES).sort(), ['gaziantep', 'konya']);
  for (const s of Object.values(F.SOURCES)) assert.match(s.host, /^acikveri\.(konya|gaziantep)\.bel\.tr$/);
});
