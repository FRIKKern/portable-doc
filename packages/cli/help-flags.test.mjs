// SPDX-License-Identifier: Apache-2.0
// Every command's --help names exactly the flags its parser takes, so the two cannot drift: a flag
// added to the parser and not the help is invisible, one left in the help after the parser dropped
// it is a usage error for whoever reads it. Each command file exports its parser table as `flags`.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILT_IN, loadCommands } from './registry.js';

const FLAG = /(?<![\w-])--?[a-zA-Z][a-zA-Z0-9-]*/g;
// The words before an option line's description: "--to <lang>", "-o, --output <file>", "--words N",
// "--skip, --ignore and --no-config"; each flag may be followed by its value's placeholder.
const LEAD = /^ {2}((?:--?[a-zA-Z][a-zA-Z0-9-]*(?:[ =](?:<[^>]+>|[A-Z]+\b|\[[^\]]+\]))?(?:, | and | or | \| ))*--?[a-zA-Z][a-zA-Z0-9-]*)/;
const PAIR = /^ {2}(-[a-zA-Z]), (--[a-z][a-z0-9-]*)/;

// Commands whose help may differ from their parser, each with why. None today; a new one needs
// its reason here, and the test fails once the help and parser agree again.
const EXCEPTIONS = {};

/**
 * The flags a usage text names: every flag on its Usage lines (the first line and the indented
 * lines under it), the leading flags of each option line ("  --flag ..."), and every flag in a
 * "<Word> options: ..." paragraph (convert's import and render options), up to its first sentence end.
 * The built-in --help and -h are answered before any command, so they are never a command's own.
 * Returns { named, pairs }: pairs maps each short flag an option line gives as "-o, --output" to its long form.
 */
export function helpFlags(usage) {
  const lines = usage.split('\n');
  const named = new Set();
  const pairs = new Map();
  const take = (text) => {
    for (const [flag] of text.matchAll(FLAG)) if (!BUILT_IN.usage.includes(flag)) named.add(flag);
  };
  for (let i = 0; i < lines.length && (i === 0 || /^\s+\S/.test(lines[i])); i++) take(lines[i]);
  for (let i = 0; i < lines.length; i++) {
    const lead = lines[i].match(LEAD);
    if (lead) take(lead[1]);
    const pair = lines[i].match(PAIR);
    if (pair) pairs.set(pair[1], pair[2]);
    if (/^[A-Z][a-z]* options: /.test(lines[i])) {
      for (; i < lines.length; i++) {
        const [sentence] = lines[i].split(/\.(?: |$)/);
        take(sentence);
        if (sentence !== lines[i]) break;
      }
    }
  }
  return { named, pairs };
}

/** What differs between a command's parser table and its usage, one plain line each; empty when they agree. */
export function flagDrift({ name, usage, flags }) {
  const parser = Object.keys(flags);
  const { named, pairs } = helpFlags(usage);
  const out = [];
  for (const flag of parser) if (!named.has(flag)) out.push(`${name}: the parser takes ${flag}, the usage never names it`);
  for (const flag of named) if (!parser.includes(flag)) out.push(`${name}: the usage names ${flag}, the parser does not take it`);
  for (const short of parser.filter((f) => !f.startsWith('--'))) {
    const longs = parser.filter((f) => f.startsWith('--') && flags[f] === flags[short]);
    if (longs.length && !longs.includes(pairs.get(short))) out.push(`${name}: ${short} is ${longs.join(' or ')}; its option line starts "${short}, ${longs[0]}"`);
  }
  for (const [short, long] of pairs) if (Object.hasOwn(flags, short) && Object.hasOwn(flags, long) && flags[short] !== flags[long]) out.push(`${name}: the usage pairs ${short} with ${long}, the parser gives them different options`);
  return out;
}

test('every command exports its parser table, and its usage names exactly the flags in it, short and long paired', async () => {
  const commands = [...(await loadCommands()).values()];
  assert.ok(commands.length >= 40, `only ${commands.length} commands loaded`);
  const problems = [];
  for (const c of commands) {
    assert.ok(c.flags !== null && typeof c.flags === 'object', `commands/${c.name}.js exports no flags table (export const flags = { ... }, the one it gives parseArgs)`);
    const drift = flagDrift(c);
    if (Object.hasOwn(EXCEPTIONS, c.name)) assert.ok(drift.length, `${c.name} is in EXCEPTIONS but its help and parser agree; drop it`);
    else for (const line of drift) problems.push(line);
  }
  assert.ok(commands.filter((c) => Object.keys(c.flags).length).length >= 40, 'too few commands with flags: is the table read at all?');
  assert.deepEqual(problems, []);
});

test('a parser flag with no help line fails naming the command and flag, as does a help line the parser lost', () => {
  const usage = 'Usage: portable-doc x [file] [--json]\n\nSays hi.\n  --json        print JSON\n  -o, --output <file>   write there\n      --wrapped not an option\nExit: 0.';
  const flags = { '--json': 'json', '--output': 'output=', '-o': 'output=' };
  assert.deepEqual(flagDrift({ name: 'x', usage, flags }), []);
  assert.deepEqual(flagDrift({ name: 'x', usage, flags: { ...flags, '--quiet': 'quiet' } }), ['x: the parser takes --quiet, the usage never names it']);
  assert.deepEqual(flagDrift({ name: 'x', usage, flags: { '--output': 'output=', '-o': 'output=' } }), ['x: the usage names --json, the parser does not take it']);
  assert.deepEqual(flagDrift({ name: 'x', usage: usage.replace('-o, --output <file>', '-o <file>   ') + '\n  --output <file>  same', flags }), ['x: -o is --output; its option line starts "-o, --output"']);
});

test('the flags named read the Usage lines, option lines and an options paragraph, not the prose', () => {
  const usage = 'Usage: portable-doc x <a> [--from f]\n       portable-doc x <b> --to <f>\n\nProse --not-this or -n.\n  --skip, --ignore and --max-words N  work as for check\nRender options: --width (text), --links and\n--images (markdown); each as render\'s --help says. Not --later.\n  -h      not this command\'s own';
  const { named, pairs } = helpFlags(usage);
  assert.deepEqual([...named].sort(), ['--from', '--ignore', '--images', '--links', '--max-words', '--skip', '--to', '--width']);
  assert.deepEqual([...pairs], []);
});
