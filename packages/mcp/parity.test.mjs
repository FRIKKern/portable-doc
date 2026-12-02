// SPDX-License-Identifier: Apache-2.0
// parity.json, held to the code: each CLI flag of a command with a matching MCP tool maps to that
// tool's argument, or to null with a reason. A flag with no row, a row whose flag the usage no
// longer names, or a mapped argument the tool's inputSchema lacks fails here, by name.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { loadTools } from './tools.js';

const table = JSON.parse(fs.readFileSync(new URL('./parity.json', import.meta.url), 'utf8'));
const COMMANDS = new URL('../cli/commands/', import.meta.url);
const commandFiles = new Set(fs.readdirSync(COMMANDS).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)));
const tools = await loadTools();
const properties = Object.fromEntries(tools.map((t) => [t.name, Object.keys(t.schema.inputSchema.properties)]));
const usages = {};
for (const name of Object.keys(table.commands)) if (commandFiles.has(name)) usages[name] = (await import(new URL(`${name}.js`, COMMANDS))).usage;

/**
 * The long flags a usage text names as its own: those in its synopsis (the lines before the first
 * blank one) and those an option line opens with (`  --json`, `  -o, --output <file>`). A flag only
 * named inside a sentence, such as another command's `render --heading-ids`, is not one.
 */
export function flagsOf(usage) {
  const [synopsis, ...rest] = usage.split(/\n\s*\n/);
  const flags = new Set(synopsis.match(/--[a-z][a-z0-9-]*/g) ?? []);
  for (const line of rest.join('\n').split('\n')) {
    const m = /^\s+(?:-[A-Za-z],\s*)?(--[a-z][a-z0-9-]*)/.exec(line);
    if (m) flags.add(m[1]);
  }
  return [...flags].sort();
}

/** Every way `t` disagrees with `usages` (command → usage text) and `props` (tool → argument names), as lines. */
export function problems(t, usages, props) {
  const out = [];
  for (const [command, { tool, flags }] of Object.entries(t.commands)) {
    if (usages[command] === undefined) { out.push(`${command}: no command packages/cli/commands/${command}.js with a usage`); continue; }
    if (props[tool] === undefined) { out.push(`${command}: no tool packages/mcp/tools/${tool}.js`); continue; }
    const named = flagsOf(usages[command]);
    if (!named.length) out.push(`${command}: its usage names no flag, so there is nothing to hold`);
    for (const flag of named) if (!Object.hasOwn(flags, flag)) out.push(`${command} ${flag}: no row; map it to an argument of ${tool}, or to null with a reason`);
    for (const [flag, row] of Object.entries(flags)) {
      if (!named.includes(flag)) out.push(`${command} ${flag}: the usage no longer names this flag; drop its row`);
      else if (row.arg === null) {
        if (!Object.hasOwn(t.reasons, row.reason)) out.push(`${command} ${flag}: null needs a reason, one of ${Object.keys(t.reasons).join(', ')}`);
      } else if (typeof row.arg !== 'string' || !props[tool].includes(row.arg)) out.push(`${command} ${flag}: ${tool} takes no argument ${JSON.stringify(row.arg)}`);
      else if (row.reason !== undefined) out.push(`${command} ${flag}: a mapped flag takes no reason`);
    }
  }
  return out;
}

test('every command with a tool of its name, and apply and import, is in the table, with that tool', () => {
  const paired = tools.map((t) => t.name).filter((name) => commandFiles.has(name));
  assert.ok(paired.length > 10, 'the tools and commands share names');
  for (const name of paired) assert.equal(table.commands[name]?.tool, name, `${name}: add it to parity.json`);
  assert.equal(table.commands.apply?.tool, 'apply_ops');
  assert.equal(table.commands.import?.tool, 'import_markdown');
});

test("each paired command's flags map to its tool's arguments, or to null with a reason", () => {
  assert.deepEqual(problems(table, usages, properties), []);
  const rows = Object.values(table.commands).flatMap((c) => Object.values(c.flags));
  assert.ok(rows.filter((r) => r.arg !== null).length > 20, 'the table maps flags, not only reasons');
});

test('the flags the tools lacked are mapped: find --regex and --type, outline --anchors, import --ids', () => {
  assert.equal(table.commands.find.flags['--regex'].arg, 'regex');
  assert.equal(table.commands.find.flags['--type'].arg, 'type');
  assert.equal(table.commands.outline.flags['--anchors'].arg, 'anchors');
  assert.equal(table.commands.import.flags['--ids'].arg, 'ids');
});

test('a removed argument, a flag with no row and a row for a gone flag each fail, by name', () => {
  const without = { ...properties, find: properties.find.filter((a) => a !== 'regex') };
  assert.deepEqual(problems(table, usages, without), ['find --regex: find takes no argument "regex"']);
  const less = structuredClone(table);
  delete less.commands.outline.flags['--anchors'];
  less.commands.outline.flags['--gone'] = { arg: null, reason: 'gap' };
  assert.deepEqual(problems(less, usages, properties), [
    'outline --anchors: no row; map it to an argument of outline, or to null with a reason',
    'outline --gone: the usage no longer names this flag; drop its row',
  ]);
  less.commands.outline.flags['--gone'] = { arg: null };
  assert.match(problems(less, { ...usages, outline: `${usages.outline}\n  --gone  a flag` }, properties).join('\n'), /outline --gone: null needs a reason/);
});

test('flagsOf reads a synopsis and option lines, not a flag named in a sentence', () => {
  const usage = 'Usage: x [--json] [-o out]\n       x --check\n\nText that says render --heading-ids.\n  -o, --output <file>  write there\n  --dry-run  print, as y --other does';
  assert.deepEqual(flagsOf(usage), ['--check', '--dry-run', '--json', '--output']);
});
