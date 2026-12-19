#!/usr/bin/env node
/* The opening watcher (V6.0.4). On 19 Dec 2026 M12 opened and the app went on showing it as "under construction": a line's
   status is curated by hand on purpose (a scraper must never decide that a line is running), and nothing told a person to
   look. This tells one. It reports, it never changes the data:
     due         a project's opening date has passed and it is still not running in the app
     in-service  Metro İstanbul lists a line as running that the app does not show as running   (needs --mi)
     lost-match  OpenStreetMap no longer matches a curated project (renamed, or retagged because it opened); the weekly
                 Vision job kept its last alignment and marked it geometry.kept

     node transit_data/check-openings.cjs          print a one-line summary (the phone logs this)
     node transit_data/check-openings.cjs --mi     also read Metro İstanbul's list of running lines (from a Turkish
                                                   connection: GitHub's servers cannot reach metro.istanbul)
     node transit_data/check-openings.cjs --issue  write the list to ONE GitHub issue, "Line openings to check": opened when
                                                   something needs a look (GitHub emails the owner), edited with a comment
                                                   when the list changes, closed when it is empty. Needs gh and GH_TOKEN.
   Exit code 0 unless the script itself breaks. */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const MI_LIST = 'https://www.metro.istanbul/Hatlarimiz/TumHatlarimiz';
const TITLE = 'Line openings to check';

/** the refs Metro İstanbul links as running lines ("Hat Detay" pages), sorted, once each */
function inServiceRefs(html) {
  return [...new Set([...String(html).matchAll(/HatDetay\?hat=([A-Za-z0-9]+)/g)].map(m => m[1].toUpperCase()))].sort();
}

/* a target as the last day it covers, comparable as text with today's YYYY-MM-DD */
const pastBy = (d, today) => d.length === 4 ? d < today.slice(0, 4) : d.length === 7 ? d < today.slice(0, 7) : d.slice(0, 10) < today;

function findings({ registry, planned, running, inService, today }) {
  const out = [], run = new Set((running || []).map(String));
  for (const p of (registry && registry.projects) || []) {
    const tg = p.target, d = tg && tg.opening !== false && (tg.date || tg.end);
    if (!d || /operational/i.test(p.status || '') || !pastBy(String(d), today)) continue;
    out.push({ kind: 'due', ref: p.ref, text: 'was due ' + (tg.text || d) + (tg.asOf ? ' (target as of ' + tg.asOf + ')' : '')
      + ' and is still shown as "' + (p.status || 'planned') + '". Opened, delayed, or a new date?' });
  }
  if (inService) for (const r of inService) if (!run.has(r))
    out.push({ kind: 'in-service', ref: r, text: 'Metro İstanbul lists it as a running line; the app does not show it as running.' });
  for (const ls of Object.values((planned && planned.cities) || {})) for (const l of ls) if (l.geometry && l.geometry.kept)
    out.push({ kind: 'lost-match', ref: l.ref, text: 'OpenStreetMap no longer matches it (renamed, or opened?); the map keeps its alignment as of '
      + String(l.geometry.osmBase || '?').slice(0, 10) + '.' });
  return out;
}

const KIND = { due: 'Opening date passed', 'in-service': 'Running according to Metro İstanbul', 'lost-match': 'Lost in OpenStreetMap' };
function issueBody(list, today) {
  if (!list.length) return '';
  return 'Checked on ' + today + '. The app only shows a line as open once a person has confirmed it from an official source '
    + '(planned-registry.json). These need a look:\n\n'
    + list.map(f => '- **' + f.ref + '** (' + KIND[f.kind] + '): ' + f.text).join('\n')
    + '\n\nThis issue is kept up to date by the opening watcher (transit_data/check-openings.cjs) and closes itself when the list is empty.\n';
}

function istanbulToday() { return new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 10); }
const rd = f => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));

async function readMi() {
  try {
    const r = await fetch(MI_LIST, { headers: { 'User-Agent': 'TurkMaps-data-check/1.0' }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) return { refs: null, note: 'Metro İstanbul answered HTTP ' + r.status };
    const refs = inServiceRefs(await r.text());
    return refs.length ? { refs } : { refs: null, note: 'Metro İstanbul page had no line list' };
  } catch (e) { return { refs: null, note: 'Metro İstanbul unreachable (' + (e.cause && e.cause.code || e.name) + ')' }; }
}

function gh(args, input) { return execFileSync('gh', args, { encoding: 'utf8', input, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'inherit'] }).trim(); }
function upsertIssue(body) {
  const open = JSON.parse(gh(['issue', 'list', '--state', 'open', '--search', TITLE + ' in:title', '--json', 'number,title,body']))
    .find(i => i.title === TITLE);
  if (!body) { if (open) gh(['issue', 'close', String(open.number), '--comment', 'Nothing left to check.']); return open ? 'closed #' + open.number : 'nothing open'; }
  if (!open) return 'opened ' + gh(['issue', 'create', '--title', TITLE, '--body-file', '-'], body);
  if (open.body.trim() === body.trim()) return 'unchanged #' + open.number;
  gh(['issue', 'edit', String(open.number), '--body-file', '-'], body);
  gh(['issue', 'comment', String(open.number), '--body', 'The list changed; see the description.']);
  return 'updated #' + open.number;
}

async function main() {
  const args = process.argv.slice(2), today = istanbulToday();
  const mi = args.includes('--mi') ? await readMi() : { refs: null };
  const ist = rd('city-istanbul.json').city;
  const running = ist.lines.filter(l => l.scope !== 'planned').map(l => l.ref);
  const list = findings({ registry: rd('planned-registry.json'), planned: rd('planned-lines.json'), running, inService: mi.refs, today });
  const summary = (list.length ? 'CHECK ' + list.length + ': ' + list.map(f => f.kind + ' ' + f.ref).join('; ') : 'OK nothing to check')
    + (mi.refs ? ' (Metro İstanbul lists ' + mi.refs.length + ')' : mi.note ? ' (' + mi.note + ')' : '');
  if (args.includes('--issue')) console.log(summary + ' | issue: ' + upsertIssue(issueBody(list, today)));
  else console.log(summary);
}

if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = { inServiceRefs, findings, issueBody };
