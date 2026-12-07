/* "The outside source did not answer" versus "something is wrong", for the scheduled data refreshes.
 *
 * The owner's rule (PR #49, 22 Nov 2026, first applied to the disruptions job): when a source could not be read and
 * nothing was overwritten, a script exits 2 and the workflow turns that into a warning (job green, no email). Any other
 * failure — a bug, a broken query, data that looks wrong — exits 1 and still fails the job, and still emails.
 *
 * An error is "out of reach" only when it is marked so here; everything else counts as genuine. That way a new kind of
 * failure fails loudly by default and is never quietly downgraded to a warning.
 */

const OUT_OF_REACH = 2;

function outOfReach(message, cause) {
  const e = new Error(message);
  e.outOfReach = true;
  if (cause) e.cause = cause;
  return e;
}
const isOutOfReach = e => !!(e && e.outOfReach === true);

/* 0 = nothing failed; 2 = every failure was a source out of reach; 1 = at least one genuine failure */
function exitCodeFor(errors) {
  if (!errors || !errors.length) return 0;
  return errors.every(isOutOfReach) ? OUT_OF_REACH : 1;
}

/* A one-line cause for a network error; Node's fetch hides the real one inside "fetch failed". */
function netReason(e) {
  if (!e) return 'unknown error';
  const c = e.cause;
  const code = e.code || (c && c.code);
  let s = e.message || String(e);
  if (c && c.message && c.message !== s) s += ' — ' + c.message;
  if (code && s.indexOf(code) < 0) s += ' (' + code + ')';
  return s;
}

/* Call fn() up to `attempts` times. Only an out-of-reach error is retried, after waits[i] ms; a genuine one is thrown
   at once (retrying a bug only delays the email). */
async function withRetry(fn, { attempts = 3, waits = [0, 30000, 90000], sleep = ms => new Promise(r => setTimeout(r, ms)), log = () => {} } = {}) {
  let last;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep(waits[Math.min(i, waits.length - 1)]);
    try { return await fn(i + 1); }
    catch (e) {
      if (!isOutOfReach(e)) throw e;
      last = e;
      log('attempt ' + (i + 1) + '/' + attempts + ' failed: ' + e.message);
    }
  }
  throw last;
}

module.exports = { OUT_OF_REACH, outOfReach, isOutOfReach, exitCodeFor, netReason, withRetry };
