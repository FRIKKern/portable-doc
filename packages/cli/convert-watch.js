// SPDX-License-Identifier: Apache-2.0
// `convert <input> <output> --watch`: after the first conversion, convert each input again as it is saved,
// so the output keeps in step while a writer edits; a deleted input's output stays, or goes with --prune.

import fs from 'node:fs';
import path from 'node:path';
import { isFolder } from './check.js';
import { writeWords } from './shared.js';
import { shown } from './words.js';
import { DEBOUNCE_MS } from './commands/watch.js';

const exists = (file) => fs.existsSync(file) && !isFolder(file);

const isTempFile = (file) => /^[#~]|\.(?:swp|swo|tmp)$|~$/.test(file) || file.startsWith('.#');

/** Whether a changed path, relative to the watched folder, can be an input: dot folders, node_modules and editor temp names left out; dotfile basenames only when `allowDotfile` is true. */
export const isInputPath = (rel, allowDotfile = false) => {
  const parts = rel.split(/[\\/]/);
  const dirs = parts.slice(0, -1);
  const file = parts.at(-1) ?? '';
  if (!file || file === 'node_modules' || isTempFile(file)) return false;
  if (dirs.some((p) => p.startsWith('.') || p === 'node_modules')) return false;
  return allowDotfile || !file.startsWith('.');
};

/**
 * Watch `root` (with `recursive`) until `stopped` resolves, converting each saved input again: `pick(rel)` is the
 * input a changed path names, or undefined; `inputs` the inputs converted first; `target(input)` its output;
 * `reconvert(input)` converts it again and prints its line. `watch` is fs.watch and `clock` holds setTimeout and
 * clearTimeout: both replaceable in tests. `gone(input)`, when given, runs after a deleted input is handled; `command`
 * names the command in its messages. Resolves to the exit code.
 */
export async function watchConvert({ command = 'convert', root, recursive, pick, allowDotfile = false, inputs, target, reconvert, gone, prune, io, watch = fs.watch, clock = globalThis, stopped }) {
  const known = new Set(inputs);

  async function changed(input) {
    if (!exists(input)) {
      if (!known.delete(input)) return;
      const output = target(input);
      if (!exists(output)) io.stdout(`${shown(input)}: deleted\n`);
      else if (!prune) io.stdout(`${shown(input)}: deleted; ${shown(output)} is now orphaned (--prune removes it)\n`);
      else {
        try {
          fs.rmSync(output);
          io.stdout(`${shown(input)}: deleted, ${shown(output)} removed\n`);
        } catch (error) {
          io.stderr(`${shown(output)}: cannot remove it: ${writeWords(error)}\n`);
        }
      }
      return gone?.(input);
    }
    if (!known.has(input)) {
      const clash = [...known].find((k) => target(k) === target(input));
      if (clash) return void io.stderr(`${shown(input)} and ${shown(clash)} would both write ${shown(target(input))}; left out\n`);
      known.add(input);
    }
    await reconvert(input);
  }

  let queue = Promise.resolve(); // one conversion at a time, in save order
  const pending = new Map(); // input -> its debounce timer
  const saved = (_event, name) => {
    if (name == null || !isInputPath(String(name), allowDotfile)) return;
    const input = pick(String(name));
    if (input === undefined) return;
    clock.clearTimeout(pending.get(input));
    // A burst of saves within DEBOUNCE_MS counts once, so an editor that saves by rename reads as one change.
    pending.set(
      input,
      clock.setTimeout(() => {
        pending.delete(input);
        return (queue = queue.then(() => changed(input)).catch((error) => io.stderr(`${shown(input)}: ${shown(error?.message ?? error)}\n`)));
      }, DEBOUNCE_MS),
    );
  };

  let watcher;
  try {
    watcher = watch(root, { recursive }, saved);
  } catch (error) {
    io.stderr(`portable-doc ${command}: cannot watch ${shown(root)} for changes: ${shown(error?.message ?? error)}\n`);
    return 2;
  }
  io.stderr(`Watching ${shown(root)} (Ctrl-C stops)\n`);
  const failed = new Promise((resolve) =>
    watcher.on?.('error', (error) => {
      io.stderr(`portable-doc ${command}: ${shown(root)} can no longer be watched: ${shown(error?.message ?? error)}\n`);
      resolve(2);
    }),
  );
  const code = await Promise.race([stopped.then(() => 0), failed]);
  watcher.close();
  for (const timer of pending.values()) clock.clearTimeout(timer);
  await queue;
  return code;
}

/** watchConvert until `stopped`, else until Ctrl-C (SIGINT) or SIGTERM. */
export async function untilStopped({ stopped, ...rest }) {
  if (stopped) return watchConvert({ ...rest, stopped });
  let stop;
  const signal = new Promise((resolve) => (stop = resolve));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    return await watchConvert({ ...rest, stopped: signal });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
