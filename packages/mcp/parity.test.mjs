// SPDX-License-Identifier: Apache-2.0
// parity.json maps each flag of each CLI command that has a matching MCP tool to the tool's
// argument, to { tool, argument } when another tool takes it, or to none with a reason. This
// holds it to the commands' usage texts and the tools' schemas, so a new flag, a renamed
// argument or a removed flag turns it red until a row says so. Its config rows map a portable-doc.json
// key the command reads to the tool argument that takes it, held to the tool schemas too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { TOOLS } from './tools.js';

const TABLE = JSON.parse(fs.readFileSync(new URL('./parity.json', import.meta.url), 'utf8'));
const COMMANDS = new URL('../cli/commands/', import.meta.url);

const FLAG = /(?<![\w-])--?[a-z][a-z0-9-]*/g;

/** The flags a usage text names: those in its synopsis (up to the first blank line) and at the start of each option line. */
export function flagsOf(usage) {
  const [synopsis, ...rest] = usage.split(/\n[ \t]*\n/);
  const out = new Set(synopsis.match(FLAG) ?? []);
  for (const line of rest.join('\n').split('\n')) {
    const lead = /^\s+(-[^\s,]+(?:,\s*-[^\s,]+)*)/.exec(line);
    if (lead) for (const flag of lead[1].match(FLAG) ?? []) out.add(flag);
  }
  return [...out].sort();
}

/** What is wrong with `table` against `usages` ({ command: usage text }) and `schemas` ({ tool: inputSchema }): one line each. */
export function problems(table, usages, schemas) {
  const out = [];
  for (const [command, row] of Object.entries(table.commands)) {
    if (!Object.hasOwn(usages, command)) {
      out.push(`${command}: no such command`);
      continue;
    }
    const schema = schemas[row.tool];
    if (!schema) {
      out.push(`${command}: no tool ${row.tool}`);
      continue;
    }
    const flags = flagsOf(usages[command]);
    for (const flag of flags) if (!Object.hasOwn(row.flags, flag)) out.push(`${command} ${flag}: no row`);
    for (const [flag, to] of Object.entries(row.flags)) {
      if (!flags.includes(flag)) out.push(`${command} ${flag}: the usage text names no such flag`);
      else if (typeof to === 'string') {
        if (!Object.hasOwn(schema.properties ?? {}, to)) out.push(`${command} ${flag}: ${row.tool} takes no argument ${to}`);
      } else if (typeof to?.argument === 'string') {
        if (!Object.hasOwn(schemas[to.tool]?.properties ?? {}, to.argument)) out.push(`${command} ${flag}: ${to.tool} takes no argument ${to.argument}`);
      } else if (!Object.hasOwn(table.reasons, to?.none)) out.push(`${command} ${flag}: neither an argument nor { none: <one of ${Object.keys(table.reasons).join(', ')}> }`);
    }
  }
  for (const [command, keys] of Object.entries(table.config ?? {})) {
    if (command === 'about') continue;
    const tool = table.commands[command]?.tool;
    if (!tool) out.push(`config ${command}: no command row`);
    else for (const [key, to] of Object.entries(keys)) if (!Object.hasOwn(schemas[tool]?.properties ?? {}, to)) out.push(`config ${command} ${key}: ${tool} takes no argument ${to}`);
  }
  return out;
}

const names = fs.readdirSync(COMMANDS).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -'.js'.length));
const usages = {};
for (const command of Object.keys(TABLE.commands).filter((c) => names.includes(c))) usages[command] = (await import(new URL(`${command}.js`, COMMANDS))).usage;
const schemas = Object.fromEntries(TOOLS.map((t) => [t.name, t.inputSchema]));

test('parity.json covers every flag of every paired command, and each mapped argument is in its tool schema', () => {
  assert.ok(Object.keys(TABLE.commands).length > 0);
  assert.deepEqual(problems(TABLE, usages, schemas), []);
});

test('every command with a tool of its name is in parity.json, paired with that tool', () => {
  for (const name of names.filter((n) => Object.hasOwn(schemas, n))) assert.equal(TABLE.commands[name]?.tool, name, `${name} has a tool of its name but no row in parity.json`);
});

test('a flag with no row, a mapped argument the schema lacks (its own tool or another), a row for a gone flag and an unknown reason each fail', () => {
  const table = { reasons: { file: 'files' }, commands: { find: { tool: 'find', flags: { '--type': 'type', '--json': { none: 'file' } } } } };
  const usage = 'Usage: portable-doc find <words> [--type <type>] [--json]\n\n  --type   only this type\n  --json   print JSON';
  const schema = { find: { properties: { doc: {}, type: {} } } };
  assert.deepEqual(problems(table, { find: usage }, schema), []);
  assert.deepEqual(problems(table, { find: `${usage}\n  --files  one line a file` }, schema), ['find --files: no row']);
  assert.deepEqual(problems(table, { find: usage }, { find: { properties: { doc: {} } } }), ['find --type: find takes no argument type']);
  assert.deepEqual(problems(table, { find: 'Usage: portable-doc find <words> [--json]\n\n  --json   print JSON' }, schema), ['find --type: the usage text names no such flag']);
  const why = { ...table, commands: { find: { tool: 'find', flags: { '--type': 'type', '--json': { none: 'shrug' } } } } };
  assert.match(problems(why, { find: usage }, schema)[0], /^find --json: neither an argument nor/);
  const other = { ...table, commands: { find: { tool: 'find', flags: { '--type': 'type', '--json': { tool: 'search', argument: 'format' } } } } };
  assert.deepEqual(problems(other, { find: usage }, { ...schema, search: { properties: { format: {} } } }), []);
  assert.deepEqual(problems(other, { find: usage }, { ...schema, search: { properties: {} } }), ['find --json: search takes no argument format']);
  assert.deepEqual(problems(other, { find: usage }, schema), ['find --json: search takes no argument format']);
  const config = (keys) => ({ ...table, config: { about: 'keys', ...keys } });
  assert.deepEqual(problems(config({ find: { type: 'type' } }), { find: usage }, schema), []);
  assert.deepEqual(problems(config({ find: { budget: 'budget' } }), { find: usage }, schema), ['config find budget: find takes no argument budget']);
  assert.deepEqual(problems(config({ lost: { budget: 'budget' } }), { find: usage }, schema), ['config lost: no command row']);
  assert.deepEqual(flagsOf('Usage: x [-o out] [--a | --b-c]\n\nWords about --not-this.\n  -o, --output <f>  out\n  --d N    d'), ['--a', '--b-c', '--d', '--output', '-o']);
});
