// SPDX-License-Identifier: Apache-2.0
// The `portable-doc` command. Each subcommand is one file in commands/ (see registry.js).
// The usage and the dispatch read commands/manifest.json; a command's file, and what it imports,
// loads only when it runs or its --help is asked, so --version starts with none of them.

import fs from 'node:fs';
import { BUILT_IN, listCommands, loadCommand } from './registry.js';
import { shown } from './shown.js';

export const VERSION = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8')).version;

// The commands that read stdin for a file of "-" (and, where the file is optional, for none), in usage order.
// stdin-usage.test.mjs pipes a doc to every command and holds this list, the usage and the README to it.
export const STDIN = Object.freeze(['validate', 'format', 'explain', 'render', 'import', 'outline', 'toc', 'tree', 'stats', 'find', 'words', 'excerpt', 'get', 'set', 'apply', 'links', 'images', 'relink', 'replace', 'lint', 'tui-surface', 'email-audit', 'web-audit', 'upgrade', 'ids', 'split', 'merge']);
const stdinLine = `${STDIN.slice(0, -1).join(', ')} and ${STDIN.at(-1)} read stdin for a file of "-", or no file where the file is optional; diff takes "-" for one side.`;

/** The top-level usage, with one line per command. */
export function mainUsage(commands) {
  const heads = [...commands.values()].map((c) => `${c.name} ${c.synopsis}`);
  const width = heads.reduce((m, h) => Math.max(m, h.length), -Infinity) + 3;
  const lines = [...commands.values()].map((c, i) => `  ${heads[i].padEnd(width)}${c.summary}`);
  return `Usage: portable-doc <command> [options]

Commands:
${lines.join('\n')}

${stdinLine}
A doc is a blocks array or { "blocks": [...] }.
Options: --help (-h), --version (-v). Run "portable-doc help <command>" or "portable-doc <command> --help" for its options.`;
}

/** The command name (or, for a dashed word, built-in option) closest to `word`, within 2 edits, or undefined when none is that close. */
export async function closestCommand(word, commands) {
  const { closest } = await import('./shared.js');
  if (!word.startsWith('-')) return closest(word, commands.keys());
  // A dashed word is held against the built-in options, as parseArgs does a command's flags:
  // a long word gets the nearest long option, a short one none, except -version for --version.
  const long = Object.values(BUILT_IN).flat().filter((w) => w.startsWith('--'));
  return word.startsWith('--') ? closest(word, long) : word.length > 2 && long.includes(`-${word}`) ? `-${word}` : undefined;
}

/**
 * Run the command line. `io` is { stdout(text), stderr(text), readStdin(maxBytes?): Promise<string>, stdinIsTTY, stdoutIsTTY }.
 * Resolves to the exit code.
 */
export async function main(argv, io) {
  // The completion scripts' hidden helper: no command file, so no usage line and no help.
  if (argv[0] === '__complete') return (await import('./completion-dynamic.js')).complete(argv.slice(1), io);
  const commands = await listCommands();
  // "help <command>" is "<command> --help"; so are "--help <command>" and "-h <command>" for a known command.
  const asHelp = argv.length > 1 && (argv[0] === 'help' || (BUILT_IN.usage.includes(argv[0]) && commands.has(argv[1])));
  const [name, ...args] = asHelp ? [argv[1], '--help'] : argv;
  if (name === undefined || BUILT_IN.usage.includes(name)) {
    io[name === undefined ? 'stderr' : 'stdout'](`${mainUsage(commands)}\n`);
    return name === undefined ? 2 : 0;
  }
  if (BUILT_IN.version.includes(name)) return io.stdout(`${VERSION}\n`), 0;
  const known = commands.has(name);
  if (!known && name.startsWith('-')) {
    // "--json validate a.json": the options came first; say where they go, keeping the whole line, rather than call --json a command.
    const end = argv.indexOf('--');
    const at = (end === -1 ? argv : argv.slice(0, end)).findIndex((arg) => commands.has(arg));
    if (at !== -1) {
      const moved = [argv[at], ...argv.slice(0, at), ...argv.slice(at + 1)].map(shown).join(' ');
      io.stderr(`portable-doc: put options after the command: portable-doc ${moved}\n`);
      return 2;
    }
  }
  if (!known) {
    const near = await closestCommand(name, commands);
    const hint = near === undefined ? '' : `Did you mean ${near}?\n`;
    io.stderr(`portable-doc: unknown command "${shown(name)}"\n${hint}\n${mainUsage(commands)}\n`);
    return 2;
  }
  // After "--" every argument is a file, so a file named --help is read, not taken as a help request.
  const end = args.indexOf('--');
  const options = end === -1 ? args : args.slice(0, end);
  const command = await loadCommand(name);
  const { UsageError, helpText, takeCwd } = await import('./shared.js');
  if (options.includes('--help') || options.includes('-h')) return io.stdout(`${helpText(command)}\n`), 0;
  const home = process.cwd();
  let moved = false;
  try {
    // -h=1 and --help=1 are help given a value, not an unknown option.
    const help = options.find((arg) => /^(-h|--help)=/.test(arg));
    if (help) throw new UsageError(`${help.slice(0, help.indexOf('='))} takes no value`);
    // -C <dir> runs the command in that folder (shared.js), so it comes off first, for every command with a parser table.
    const { args: here, dir } = command.flags ? takeCwd(args) : { args };
    if (dir !== undefined) {
      process.chdir(dir);
      moved = true;
    }
    // --include and --exclude narrow every folder walk of the run (pick.js), and may repeat, so they come off here.
    if (!Object.hasOwn(command.flags ?? {}, '--include')) return await command.run(here, io);
    const { picking, takePicks } = await import('./pick.js');
    const { args: rest, include, exclude } = takePicks(here);
    return await picking({ include, exclude }, (line) => io.stderr(`portable-doc ${name}: ${line}\n`), () => command.run(rest, io));
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    io.stderr(`portable-doc ${name}: ${error.message}\n\n${command.usage}\n`);
    return 2;
  } finally {
    if (moved) process.chdir(home);
  }
}
