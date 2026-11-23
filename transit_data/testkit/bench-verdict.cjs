'use strict';
/* The 20-trip benchmark's verdict rules (route planner B). Pure: options in, verdict out.
 *
 * shortBusWalkWins and sameOption are NOT re-implemented here. They are lifted out of the BUILT page's ROUTERULES-PURE block
 * (the same loader approach as test/routing-b.test.cjs), so the benchmark judges with the one copy of each rule the app ships.
 *
 * An option: { door, changes, walkMin, legs:[{ref, bus, mode, stops, fromLat, fromLng, toLat, toLng, waitMin, rideMin, metres}], card, also, or }
 *   also = the sibling buses a leg names; or = the lines of the cards merged into this one (it.also in the app)
 * benchVerdict(trip, options, stage, ctx?) -> { pass, fails:[...], flags:[...] }
 *   ctx.metrobusBest (or options.metrobusBest): the best door time forced through the Metrobüs. null / missing = cannot judge.
 */
const vm = require('node:vm');
const H = require('./helpers.cjs');

const PACE = 80;            // m/min, the app's default walking pace
const METROBUS_SLACK = 1.35;
const RAIL_BAND = 0.25;

let _rules = null;
function rules() {
  if (_rules) return _rules;
  const app = H.appScript().replace(/\r\n/g, '\n');
  const a = app.indexOf('/* ==ROUTERULES-PURE-START== */'), b = app.indexOf('/* ==ROUTERULES-PURE-END== */');
  if (!(a >= 0 && b > a)) throw new Error('the ROUTERULES-PURE block is missing from the built page: run npm run build');
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(app.slice(a, b) + '\nthis.f = { shortBusWalkWins, sameOption };', ctx);
  return (_rules = ctx.f);
}

function benchVerdict(trip, options, stage, ctx) {
  const R = rules();
  const fails = [], flags = [];
  const opts = options || [];
  const add = (code) => { if (!fails.includes(code)) fails.push(code); };

  for (const o of opts) {
    for (const l of o.legs || []) {
      /* Walk-only is read from the legs, not from the engine's flag: an option with no ride legs is a walk (it has nothing to
         check here), and any ride of 0 stops is a 0-stop ride whatever the option says about itself. */
      if (l.stops === 0) add('ZERO_STOP');
      if (R.shortBusWalkWins(l, PACE, false)) add('SHORT_HOP');
    }
  }

  if (trip.mustOfferAny && trip.mustOfferAny.length) {
    /* A merged card offers every line it names: "DT2 or 22" offers the 22 (route planner B task 5, spec stage 1 item 10). */
    const ok = opts.some(o => (o.legs || []).length === 1 &&
      [o.legs[0].ref, ...(o.or || [])].some(r => trip.mustOfferAny.includes(r)));
    if (!ok) add('MUST_OFFER');
  }

  for (let i = 0; i < opts.length; i++)
    for (let j = i + 1; j < opts.length; j++)
      if (R.sameOption(opts[i].legs || [], opts[j].legs || [])) add('DUPLICATE');

  const fastest = opts.length ? Math.min(...opts.map(o => o.door)) : null;

  if (stage === 2 && trip.metrobusTrip && fastest != null) {
    const mb = (ctx && ctx.metrobusBest != null) ? ctx.metrobusBest : (opts && opts.metrobusBest != null ? opts.metrobusBest : null);
    const offered = opts.some(o => (o.legs || []).some(l => l.ref === 'Metrobüs'));
    if (mb != null && !offered && mb <= METROBUS_SLACK * fastest) add('METROBUS');
  }

  const g = trip.googleBestMin && trip.googleBestMin.a;
  if (trip.railOnly && g != null && fastest != null && Math.abs(fastest - g) > RAIL_BAND * g) flags.push('RAIL_BAND');

  return { pass: fails.length === 0, fails, flags };
}

module.exports = { benchVerdict };
