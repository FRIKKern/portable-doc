// SPDX-License-Identifier: Apache-2.0
// Every MCP tool describes every argument it takes. Agents pick a tool and its arguments from the
// schema alone, so for each file in tools/: the tool's description is at least one sentence; every
// inputSchema property has a description, nested properties of object arguments and of array
// items too; every enum value of an argument is named in that argument's description or the
// tool's; a list of values in an enum argument's description names no value the enum lacks; and
// the tool's readme row (the README table) names every argument in backticks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadTools } from './tools.js';

// Known gaps, 'tool argument' → why it is allowed. Each must still be a gap, or it is stale.
const EXCEPTIONS = {
  // budget landed without its readme row so the README table stayed as it was; a change of its own names it there
  // (the readme row, then node packages/mcp/readme.mjs) and drops this line.
  'stats budget': 'the readme row and the README table name budget in a change of their own',
};

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whether `text` names `value` as a word of its own (slack is not named by slack-blocks). */
export const names = (text, value) => new RegExp(`(^|[^\\w-])${esc(String(value))}($|[^\\w-])`).test(text ?? '');

/** Every property of an inputSchema as [path, schema], nested object and array-item properties too. */
export function properties(props, at = '') {
  const out = [];
  for (const [key, prop] of Object.entries(props ?? {})) {
    const path = at ? `${at}.${key}` : key;
    out.push([path, prop]);
    out.push(...properties(prop.properties, path));
    out.push(...properties(prop.items?.properties, `${path}[]`));
    for (const alt of [...(prop.anyOf ?? []), ...(prop.oneOf ?? [])]) out.push(...properties(alt.properties, path), ...properties(alt.items?.properties, `${path}[]`));
  }
  return out;
}

/** The one-word items of each value list in `text`, such as [html, markdown, text] in "html, markdown or text: …". Parentheses, true, false and numbers are left out. */
export function valueLists(text) {
  return (text ?? '')
    .replace(/\([^)]*\)/g, ' ')
    .split(/[;:.{}]/)
    .map((part) => part.split(/,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+/).map((item) => item.trim().replace(/^['"`]|['"`]$/g, '')))
    .map((items) => items.filter((item) => /^[\w-]+$/.test(item) && !/^(true|false|null|\d+)$/.test(item)));
}

/** What is wrong with how `tool` ({ name, readme, schema }) describes itself: one line per gap, each naming the tool and the argument. */
export function gaps(tool) {
  const out = [];
  const about = tool.schema.description ?? '';
  if (!/^[A-Z][^]*?[.!?](\s|$)/.test(about)) out.push(`${tool.name}: its description is not a sentence`);
  const top = tool.schema.inputSchema?.properties ?? {};
  for (const [path, prop] of properties(top)) {
    if (typeof prop.description !== 'string' || !prop.description.trim()) out.push(`${tool.name} ${path}: no description`);
    const values = prop.enum ?? prop.items?.enum;
    if (!values) continue;
    for (const value of values) if (!names(prop.description, value) && !names(about, value)) out.push(`${tool.name} ${path}: enum value ${value} is named in no description`);
    const allowed = values.map(String);
    for (const list of valueLists(prop.description)) {
      if (!list.some((item) => allowed.includes(item))) continue;
      for (const item of list) if (!allowed.includes(item)) out.push(`${tool.name} ${path}: the description names ${item}, which the enum lacks`);
    }
  }
  for (const key of Object.keys(top)) if (!new RegExp(`\`${esc(key)}[\`?:\\s]`).test(tool.readme)) out.push(`${tool.name} ${key}: its readme row does not name it`);
  return out;
}

const TOOLS = await loadTools();

test('every MCP tool describes each argument and names every enum value its schema allows', () => {
  assert.ok(TOOLS.length > 0, 'no tool files loaded');
  const found = TOOLS.flatMap(gaps);
  const unexcused = found.filter((line) => !Object.keys(EXCEPTIONS).some((key) => line.startsWith(`${key}:`)));
  assert.deepEqual(unexcused, [], 'describe each argument in tools/<name>.js, or list it in EXCEPTIONS with why');
  for (const key of Object.keys(EXCEPTIONS)) assert.ok(found.some((line) => line.startsWith(`${key}:`)), `EXCEPTIONS ${key} is stale: the tool describes it now`);
});

const tool = (inputSchema, extra = {}) => ({ name: 'demo', readme: '| `demo` | `doc`, optional `format` (`html` or `text`) |', schema: { description: 'Render a demo doc.', inputSchema }, ...extra });
const format = { type: 'string', enum: ['html', 'text'], description: 'html or text' };

test('a demo tool that describes everything has no gaps', () => {
  assert.deepEqual(gaps(tool({ type: 'object', properties: { doc: { type: 'object', description: 'the doc' }, format } })), []);
});

test('each gap names the tool and the argument', () => {
  assert.deepEqual(gaps(tool({ properties: { doc: { type: 'object' }, format } })), ['demo doc: no description']);
  assert.deepEqual(gaps(tool({ properties: { doc: { type: 'object', description: 'the doc' }, format: { ...format, enum: ['html', 'text', 'pdf'] } } })), ['demo format: enum value pdf is named in no description']);
  assert.deepEqual(gaps(tool({ properties: { doc: { type: 'object', description: 'the doc' }, format: { ...format, description: 'html, text or pdf' } } })), ['demo format: the description names pdf, which the enum lacks']);
  const nested = { type: 'object', description: 'limits', properties: { words: { type: 'integer' } } };
  assert.deepEqual(gaps(tool({ properties: { doc: { type: 'object', description: 'the doc' }, format, budget: nested } })), ['demo budget.words: no description', 'demo budget: its readme row does not name it']);
  const items = { type: 'array', description: 'the errors', items: { type: 'object', properties: { code: { type: 'string', enum: ['zebra'] } } } };
  assert.deepEqual(gaps(tool({ properties: { format, errors: items } }, { readme: '| `demo` | `format`, `errors` |' })), ['demo errors[].code: no description', 'demo errors[].code: enum value zebra is named in no description']);
  assert.deepEqual(gaps({ ...tool({ properties: {} }), schema: { description: 'renders', inputSchema: { properties: {} } } }), ['demo: its description is not a sentence']);
});

test('an enum value is named as a word of its own, in the tool description too', () => {
  assert.equal(names('slack-blocks or discord', 'slack'), false);
  assert.equal(names('slack, slack-blocks or discord', 'slack'), true);
  assert.deepEqual(gaps(tool({ properties: { doc: { type: 'object', description: 'the doc' }, format: { ...format, description: 'the format' } } }, { schema: { description: 'Render a demo doc as html or text.', inputSchema: { properties: { doc: { type: 'object', description: 'the doc' }, format: { ...format, description: 'the format' } } } } })), []);
});
