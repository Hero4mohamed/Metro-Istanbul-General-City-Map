'use strict';
/* V6.0 Wave 0: what the page keeps about every city once the full data lives in city-<id>.json.
 * The city menu (18-mobile-shell.js) lists all cities with a line count and mode icons, and the
 * offline / favourites panels name them; nothing else reads another city's data. These rules are
 * V5.2's own (18-mobile-shell.js lineCount / cityModes), moved to build time. */

/** Lines a rider can count: not a branch of another line, not planned. */
const countLines = lines => (lines || []).filter(l => !l.partOf && l.scope !== 'planned').length;

/** Mode keys of the running lines (active or unscoped), in first-seen order, plus "bus" when the
 *  city has buses. The menu maps them through TRIP_MODES, so order here doesn't matter. */
function modeKeys(city) {
  const seen = [];
  (city.lines || []).forEach(l => { if ((l.scope === 'active' || !l.scope) && !seen.includes(l.kind)) seen.push(l.kind); });
  if (city.has && city.has.bus && !seen.includes('bus')) seen.push('bus');
  return seen;
}

function cityStub(city) {
  return { name: city.name, label: city.label, has: city.has, lineCount: countLines(city.lines), modeKeys: modeKeys(city) };
}

module.exports = { cityStub, countLines, modeKeys };
