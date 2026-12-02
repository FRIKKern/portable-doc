// SPDX-License-Identifier: Apache-2.0
// Every MCP tool describes every argument it takes, so an agent picks tools and arguments
// without guessing. For each file in tools/: the tool's description is at least one sentence;
// every inputSchema property has a description, nested properties of object arguments and of
// array items too; every enum value an argument allows is named in its description or the
// tool's; a list of values in an argument's description ("a, b or c") that names one enum value
// names no value the enum lacks; and the readme row names every argument in backticks (`key`,
// `key?` or `key: value`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadTools } from './tools.js';

const tools = await loadTools();

// Known exceptions, '<tool> <argument path>: <problem start>' → why; none today. Each one listed
// must still be needed.
const EXCEPTIONS = new Map();

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const names = (text, value) => new RegExp(`(?<![\\w-])${esc(String(value))}(?![\\w-])`).test(text);

// A value list in prose: "a, b or c", "a or b". Asides in (…) and shapes in { … } are left out.
const TOKEN = '[a-z][a-z0-9_-]*[a-z0-9]|[a-z]';
const LIST = new RegExp(`(?<![\\w./:#-])(?:${TOKEN})(?:, (?:${TOKEN}))*,? or (?:${TOKEN})(?![\\w/:-])`, 'g');
function lists(text) {
  let flat = text;
  for (let before = ''; before !== flat; ) [before, flat] = [flat, flat.replace(/\s*\([^()]*\)|\{[^{}]*\}/g, '')];
  return [...flat.matchAll(LIST)].map((m) => m[0].split(/,? or |, /));
}

/** Each argument as [path, schema]: the top-level ones, then the properties of objects and of array items inside them. */
function argsOf(properties, prefix = '') {
  const out = [];
  for (const [key, arg] of Object.entries(properties ?? {})) {
    const at = `${prefix}${key}`;
    out.push([at, arg]);
    out.push(...argsOf(arg?.properties, `${at}.`), ...argsOf(arg?.items?.properties, `${at}[].`));
  }
  return out;
}

/** What `tool` ({ name, readme, schema }) leaves undescribed, one line each, naming the tool and the argument. */
function problems({ name, readme, schema }) {
  const out = [];
  const tool = typeof schema.description === 'string' ? schema.description : '';
  if (!/^[A-Z][^]*?[a-z0-9)'"`][.!?](\s|$)/.test(tool)) out.push(`${name}: the tool description is not a sentence`);
  for (const [at, arg] of argsOf(schema.inputSchema.properties)) {
    const said = typeof arg?.description === 'string' ? arg.description.trim() : '';
    if (!said) {
      out.push(`${name} ${at}: no description`);
      continue;
    }
    const allowed = arg.enum ?? arg.items?.enum;
    if (!allowed) continue;
    for (const value of allowed) if (!names(said, value) && !names(tool, value)) out.push(`${name} ${at}: enum value ${JSON.stringify(value)} is named in neither its description nor the tool's`);
    for (const list of lists(said)) {
      if (!list.some((w) => allowed.includes(w))) continue;
      for (const w of list) if (!allowed.includes(w)) out.push(`${name} ${at}: its description names ${JSON.stringify(w)}, which the enum lacks`);
    }
  }
  for (const key of Object.keys(schema.inputSchema.properties)) if (!new RegExp(`\`${esc(key)}[\`?:]`).test(readme)) out.push(`${name} ${key}: the readme row does not name it`);
  return out;
}

const known = (line) => [...EXCEPTIONS.keys()].some((k) => line.startsWith(k));

test('every MCP tool describes each argument it takes and names every value its enums allow', () => {
  assert.ok(tools.length >= 30, `tools/ holds ${tools.length} tools; the check needs them to check`);
  const enums = tools.flatMap((t) => argsOf(t.schema.inputSchema.properties).filter(([, a]) => a?.enum ?? a?.items?.enum));
  assert.ok(enums.length >= 10, `only ${enums.length} enum arguments found; the enum checks would check nothing`);
  const found = tools.flatMap(problems);
  assert.deepEqual(found.filter((l) => !known(l)), [], 'describe each argument in its tool file (tools/<name>.js)');
  const stale = [...EXCEPTIONS.keys()].filter((k) => !found.some((l) => l.startsWith(k)));
  assert.deepEqual(stale, [], 'exceptions no tool needs any more: take them out');
});

test('a missing description, an unnamed enum value and a value the enum lacks fail, naming the tool and argument', () => {
  const render = tools.find((t) => t.name === 'render');
  const lint = tools.find((t) => t.name === 'lint');
  assert.ok(render && lint, 'render and lint are tools');
  const copy = (t) => ({ ...t, schema: structuredClone(t.schema) });

  const bare = copy(render);
  delete bare.schema.inputSchema.properties.width.description;
  assert.deepEqual(problems(bare), ['render width: no description']);

  const more = copy(render);
  more.schema.inputSchema.properties.callouts.enum.push('quarto');
  assert.deepEqual(problems(more), ['render callouts: enum value "quarto" is named in neither its description nor the tool\'s']);

  const fewer = copy(render);
  fewer.schema.inputSchema.properties.callouts.description += '; or one of github, sphinx or mkdocs';
  assert.deepEqual(problems(fewer), ['render callouts: its description names "sphinx", which the enum lacks']);

  const nested = copy(render);
  nested.schema.inputSchema.properties.extra = { type: 'object', description: 'an extra', properties: { inner: { type: 'string' } } };
  assert.deepEqual(problems(nested), ['render extra.inner: no description', 'render extra: the readme row does not name it']);

  const items = copy(lint);
  const ignore = items.schema.inputSchema.properties.ignore;
  ignore.items = { ...ignore.items, enum: [...ignore.items.enum, 'spelling'] }; // only shares the array
  assert.deepEqual(problems(items), ['lint ignore: enum value "spelling" is named in neither its description nor the tool\'s']);

  const terse = copy(render);
  terse.schema.description = 'render';
  assert.deepEqual(problems(terse), ['render: the tool description is not a sentence']);
});
