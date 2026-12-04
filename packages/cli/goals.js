// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's goals: writing targets (words for a doc or one of its sections, a due date, an owner)
// and each one's progress, the one set of rows goals, stats --goals and report show.

import path from 'node:path';
import { git } from './changed-docs.js';
import { isDay, utcToday } from './commands/tasks.js';
import { stats } from './doc-stats.js';
import { sectionStats } from './section-stats.js';
import { UsageError, load } from './shared.js';
import { shown } from './words.js';

const DAY_MS = 86400000;

/** The day goals count from: --today (`given`, YYYY-MM-DD) when given, else today in UTC. */
export function goalsToday(given) {
  if (given !== undefined && !isDay(given)) throw new UsageError(`--today takes a date as YYYY-MM-DD, not ${shown(given)}`);
  return given ?? utcToday();
}
/** Whole days from day `a` to day `b`, each YYYY-MM-DD: negative when `b` is before `a`. */
const daysFrom = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/**
 * A goal's state on `today` with `words` written: met at or over its words; else overdue past its due day;
 * else behind when under a straight line from 0 words on `start` to all of them on the due day; else on track.
 */
export function goalState(goal, words, start, today) {
  if (words >= goal.words) return 'met';
  if (goal.due === undefined) return 'on track';
  if (today > goal.due) return 'overdue';
  const span = daysFrom(start, goal.due);
  const share = span <= 0 ? 1 : Math.min(1, Math.max(0, daysFrom(start, today)) / span);
  return words < goal.words * share ? 'behind' : 'on track';
}

/** The day the goal's path first appears in `config`'s portable-doc.json in git (its oldest commit's day), else `today`. */
function startOf(config, goal, today) {
  const r = git(['-C', config.dir, 'log', '--reverse', '--format=%cs', `-S${JSON.stringify(goal.path)}`, '--', path.basename(config.file)]);
  const day = r.status === 0 ? r.stdout.toString().split('\n')[0] : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day < today ? day : today;
}

/** The words a goal counts: its doc's, as stats counts them, or its section's (the heading's text or the section's path); an error in words. */
function wordsOf(doc, goal) {
  if (goal.section === undefined) return { words: stats(doc).words };
  const blocks = Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : [];
  const s = sectionStats(blocks).find((p) => p.heading !== null && (p.heading === goal.section.trim() || p.path === goal.section));
  return s ? { words: s.words } : { error: `no section "${shown(goal.section)}"` };
}

/**
 * Each goal in `config` (readConfig's) on `today` (YYYY-MM-DD), in its order: { path, section, owner, target, words,
 * percent, due, daysLeft, start, state }, section, owner, due and daysLeft null when not set; a goal whose doc or
 * section cannot be read is { path, section, owner, target, error }.
 */
export async function goalRows(config, today, io) {
  const rows = [];
  for (const goal of config?.goals ?? []) {
    const base = { path: goal.path, section: goal.section ?? null, owner: goal.owner ?? null, target: goal.words };
    const input = await load(path.join(config.dir, goal.path), io, { markdown: true });
    const got = input.failure ? { error: input.failure.message } : wordsOf(input.doc, goal);
    if (got.error) {
      rows.push({ ...base, error: got.error });
      continue;
    }
    const start = startOf(config, goal, today);
    const due = goal.due ?? null;
    rows.push({ ...base, words: got.words, percent: Math.floor((got.words * 100) / goal.words), due, daysLeft: due === null ? null : daysFrom(today, due), start, state: goalState(goal, got.words, start, today) });
  }
  return rows;
}

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const dueWords = (r) =>
  r.due === null ? 'no due date' : r.daysLeft > 0 ? `${plural(r.daysLeft, 'day')} left to ${r.due}` : r.daysLeft === 0 ? `due today, ${r.due}` : `${plural(-r.daysLeft, 'day')} past ${r.due}`;

/** A goal row as one line of text: where, words of target (percent), days left, state, owner. */
export function goalLine(r) {
  const where = `${shown(r.path)}${r.section === null ? '' : ` section "${shown(r.section)}"`}`;
  const owner = r.owner === null ? '' : `, owner ${shown(r.owner)}`;
  if (r.error) return `${where}: ${r.error}${owner}`;
  return `${where}: ${r.words} of ${r.target} words (${r.percent}%), ${dueWords(r)}, ${r.state}${owner}`;
}

/** The rows as text, one line each; a line saying so with none. */
export const goalLines = (rows) => (rows.length ? rows.map((r) => `${goalLine(r)}\n`).join('') : 'no goals in portable-doc.json\n');
