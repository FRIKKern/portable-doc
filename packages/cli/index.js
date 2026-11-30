// SPDX-License-Identifier: Apache-2.0
// The `portable-doc` command. Each subcommand is one file in commands/ (see registry.js).

import fs from 'node:fs';
import { BUILT_IN, loadCommands } from './registry.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

export const VERSION = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8')).version;

/** The top-level usage, with one line per command. */
export function mainUsage(commands) {
  const heads = [...commands.values()].map((c) => `${c.name} ${c.synopsis}`);
  const width = heads.reduce((m, h) => Math.max(m, h.length), -Infinity) + 3;
  const lines = [...commands.values()].map((c, i) => `  ${heads[i].padEnd(width)}${c.summary}`);
  return `Usage: portable-doc <command> [options]

Commands:
${lines.join('\n')}

validate, explain, render and import read stdin for a file of "-", or no file; diff takes "-" for one side.
A doc is a blocks array or { "blocks": [...] }.
Options: --help, --version. Run "portable-doc <command> --help" for its options.`;
}

/** Edit distance between two strings (insert, delete or change one character). */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The command name closest to `word`, within 2 edits, or undefined when none is that close. */
export function closestCommand(word, commands) {
  let best;
  let bestDistance = 3;
  for (const name of commands.keys()) {
    const d = distance(word, name);
    if (d < bestDistance) [best, bestDistance] = [name, d];
  }
  return best;
}

/**
 * Run the command line. `io` is { stdout(text), stderr(text), readStdin(): Promise<string>, stdinIsTTY, stdoutIsTTY }.
 * Resolves to the exit code.
 */
export async function main(argv, io) {
  const commands = await loadCommands();
  // "help <command>" is "<command> --help".
  const [name, ...args] = argv[0] === 'help' && argv.length > 1 ? [argv[1], '--help'] : argv;
  if (name === undefined || BUILT_IN.usage.includes(name)) {
    io[name === undefined ? 'stderr' : 'stdout'](`${mainUsage(commands)}\n`);
    return name === undefined ? 2 : 0;
  }
  if (BUILT_IN.version.includes(name)) return io.stdout(`${VERSION}\n`), 0;
  const command = commands.get(name);
  if (!command) {
    const near = closestCommand(name, commands);
    const hint = near === undefined ? '' : `Did you mean ${near}?\n`;
    io.stderr(`portable-doc: unknown command "${shown(name)}"\n${hint}\n${mainUsage(commands)}\n`);
    return 2;
  }
  // After "--" every argument is a file, so a file named --help is read, not taken as a help request.
  const end = args.indexOf('--');
  const options = end === -1 ? args : args.slice(0, end);
  if (options.includes('--help') || options.includes('-h')) return io.stdout(`${command.usage}\n`), 0;
  try {
    return await command.run(args, io);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    io.stderr(`portable-doc ${name}: ${error.message}\n\n${command.usage}\n`);
    return 2;
  }
}
