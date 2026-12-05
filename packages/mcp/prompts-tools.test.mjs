import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROMPTS, getPrompt } from './prompts.js';
import { loadTools } from './tools.js';

// Every MCP prompt names only tools and arguments that are in tools/, so a model that follows a
// prompt never calls a tool or an argument that is gone. The grammar the prompts follow, read from
// each numbered step line ("3. Call …") of a prompt's messages:
//   - a tool is its name in backticks, such as `stats`; backticks hold nothing else;
//   - an argument is written name: value after its tool, in the same step and before the next
//     tool, such as readability: true, format: "markdown" or key: its path;
//   - the value is a quoted string or one word, so diff: true: { … } reads diff alone;
//   - ( … ) and { … } are asides (an op, the shape of a reply, an example) and are not read;
//   - a name: before the step's first tool belongs to no tool and is not read;
//   - a tool whose name has an underscore, such as apply_ops, is always in backticks.

const DOC = '{"blocks":[]}';
const ARGS = { write_doc: { topic: 'A packing list' }, draft_from_markdown: { markdown: '# Plan\n\n- [ ] draft\n' }, fix_doc: { doc: DOC }, review_doc: { doc: DOC }, translate_doc: { doc: DOC, language: 'Norwegian' }, summarize_doc: { doc: DOC }, edit_section: { doc: DOC, section: '#install', request: 'Add a step for Windows' }, make_accessible: { doc: DOC }, reorganise_docs: { goal: 'One folder per topic', docs: 'notes/a.json, notes/b.json' }, release_notes: { audience: 'people who use the API', since: 'v2.3' }, fix_check: { docs: 'a.json' }, prepare_release: { docs: 'a.json', version: 'v2.4' } };
const STEP = /^\d+\. /;
const ARG = /(?<![\w.#/:-])([a-z][a-z0-9_]*): (?:"[^"]*"|[^\s,;]+)/g;
const SNAKE = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g;

/** `line` with its ( … ) and { … } asides, nested ones too, left out. */
function withoutAsides(line) {
  let out = line;
  let before;
  do {
    before = out;
    out = out.replace(/\([^(){}]*\)|\{[^(){}]*\}/g, ' ');
  } while (out !== before);
  return out;
}

/** What the steps of `text` name, in order: { tool } for a tool, { tool, arg } for its argument, { bare } for a snake_case word outside backticks. */
function mentions(text) {
  const found = [];
  for (const line of text.split('\n').filter((l) => STEP.test(l))) {
    let tool;
    withoutAsides(line).split(/`([^`]*)`/).forEach((part, i) => {
      if (i % 2 === 1) {
        tool = part;
        found.push({ tool });
        return;
      }
      for (const [bare] of part.matchAll(SNAKE)) found.push({ bare });
      if (tool !== undefined) for (const m of part.matchAll(ARG)) found.push({ tool, arg: m[1] });
    });
  }
  return found;
}

const textOf = (name) => getPrompt(name, ARGS[name]).messages.map((m) => m.content.text).join('\n');

/** Each wrong mention in the prompts, given `tools` as loadTools gives them: one line naming the prompt, the tool and the argument. */
function problems(tools) {
  const schemas = new Map(tools.map((t) => [t.name, t.schema.inputSchema]));
  const out = new Set();
  for (const { name } of PROMPTS) {
    for (const { tool, arg, bare } of mentions(textOf(name))) {
      if (bare !== undefined) {
        if (schemas.has(bare)) out.add(`${name} names the tool ${bare} outside backticks`);
      } else if (!schemas.has(tool)) out.add(`${name} names \`${tool}\`, no tool in tools/`);
      else if (arg !== undefined && !Object.hasOwn(schemas.get(tool).properties ?? {}, arg)) out.add(`${name} gives \`${tool}\` the argument ${arg}, not in its inputSchema`);
    }
  }
  return [...out];
}

const TOOLS = await loadTools();

test('the grammar reads tools in backticks, name: value after them, and skips asides and words before the first tool', () => {
  const text = 'Intro: `nope` is not a step.\n1. First: call `a` with x: true: { op: "y", z: 1 } (see: here) and w: "v w". Then `b`, apply_ops.\nnot: a step';
  assert.deepEqual(mentions(text), [{ tool: 'a' }, { tool: 'a', arg: 'x' }, { tool: 'a', arg: 'w' }, { tool: 'b' }, { bare: 'apply_ops' }]);
});

test('every prompt names only tools in tools/ and arguments in their inputSchema', () => {
  assert.deepEqual(problems(TOOLS), []);
});

test('no skip-pass: every prompt names a tool, and the arguments the prompts name are read', () => {
  for (const { name } of PROMPTS) assert.ok(mentions(textOf(name)).some((m) => m.tool && !m.arg), `${name} names a tool`);
  const read = new Set(PROMPTS.flatMap(({ name }) => mentions(textOf(name)).filter((m) => m.arg).map((m) => `${name} ${m.tool} ${m.arg}`)));
  for (const pair of ['write_doc render format', 'fix_doc find text', 'fix_doc apply_ops diff', 'review_doc stats readability', 'translate_doc strings action', 'translate_doc strings file', 'translate_doc section id', 'summarize_doc section id', 'edit_section section id', 'make_accessible lint fix', 'make_accessible get key', 'reorganise_docs move_section section', 'reorganise_docs split level', 'reorganise_docs links check', 'release_notes diff ignore_ids', 'release_notes outline anchors', 'fix_check check doc', 'fix_check explain errors', 'fix_check apply_ops ops', 'prepare_release check fix', 'prepare_release accessibility docs', 'prepare_release excerpt drafts', 'prepare_release report docs']) {
    assert.ok(read.has(pair), `reads ${pair}; read: ${[...read].join(', ')}`);
  }
});

test('renaming an argument or removing a tool fails, naming the prompt, the tool and the argument', () => {
  const renamed = TOOLS.map((t) => {
    if (t.name !== 'stats') return t;
    const properties = Object.fromEntries(Object.entries(t.schema.inputSchema.properties).map(([k, v]) => [k === 'readability' ? 'readable' : k, v]));
    return { ...t, schema: { ...t.schema, inputSchema: { ...t.schema.inputSchema, properties } } };
  });
  const found = problems(renamed);
  for (const prompt of ['review_doc', 'summarize_doc', 'make_accessible']) assert.ok(found.includes(`${prompt} gives \`stats\` the argument readability, not in its inputSchema`), `${prompt}: ${found.join('; ')}`);
  assert.ok(problems(TOOLS.filter((t) => t.name !== 'get')).includes('make_accessible names `get`, no tool in tools/'));
});
