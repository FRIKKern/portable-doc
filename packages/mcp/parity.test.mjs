// SPDX-License-Identifier: Apache-2.0
// parity.json maps each flag of each CLI command that has a matching MCP tool to the tool's
// argument ({ tool, arg } when another tool's argument does it), or to none with a reason. This holds it to the commands' usage texts and the tools'
// schemas, so a new flag, a renamed argument or a removed flag turns it red until a row says so.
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
      } else if (typeof to?.tool === 'string') {
        if (!Object.hasOwn(schemas[to.tool]?.properties ?? {}, to.arg)) out.push(`${command} ${flag}: ${to.tool} takes no argument ${to.arg}`);
      } else if (!Object.hasOwn(table.reasons, to?.none)) out.push(`${command} ${flag}: neither an argument nor { none: <one of ${Object.keys(table.reasons).join(', ')}> }`);
    }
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

test('import --whole-page maps to the import_html argument whole_page', () => {
  assert.deepEqual(TABLE.commands.import.flags['--whole-page'], { tool: 'import_html', arg: 'whole_page' });
});

test('every command with a tool of its name is in parity.json, paired with that tool', () => {
  for (const name of names.filter((n) => Object.hasOwn(schemas, n))) assert.equal(TABLE.commands[name]?.tool, name, `${name} has a tool of its name but no row in parity.json`);
});

test('a flag with no row, a mapped argument the schema lacks, a row for a gone flag and an unknown reason each fail', () => {
  const table = { reasons: { file: 'files' }, commands: { find: { tool: 'find', flags: { '--type': 'type', '--json': { none: 'file' } } } } };
  const usage = 'Usage: portable-doc find <words> [--type <type>] [--json]\n\n  --type   only this type\n  --json   print JSON';
  const schema = { find: { properties: { doc: {}, type: {} } } };
  assert.deepEqual(problems(table, { find: usage }, schema), []);
  assert.deepEqual(problems(table, { find: `${usage}\n  --files  one line a file` }, schema), ['find --files: no row']);
  assert.deepEqual(problems(table, { find: usage }, { find: { properties: { doc: {} } } }), ['find --type: find takes no argument type']);
  assert.deepEqual(problems(table, { find: 'Usage: portable-doc find <words> [--json]\n\n  --json   print JSON' }, schema), ['find --type: the usage text names no such flag']);
  const why = { ...table, commands: { find: { tool: 'find', flags: { '--type': 'type', '--json': { none: 'shrug' } } } } };
  assert.match(problems(why, { find: usage }, schema)[0], /^find --json: neither an argument nor/);
  const other = { ...table, commands: { find: { tool: 'find', flags: { '--type': { tool: 'search', arg: 'type' }, '--json': { none: 'file' } } } } };
  assert.deepEqual(problems(other, { find: usage }, { ...schema, search: { properties: { type: {} } } }), []);
  assert.deepEqual(problems(other, { find: usage }, { ...schema, search: { properties: {} } }), ['find --type: search takes no argument type']);
  assert.deepEqual(problems(other, { find: usage }, schema), ['find --type: search takes no argument type']);
  assert.deepEqual(flagsOf('Usage: x [-o out] [--a | --b-c]\n\nWords about --not-this.\n  -o, --output <f>  out\n  --d N    d'), ['--a', '--b-c', '--d', '--output', '-o']);
});
