// SPDX-License-Identifier: Apache-2.0
// --include and --exclude: globs that narrow one run's folder walks, on top of portable-doc.json's
// exclude, so a CI job can check one area without editing the config. index.js takes them off the
// arguments of each command whose flags name them and runs the command under them; filesUnder
// (check.js) asks `picked` which walked files stay.

import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';
import { globRegex } from './config.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/** The parser rows, so the help names them and a near miss such as --inclde is answered. */
export const PICK_FLAGS = { '--include': 'include=', '--exclude': 'exclude=' };

/** The option lines each walking command's usage shows. */
export const PICK_USAGE = `  --include <glob>  in a folder, only the files whose path from it (or a folder on it) matches; may repeat
  --exclude <glob>  in a folder, leave out the files whose path from it (or a folder on it) matches; may
               repeat. Both after portable-doc.json's exclude; ** any folders, * and ? within a name,
               / between names on every system, case counts; a file named on its own is still read`;

const runs = new AsyncLocalStorage();

/** `args` less each --include and --exclude before --, with their globs: { args, include, exclude }. */
export function takePicks(args) {
  const rest = [];
  const picks = { include: [], exclude: [] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') return { args: rest.concat(args.slice(i)), ...picks };
    const m = /^--(include|exclude)(?:=([\s\S]*))?$/.exec(arg);
    if (!m) {
      rest.push(arg);
      continue;
    }
    const glob = m[2] ?? args[++i];
    if (glob === undefined || glob === '' || (m[2] === undefined && glob.startsWith('-'))) throw new UsageError(`--${m[1]} needs a glob; for one that starts with -, write --${m[1]}=<glob>`);
    picks[m[1]].push(glob);
  }
  return { args: rest, ...picks };
}

const rule = (flag) => (glob) => ({ flag, glob, re: globRegex(glob.replace(/^\.\//, '').replace(/\/+$/, '')), used: false });

/**
 * Run `body` with `include` and `exclude` narrowing every folder walk in it; after it, `warn` gets
 * one line for each glob that matched no walked file. With no globs, `body` runs as it is.
 */
export async function picking({ include, exclude }, warn, body) {
  if (!include.length && !exclude.length) return body();
  const rules = { include: include.map(rule('include')), exclude: exclude.map(rule('exclude')) };
  const code = await runs.run(rules, body);
  for (const r of rules.include.concat(rules.exclude)) if (!r.used) warn(`warning: --${r.flag} "${shown(r.glob)}" matches no file`);
  return code;
}

/** Of `files`, walked from `folder`, those the run's --include keeps and --exclude does not drop; all of them outside a picking run. */
export function picked(folder, files) {
  const rules = runs.getStore();
  if (!rules) return files;
  return files.filter((file) => {
    const parts = path.relative(folder, file).split(path.sep);
    const hits = (r) => parts.some((_, i) => r.re.test(parts.slice(0, i + 1).join('/'))) && (r.used = true);
    const kept = rules.include.filter(hits).length > 0 || !rules.include.length;
    return rules.exclude.filter(hits).length === 0 && kept;
  });
}
