// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --trend <week|month>` and `report --trend`: how a docs folder grew, from git. At each period's end the
// last commit before it is read (git run directly, no shell), its docs counted as stats counts them, and with problems
// checked as check checks them; each blob is read once, each version at most 32 MiB as history reads it.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isFolder } from './check.js';
import { docAt, fromTop, isDocPath } from './commands/anchors.js';
import { MAX_DOCS } from './commands/rename.js';
import { esc } from './diff-html.js';
import { stats } from './doc-stats.js';
import { sectionStats } from './section-stats.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

export const MAX_PERIODS = 104;
export const PERIODS = ['week', 'month'];
// check's checks a version is held to, as report runs them: budget needs portable-doc.json's budget.
const CHECKS = ['validate', 'lint', 'links'];
const DAY = 86400;

// git's stdout as text, run without a shell in `cwd`; null when it fails.
function git(args, cwd) {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 }).toString('utf8');
  } catch {
    return null;
  }
}

/** The start (UTC seconds) of the week (from Monday) or month holding `t`. */
export function startOf(t, period) {
  const d = new Date(t * 1000);
  if (period === 'month') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000 - ((d.getUTCDay() + 6) % 7) * DAY;
}
const nextOf = (s, period) => (period === 'week' ? s + 7 * DAY : Date.UTC(new Date(s * 1000).getUTCFullYear(), new Date(s * 1000).getUTCMonth() + 1, 1) / 1000);
const label = (s, period) => new Date(s * 1000).toISOString().slice(0, period === 'month' ? 7 : 10);

/** The --since date in UTC seconds; one Date cannot read is a usage error. */
export function sinceDate(value) {
  const t = Date.parse(value);
  if (!/^\d{4}-\d{2}(-\d{2})?/.test(value) || Number.isNaN(t)) throw new UsageError(`--since takes a date such as 2026-01-31 with --trend, not ${shown(value)}`);
  return Math.floor(t / 1000);
}

// Whether a path from the top is a doc a folder walk would take: no dot folder or node_modules on the way.
const walked = (p) => isDocPath(p) && !p.split('/').slice(0, -1).some((s) => s.startsWith('.') || s === 'node_modules');

/**
 * The trend of `inputs` (files and folders in one git repository): { rows: [{ period, docs, words, sections, problems }] } or { error }.
 * `period` is week or month; `since` (UTC seconds) drops the periods before it; `lint` (check's lint options), when given,
 * counts each version's validate, lint and links problems (links against the folder now), else problems is null.
 */
