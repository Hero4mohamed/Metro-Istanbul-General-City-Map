'use strict';
/* Route planner B, task 2: the benchmark's verdict rules (pure; the runner that feeds them is run by hand).
 * benchVerdict uses the SAME shortBusWalkWins / sameOption as the app, lifted out of the built page. */
const { test } = require('node:test');
const assert = require('node:assert');
const { benchVerdict } = require('../testkit/bench-verdict.cjs');
const TRIPS = require('./fixtures/route-bench-trips.json');
const trip = id => TRIPS.find(t => t.id === id);

const leg = (o) => ({ ref:'X', bus:false, mode:'subway', stops:3, fromLat:41.00, fromLng:29.00, toLat:41.02, toLng:29.02,
                      waitMin:3, rideMin:6, metres:2500, ...o });
const opt = (legs, door = 20) => ({ door, changes: Math.max(0, legs.length - 1), walkMin: 4, legs, card: null, also: [] });

test('bench: the trips file holds the 20 trips with the agreed flags', () => {
  assert.strictEqual(TRIPS.length, 20);
  assert.deepStrictEqual(TRIPS.filter(t => t.metrobusTrip).map(t => t.id), ['G4','G5','G6','G7','G8','G9','G10','G17']);
  assert.deepStrictEqual(TRIPS.filter(t => t.railOnly).map(t => t.id), ['G9','G11','G14','G15']);
  assert.deepStrictEqual(trip('G1').mustOfferAny, ['57UL','22','U1','40T']);
  assert.deepStrictEqual(trip('G10').mustOfferAny, ['522']);
  assert.deepStrictEqual(trip('G13').mustOfferAny, ['99A','99','T5']);
  assert.strictEqual(trip('G20').googleBestMin.a, null);
  assert.deepStrictEqual(TRIPS.filter(t => t.city !== 'istanbul').map(t => t.city), ['ankara','izmir','bursa']);
});

test('bench: a leg that rides zero stops is a ZERO_STOP failure', () => {
  const v = benchVerdict(trip('G2'), [opt([leg({ ref:'50L', bus:true, mode:'bus', stops:0, metres:0 }), leg({ ref:'U2', bus:true, mode:'bus', stops:5 })])], 1);
  assert.ok(v.fails.includes('ZERO_STOP'));
  assert.strictEqual(v.pass, false);
});

test('bench: walk-only comes from the legs: no ride legs is an honest walk, a 0-stop ride is ZERO_STOP whatever the flag says', () => {
  const walk = benchVerdict(trip('G2'), [{ ...opt([]), walkOnly:true }, opt([leg({ ref:'M2', stops:2 })])], 1);
  assert.deepStrictEqual(walk.fails, [], 'a walk with no ride legs passes, and two walks are not a DUPLICATE');
  const v = benchVerdict(trip('G2'), [{ ...opt([leg({ ref:'M4', bus:false, mode:'subway', stops:0, metres:0 })]), walkOnly:true }], 1);
  assert.ok(v.fails.includes('ZERO_STOP'), 'the engine\'s walkOnly flag no longer excuses a 0-stop ride');
});

test('bench: a merged card offers every line it names ("DT2 or 22" offers the 22)', () => {
  const dt2 = opt([leg({ ref:'DT2', bus:true, mode:'bus', stops:4, metres:1800 })]);
  assert.ok(benchVerdict(trip('G1'), [dt2], 1).fails.includes('MUST_OFFER'), 'DT2 alone does not offer the 22');
  assert.ok(!benchVerdict(trip('G1'), [{ ...dt2, or:['22', '22B'] }], 1).fails.includes('MUST_OFFER'));
});

test('bench: a one-stop bus hop that walking beats is SHORT_HOP (5.9 min walk, 8 min of bus)', () => {
  const hop = leg({ ref:'30M', bus:true, mode:'bus', stops:1, waitMin:4, rideMin:2, metres:350 });
  const v = benchVerdict(trip('G2'), [opt([hop])], 1);
  assert.ok(v.fails.includes('SHORT_HOP'));
  const far = leg({ ref:'30M', bus:true, mode:'bus', stops:1, waitMin:4, rideMin:2, metres:900 });
  assert.ok(!benchVerdict(trip('G2'), [opt([far])], 1).fails.includes('SHORT_HOP'));
  const rail = leg({ stops:1, waitMin:4, rideMin:2, metres:350 });                      // rail hops are never short-hop
  assert.ok(!benchVerdict(trip('G2'), [opt([rail])], 1).fails.includes('SHORT_HOP'));
});

