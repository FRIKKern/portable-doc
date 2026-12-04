// SPDX-License-Identifier: Apache-2.0
// `portable-doc goals [folder]`: the writing targets in portable-doc.json and how far each one has got.

import { readConfig } from '../config.js';
import { isFolder } from '../check.js';
import { goalLine, goalLines, goalRows, goalsToday } from '../goals.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.505;
export const synopsis = '[folder]';
export const summary = 'list the writing targets in portable-doc.json with the words written, days left and state';
export const usage = `Usage: portable-doc goals [folder] [--json] [--overdue] [--today <date>]

The goals in the portable-doc.json found from the folder (default the working one) up to the git root:
each { path, section?, words, due?, owner? } with the doc's words now, counted as stats counts them (only
the one top-level section's, named by its heading's text or block path, with section), the percent of
its words, the days left to due and a state: met (at or over its words), overdue (past due and not met),
behind (fewer words than a straight line from 0 on the goal's start to all of them on the due day needs;
the start is the day git first shows its path in portable-doc.json, else today) or on track. The owner
is shown as written. Nothing is fetched.
  --json      print a list of { path, section, owner, target, words, percent, due, daysLeft, start, state }
  --overdue   list only the goals past due and not met
  --today     the day to count from, as YYYY-MM-DD; the current date in UTC when not given
Exit: 0 listed, 1 with --overdue: a goal is overdue, 2 usage error, a bad portable-doc.json or a goal's doc
or section that cannot be read.`;

export const flags = { '--json': 'json', '--overdue': 'overdue', '--today': 'today=' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  return listGoals(files, opts, io);
}

/** goals' listing for `files` (at most one folder) and `opts` ({ json, overdue, today }), also stats --goals'; the exit code. */
export async function listGoals(files, opts, io) {
  if (files.length > 1) throw new UsageError('give one folder');
  const [folder = '.'] = files;
  if (!isFolder(folder)) throw new UsageError(`${shown(folder)} is not a folder`);
  const today = goalsToday(opts.today);
  const all = await goalRows(readConfig(folder), today, io);
  for (const r of all) if (r.error) io.stderr(`${goalLine(r)}\n`);
  const rows = all.filter((r) => !r.error && (!opts.overdue || r.state === 'overdue'));
  if (opts.json) io.stdout(jsonText(rows));
  else io.stdout(opts.overdue && !rows.length ? 'no goal is overdue\n' : goalLines(rows));
  return all.some((r) => r.error) ? 2 : opts.overdue && rows.length ? 1 : 0;
}

export const readme = `## Goals

\`\`\`console
$ npx portable-doc goals docs --today 2026-12-04
guides/install.json: 1200 of 1500 words (80%), 7 days left to 2026-12-11, on track, owner @ana
\`\`\`

Writing targets kept beside the docs, not in a spreadsheet: \`goals\` in
\`portable-doc.json\` is a list of \`{ path, section?, words, due?, owner? }\`,
the path from that file's folder and inside it, words from 1 to 1,000,000 and
due a day as \`YYYY-MM-DD\`. \`portable-doc goals\` prints one line per goal:
the doc's words now, counted as \`stats\` counts them (with \`section\`, only that
top-level section's, named by its heading's text or its block path such as
\`/blocks/4\`), the percent of the target, the days left to due and a state:
\`met\`, \`overdue\` (past due and not met), \`behind\` (fewer words than a
straight line from 0 on the goal's start to all of them on the due day needs;
the start is the day git first shows the goal's path in \`portable-doc.json\`,
else today) or \`on track\`. The owner is shown as written. \`--json\` prints
\`[{ path, section, owner, target, words, percent, due, daysLeft, start, state }]\`;
\`--overdue\` lists only the overdue goals and exits 1 when there is one, for a
CI step; \`--today\` sets the day to count from. \`stats --goals\` prints the
same lines, and \`report\` adds them as a Goals section. A goal whose doc or
section cannot be read is named on stderr and exits 2.`;
