// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --trend <week|month>`: how a docs folder grew, read from git at the last commit
// before each week's or month's end: its docs, words, sections and (with problems) check's problems.
// git runs directly, with no shell, as history runs it; a version is read as anchors --since reads it.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isFolder } from './check.js';
import { docAt, fromTop, isDocPath } from './commands/anchors.js';
import { MAX_DOCS } from './commands/rename.js';
import { stats } from './doc-stats.js';
import { sectionStats } from './section-stats.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/** The most periods one trend reads: two years of weeks. */
export const MAX_PERIODS = 104;
export const PERIODS = ['week', 'month'];
const DAY = 86400000;

// git's stdout as text, run without a shell in `cwd`; null when it fails.
function git(args, cwd) {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 }).toString('utf8');
  } catch {
    return null;
  }
}

/** The start (UTC ms) of the week (from Monday) or month that holds `ms`. */
export function periodStart(ms, period) {
  const d = new Date(ms);
  if (period === 'month') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return day - ((d.getUTCDay() + 6) % 7) * DAY;
}
const nextStart = (ms, period) => (period === 'month' ? Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth() + 1, 1) : ms + 7 * DAY);
const label = (ms, period) => new Date(ms).toISOString().slice(0, period === 'month' ? 7 : 10);

/** --since's date as UTC ms; anything but YYYY-MM-DD is a usage error. */
export function sinceDate(value) {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  if (Number.isNaN(ms)) throw new UsageError(`--since takes a date as YYYY-MM-DD with --trend, not "${shown(value)}"`);
  return ms;
}

/**
 * The trend of the docs under `inputs` (files and folders in one git repository): one row per `period`
 * ('week' or 'month') from the one holding the first commit that touched them (or `since`, UTC ms) to the
 * one holding HEAD, the last MAX_PERIODS: [{ period, docs, words, sections, problems }], `problems` null
 * unless `checks` ({ names, run, lintOptions }: check's RUN and lint options) counts check's problems by check. A file that is not a doc at that
 * commit, or is over history's 32 MiB, is left out. Outside git, or with no commit, is a usage error.
 */
export async function trendRows(inputs, period, { since, checks } = {}) {
  const first = path.resolve(inputs[0]);
  const found = git(['rev-parse', '--show-toplevel'], isFolder(first) ? first : path.dirname(first))?.replace(/\n$/, '');
  if (!found) throw new UsageError('--trend reads git history: run it in a git repository');
  const top = fs.realpathSync(found);
  const scope = [...new Set(inputs.map((f) => fromTop(top, f) || '.'))];
  const head = git(['log', '-1', '--format=%ct', 'HEAD'], top);
  if (!head) throw new UsageError('--trend reads git history, and this repository has no commit yet');
  const times = (git(['log', '--format=%ct', 'HEAD', '--', ...scope], top) ?? '').split('\n').filter(Boolean).map((t) => Number(t) * 1000);
  if (!times.length) return [];
  let start = periodStart(times.reduce((a, b) => Math.min(a, b)), period);
  if (since !== undefined) start = Math.max(start, periodStart(since, period));
  const ends = [];
  for (let at = start; at <= Number(head) * 1000; at = nextStart(at, period)) ends.push(at);
  const seen = new Map(); // blob and path to the doc's counts, so a doc unchanged since the last period is read once
  const rows = [];
  for (const at of ends.slice(-MAX_PERIODS)) {
    const end = nextStart(at, period);
    const commit = git(['rev-list', '-1', `--before=@${end / 1000 - 1}`, 'HEAD'], top)?.trim();
    rows.push({ period: label(at, period), ...(await countAt(top, commit, scope, seen, checks)) });
  }
  return rows;
}

// The docs, words, sections and problems of the docs under `scope` at `commit` (none before the first).
async function countAt(top, commit, scope, seen, checks) {
  const sum = { docs: 0, words: 0, sections: 0, problems: checks ? Object.fromEntries(checks.names.map((c) => [c, 0])) : null };
  if (!commit) return sum;
  const listed = (git(['ls-tree', '-r', '-z', commit, '--', ...scope], top) ?? '').split('\0').filter(Boolean);
  const files = listed.map((line) => ({ blob: line.split(/\s/)[2], rel: line.slice(line.indexOf('\t') + 1) })).filter((f) => isDocPath(f.rel));
  if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs at ${commit.slice(0, 7)}, more than ${MAX_DOCS} at once: give fewer folders`);
  for (const { blob, rel } of files) {
    const key = `${blob}\0${rel}`;
    if (!seen.has(key)) seen.set(key, await countDoc(top, commit, rel, checks));
    const one = seen.get(key);
    if (!one) continue;
    sum.docs++;
    sum.words += one.words;
    sum.sections += one.sections;
    if (checks) for (const c of checks.names) sum.problems[c] += one.problems[c];
  }
  return sum;
}

async function countDoc(top, commit, rel, checks) {
  const { doc } = await docAt(top, commit, rel);
  if (!doc) return null;
  const blocks = Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : [];
  const file = path.join(top, rel); // links are looked up from where the doc sits in the folder now
  const problems = checks ? Object.fromEntries(checks.names.map((c) => [c, checks.run[c](file, doc, checks.lintOptions).length])) : null;
  return { words: stats(doc).words, sections: sectionStats(blocks).length, problems };
}

/** The text table: a header, then one row per period, numbers right-aligned; with problems, one column per check. */
export function trendTable(rows) {
  if (!rows.length) return 'no commit holds these docs\n';
  const checks = rows[0].problems ? Object.keys(rows[0].problems) : [];
  const cells = [['period', 'docs', 'words', 'sections', ...checks], ...rows.map((r) => [r.period, r.docs, r.words, r.sections, ...checks.map((c) => r.problems[c])].map((v) => `${v}`))];
  const widths = cells[0].map((_, i) => cells.reduce((w, row) => Math.max(w, row[i].length), 0));
  return cells.map((row) => row.map((v, i) => (i ? v.padStart(widths[i]) : v.padEnd(widths[i]))).join('  ').trimEnd()).join('\n') + '\n';
}