test('bench: G1 needs a single-ride 57UL, 22, U1 or 40T', () => {
  const ferry = opt([leg({ ref:'Boğaz', mode:'ferry', stops:1, metres:1800 })]);
  const viaChange = opt([leg({ ref:'50L', bus:true, mode:'bus', stops:4 }), leg({ ref:'22', bus:true, mode:'bus', stops:4, fromLat:41.03, toLat:41.05 })]);
  assert.ok(benchVerdict(trip('G1'), [ferry, viaChange], 1).fails.includes('MUST_OFFER'));      // 22 only as part of a change
  const single = opt([leg({ ref:'22', bus:true, mode:'bus', stops:6, metres:1800, fromLat:41.05, toLat:41.06 })]);
  assert.ok(!benchVerdict(trip('G1'), [ferry, single], 1).fails.includes('MUST_OFFER'));
  assert.ok(!benchVerdict(trip('G2'), [ferry], 1).fails.includes('MUST_OFFER'));                // no list, nothing to offer
});

test('bench: two options that are the same place-to-place are a DUPLICATE', () => {
  const a = opt([leg({ ref:'46T', bus:true, mode:'bus', stops:5 })]);
  const b = opt([leg({ ref:'46KT', bus:true, mode:'bus', stops:5, fromLat:41.0003 })]);        // ~30 m away, same mode
  assert.ok(benchVerdict(trip('G2'), [a, b], 1).fails.includes('DUPLICATE'));
  const c = opt([leg({ ref:'46T', bus:true, mode:'bus', stops:5, toLat:41.05 })]);
  assert.ok(!benchVerdict(trip('G2'), [a, c], 1).fails.includes('DUPLICATE'));
});

test('bench: METROBUS is a stage-2 rule only, and null means it cannot be judged', () => {
  const noMb = [opt([leg({ ref:'M2', stops:9 })], 20)];
  const withMb = [opt([leg({ ref:'Metrobüs', mode:'metrobus', stops:9 })], 20)];
  const near = { metrobusBest: 1.35 * 20 };                                    // exactly at the line: still counts
  assert.ok(!benchVerdict(trip('G4'), noMb, 1, near).fails.includes('METROBUS'));       // stage 1 never
  assert.ok(benchVerdict(trip('G4'), noMb, 2, near).fails.includes('METROBUS'));
  assert.ok(!benchVerdict(trip('G4'), noMb, 2, { metrobusBest: 1.35 * 20 + 0.5 }).fails.includes('METROBUS'));   // too slow to insist on
  assert.ok(!benchVerdict(trip('G4'), withMb, 2, near).fails.includes('METROBUS'));     // one already offered
  assert.ok(!benchVerdict(trip('G4'), noMb, 2, { metrobusBest: null }).fails.includes('METROBUS'));
  assert.ok(!benchVerdict(trip('G4'), noMb, 2).fails.includes('METROBUS'));
  assert.ok(!benchVerdict(trip('G2'), noMb, 2, near).fails.includes('METROBUS'));       // not a Metrobüs trip
  const carried = noMb.slice(); carried.metrobusBest = 20;                              // also accepted riding on the array
  assert.ok(benchVerdict(trip('G4'), carried, 2).fails.includes('METROBUS'));
});

test('bench: a rail-only trip far from Google is flagged RAIL_BAND but still passes', () => {
  const v = benchVerdict(trip('G9'), [opt([leg({ ref:'Marmaray', mode:'marmaray' }), leg({ ref:'M2', fromLat:41.04, toLat:41.06 })], 31)], 1);
  assert.deepStrictEqual(v.flags, ['RAIL_BAND']);       // 31 vs 48 is -35%
  assert.strictEqual(v.pass, true);
  const near = benchVerdict(trip('G9'), [opt([leg({ ref:'Marmaray', mode:'marmaray' }), leg({ ref:'M2', fromLat:41.04, toLat:41.06 })], 45)], 1);
  assert.deepStrictEqual(near.flags, []);
  assert.deepStrictEqual(benchVerdict(trip('G2'), [opt([leg({})], 5)], 1).flags, []);   // not rail-only
});