export async function statsTrend(inputs, { period, since, lint }) {
  const first = inputs[0];
  const dir = isFolder(first) ? path.resolve(first) : path.dirname(path.resolve(first));
  const found = git(['rev-parse', '--show-toplevel'], dir)?.replace(/\n$/, '');
  if (!found) return { error: 'not in a git repository, so --trend has no history to read' };
  const top = fs.realpathSync(found);
  const commits = (git(['log', '--first-parent', '--format=%H %ct', 'HEAD'], top) ?? '')
    .split('\n')
    .filter(Boolean)
    .map((l) => ({ commit: l.split(' ')[0], at: Number(l.split(' ')[1]) }))
    .sort((a, b) => a.at - b.at);
  if (!commits.length) return { error: 'no commit in this repository yet, so --trend has no history to read' };
  const rels = inputs.map((f) => fromTop(top, f)).map((r) => (r === '' ? '.' : r));
  let start = startOf(commits[0].at, period);
  if (since !== undefined) start = Math.max(start, startOf(since, period));
  const last = startOf(commits[commits.length - 1].at, period);
  const starts = [];
  for (let s = start; s <= last; s = nextOf(s, period)) starts.push(s);
  const check = lint ? await import('./commands/check.js') : null;
  const seen = new Map(); // `${blob}\0${path}`: its counts, or null when it is not a doc
  const rows = [];
  let at = 0;
  for (const s of starts.slice(-MAX_PERIODS)) {
    const end = nextOf(s, period);
    while (at + 1 < commits.length && commits[at + 1].at < end) at++;
    const { commit } = commits[at];
    const listed = (git(['ls-tree', '-r', '-z', commit, '--', ...rels], top) ?? '').split('\0').filter(Boolean);
    const files = listed.map((e) => ({ type: e.split(' ')[1], blob: e.split('\t')[0].split(' ')[2], rel: e.slice(e.indexOf('\t') + 1) })).filter((e) => e.type === 'blob' && walked(e.rel));
    if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs at ${commit.slice(0, 7)}, more than ${MAX_DOCS} at once: give fewer folders`);
    const row = { period: label(s, period), docs: 0, words: 0, sections: 0, problems: lint ? Object.fromEntries(CHECKS.map((c) => [c, 0])) : null };
    for (const f of files) {
      const key = `${f.blob}\0${f.rel}`;
      if (!seen.has(key)) seen.set(key, await counted(top, commit, f.rel, check, lint));
      const c = seen.get(key);
      if (!c) continue;
      row.docs++;
      row.words += c.words;
      row.sections += c.sections;
      if (lint) for (const k of CHECKS) row.problems[k] += c.problems[k];
    }
    rows.push(row);
  }
  return { rows };
}

// One version's counts: { words, sections, problems }, or null when it is not a doc (or over 32 MiB).
async function counted(top, commit, rel, check, lint) {
  const { doc } = await docAt(top, commit, rel);
  if (!doc) return null;
  const blocks = Array.isArray(doc) ? doc : Array.isArray(doc.blocks) ? doc.blocks : [];
  const file = path.join(top, rel);
  const problems = lint ? Object.fromEntries(CHECKS.map((c) => [c, check.RUN[c](file, doc, lint).length])) : null;
  return { words: stats(doc).words, sections: sectionStats(blocks).filter((p) => p.heading !== null).length, problems };
}

/** The trend as a text table, columns lined up; with problems, one column per check. */
export function trendTable(rows) {
  const checks = rows[0]?.problems ? Object.keys(rows[0].problems) : [];
  const head = ['Period', 'Docs', 'Words', 'Sections', ...checks.map((c) => c[0].toUpperCase() + c.slice(1))];
  const cells = rows.map((r) => [r.period, r.docs, r.words, r.sections, ...checks.map((c) => r.problems[c])].map(String));
  const width = head.map((h, i) => cells.reduce((m, c) => (c[i].length > m ? c[i].length : m), h.length));
  const line = (c) => `${c.map((v, i) => (i ? v.padStart(width[i]) : v.padEnd(width[i]))).join('  ')}\n`;
  return rows.length ? line(head) + cells.map(line).join('') : 'no period to show: no commit since that date\n';
}

/**
 * The trend for the report page: an SVG line chart, words on the left axis and docs on the right (dashed), drawn here
 * with no chart library, and beside it the same numbers as a table for screen readers.
 */
export function trendSection(rows) {
  if (!rows.length) return '<h2>Growth</h2>\n<p>No period to show.</p>\n';
  const [w, h, left, right, topPad, bottom] = [640, 240, 56, 48, 16, 32];
  const most = (k) => rows.reduce((m, r) => (r[k] > m ? r[k] : m), 1);
  const x = (i) => left + (rows.length === 1 ? (w - left - right) / 2 : (i * (w - left - right)) / (rows.length - 1));
  const y = (v, k) => topPad + (h - topPad - bottom) * (1 - v / most(k));
  const points = (k) => rows.map((r, i) => `${x(i).toFixed(1)},${y(r[k], k).toFixed(1)}`).join(' ');
  const text = (tx, ty, anchor, s) => `<text x="${tx}" y="${ty}" text-anchor="${anchor}" font-size="12" fill="currentColor">${esc(s)}</text>`;
  const svg = `<svg class="trend" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-labelledby="trend-title">
<title id="trend-title">Words and docs per period, ${esc(rows[0].period)} to ${esc(rows[rows.length - 1].period)}</title>
<line x1="${left}" y1="${h - bottom}" x2="${w - right}" y2="${h - bottom}" stroke="currentColor"/>
<line x1="${left}" y1="${topPad}" x2="${left}" y2="${h - bottom}" stroke="currentColor"/>
<line x1="${w - right}" y1="${topPad}" x2="${w - right}" y2="${h - bottom}" stroke="currentColor"/>
${text(left - 6, topPad + 4, 'end', most('words'))}${text(left - 6, h - bottom, 'end', 0)}${text(w - right + 6, topPad + 4, 'start', most('docs'))}${text(w - right + 6, h - bottom, 'start', 0)}
${text(left, h - 10, 'start', rows[0].period)}${text(w - right, h - 10, 'end', rows[rows.length - 1].period)}${text(left + 4, topPad - 4, 'start', 'words (solid)')}${text(w - right - 4, topPad - 4, 'end', 'docs (dashed)')}
<polyline class="words" points="${points('words')}" fill="none" stroke="currentColor" stroke-width="2"/>
<polyline class="docs" points="${points('docs')}" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="6 4"/>
</svg>`;
  const checks = rows[0].problems ? Object.keys(rows[0].problems) : [];
  const heads = ['Period', 'Docs', 'Words', 'Sections', ...(checks.length ? ['Problems'] : [])].map((c) => `<th scope="col">${c}</th>`).join('');
  const body = rows
    .map((r) => `<tr><th scope="row">${esc(r.period)}</th><td>${r.docs}</td><td>${r.words}</td><td>${r.sections}</td>${checks.length ? `<td>${checks.map((c) => `${esc(c)} ${r.problems[c]}`).join(', ')}</td>` : ''}</tr>`)
    .join('\n');
  return `<h2>Growth</h2>
<div class="growth">
${svg}
<table class="trend-table"><caption>Docs, words and sections per period</caption>
<thead><tr>${heads}</tr></thead>
<tbody>
${body}
</tbody></table>
</div>
`;
}
