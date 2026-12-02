// SPDX-License-Identifier: Apache-2.0
// `portable-doc watch`: check a folder once, then recheck each doc as it is saved and
// print only what changed. The checks are check's own (./check.js), so the two agree.

import fs from 'node:fs';
import path from 'node:path';
import { isFolder, jsonFiles } from '../check.js';
import { CONFIG_FILE, excluder } from '../config.js';
import { UsageError, load, parseArgs, readWords } from '../shared.js';
import { shown } from '../words.js';
import { line, plan, problemsIn } from './check.js';

export const order = 8.85;
export const synopsis = '[folder]';
export const summary = 'check a folder, then recheck each doc as it is saved and print what changed';
export const usage = `Usage: portable-doc watch [folder] [--skip check[,check]] [--ignore rule[,rule]] [--max-words n] [--no-config]

Runs check over the folder (default: this one) once, printing its problems as check does and a
total, then watches it. Each time a .json doc under it is saved, check runs again on that doc
alone, 150 ms after its last save. Only a change is printed: the doc's problems when they differ
from before, file: clean now when they went away, then the new total. Dot folders, node_modules,
portable-doc.json and editor temp files are left out, and so are portable-doc.json's exclude globs.
  --skip   leave these checks out, comma-separated: validate, lint, links
  --ignore leave these lint rules out, as lint --ignore
  --max-words <n>   the most words a paragraph may hold, as lint --max-words (default 150)
  --no-config  leave portable-doc.json out: its lint choices and exclude globs
Runs until Ctrl-C. Not for stdin.
Exit: 0 stopped by Ctrl-C, 2 usage error or a folder that cannot be watched.`;

const flags = { '--skip': 'skip=', '--ignore': 'ignore=', '--max-words': 'maxWords=', '--no-config': 'noConfig' };

/** How long after a doc's last save it is checked again. */
export const SETTLE_MS = 150;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The real clock: after(ms, fn) runs fn once ms have passed and returns a cancel. */
const realClock = { after: (ms, fn) => clearTimeout.bind(null, setTimeout(fn, ms)) };

const SIGNALS = ['SIGINT', 'SIGTERM'];
/** Resolves on the first Ctrl-C (or SIGTERM), and stops listening for them. */
const untilSignal = () =>
  new Promise((resolve) => {
    const stop = () => {
      for (const s of SIGNALS) process.off(s, stop);
      resolve();
    };
    for (const s of SIGNALS) process.on(s, stop);
  });

/** A changed path, relative to the folder, that may be a doc: a .json file outside dot folders and node_modules, not the config. */
const mayBeDoc = (rel) => {
  const parts = rel.split(/[\\/]/);
  const base = parts.at(-1);
  return base.endsWith('.json') && base !== CONFIG_FILE && !parts.some((p) => p.startsWith('.') || p === 'node_modules');
};

/**
 * `deps` are for tests: `watch` is fs.watch, called as watch(folder, { recursive: true }, listener);
 * `clock` has after(ms, fn) returning a cancel; `stopped()` resolves when the watch should end.
 */
export async function run(args, io, { watch = fs.watch, clock = realClock, stopped = untilSignal } = {}) {
  const { files, opts } = parseArgs(flags, args);
  const { checks, lintOptions, config } = plan(opts);
  if (files.includes('-')) throw new UsageError('give a folder; watch does not read stdin');
  if (files.length > 1) throw new UsageError('give one folder');
  const folder = files[0] ?? '.';
  if (!isFolder(folder)) throw new UsageError(`${shown(folder)} is not a folder`);
  const excluded = excluder(config);

  /** One doc's problems, each as check prints it; a doc it cannot read or parse is one line saying why. */
  const linesOf = async (file) => {
    const input = await load(file, io);
    if (input.failure) return [`${input.name}: ${input.failure.message}\n`];
    const d = { file, name: input.name, doc: input.doc };
    return checks.flatMap((check) => problemsIn(check, d, lintOptions)).map(line);
  };

  const state = new Map(); // each doc's file to its problem lines, as last printed
  const total = () => {
    const lists = [...state.values()];
    const n = lists.reduce((sum, l) => sum + l.length, 0);
    const docs = plural(state.size, 'doc');
    return n ? `total: ${plural(n, 'problem')} in ${lists.filter((l) => l.length).length} of ${docs}\n` : `total: no problems in ${docs}\n`;
  };

  let found = [];
  try {
    found = jsonFiles(folder, config);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error; // no doc yet: watch for the first
  }
  let out = '';
  for (const file of found) {
    const lines = await linesOf(file);
    state.set(file, lines);
    out += lines.join('');
  }
  io.stdout(out + total());

  /** Check `file` again and print what changed. */
  const recheck = async (file) => {
    let there = false;
    try {
      there = fs.statSync(file).isFile() && !excluded(file);
    } catch {
      // gone, or renamed away
    }
    const before = state.get(file) ?? [];
    if (!there) {
      if (state.delete(file) && before.length) io.stdout(`${shown(file)}: removed\n${total()}`);
      return;
    }
    const now = await linesOf(file);
    state.set(file, now);
    if (now.length === before.length && now.every((l, i) => l === before[i])) return;
    io.stdout(`${now.length ? now.join('') : `${shown(file)}: clean now\n`}${total()}`);
  };

  let queue = Promise.resolve(); // one recheck at a time, so their lines never mix
  const pending = new Map(); // a doc's file to the cancel of its waiting recheck
  const listener = (event, name) => {
    if (!name || !mayBeDoc(String(name))) return;
    const file = path.join(folder, String(name));
    pending.get(file)?.();
    const settled = () => {
      pending.delete(file);
      return (queue = queue.then(() => recheck(file)).catch((error) => io.stderr(`${shown(file)}: ${readWords(error)}\n`)));
    };
    pending.set(file, clock.after(SETTLE_MS, settled));
  };

  const cannot = (error) => (io.stderr(`portable-doc watch: cannot watch ${shown(folder)}: ${readWords(error)}\n`), 2);
  let watcher;
  try {
    watcher = watch(folder, { recursive: true }, listener);
  } catch (error) {
    return cannot(error);
  }
  io.stderr(`Watching ${shown(folder)} (Ctrl-C stops)\n`);
  const failed = new Promise((resolve) => watcher.on?.('error', (error) => resolve(cannot(error))));
  const code = await Promise.race([stopped().then(() => 0), failed]);
  watcher.close();
  for (const cancel of pending.values()) cancel();
  await queue;
  return code;
}

export const readme = `## Watch

\`\`\`console
$ npx portable-doc watch docs/
total: no problems in 4 docs
docs/guide.json: links missing at /blocks/2: ./setup.json is not there
total: 1 problem in 1 of 4 docs
docs/guide.json: clean now
total: no problems in 4 docs
\`\`\`

Runs \`check\` over a folder (this one when none is given) once, then watches
it. Each time a \`.json\` doc under it is saved, the same checks run on that doc
alone, 150 ms after its last save. Only a change is printed: the doc's problems
when they differ from before, \`file: clean now\` when they went away, then a
one-line total; a save that changes nothing prints nothing. Dot folders,
\`node_modules\`, editor temp files and the config's \`exclude\` globs are left
out. \`--skip\`, \`--ignore\`, \`--max-words\` and \`--no-config\` work as in
\`check\`. Ctrl-C ends it with exit 0.`;
