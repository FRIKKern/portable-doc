// Every MCP tool refuses a bad doc plainly. For each file in tools/ and each argument its schema
// says takes a doc, a list of docs or a list of { name, doc }, the call through tools/call gets a
// string, a number, an object without blocks, a doc over the 16 MiB a message carries, a doc
// nested just past MAX_VALUE_DEPTH and 100,000 deep, and a list of 200,000 empty objects. Each
// is an InvalidParams McpError with a one-line message and no stack, within a second of CPU, and
// its data.code says why: not_a_doc and too_deep are the reasons validate gives the same doc.
// validate and explain, which take any JSON value as their doc, answer with their reply instead,
// but for the call over the JSON value count; validate's reply then names that reason. The doc
// arguments found are pinned by name. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODES, MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_MESSAGE_BYTES } from './stdio.js';
import { VALIDATE_DOC } from './tool-kit.js';
import { TOOLS, callTool } from './tools.js';

const heading = (id, value) => ({ id, type: 'heading', level: 2, content: [{ type: 'text', value }] });
const DOC = { title: 'Harbour', blocks: [heading('start', 'Before you start'), { id: 'intro', type: 'paragraph', content: [{ type: 'text', value: 'Pack water.' }] }] };
const named = (count) => Array.from({ length: count }, (_, i) => ({ name: `${String.fromCharCode(97 + i)}.json`, doc: DOC }));

// What a tool needs beside its doc to reach the doc check; a tool that needs only doc has no row.
const BASE = {
  apply_ops: { doc: DOC, ops: [] },
  badge: { docs: named(1), metric: 'problems' },
  cite: { docs: named(1) },
  concat: { docs: [DOC, DOC] },
  diff: { a: DOC, b: DOC },
  digest: { docs: named(1), since: '2026-11-01', base_url: 'https://example.com/' },
  explain: { errors: [{ code: 'not_a_doc', path: '' }] },
  feed: { docs: named(1), base_url: 'https://example.com/' },
  find: { doc: DOC, text: 'water' },
  get: { doc: DOC, key: 'start' },
  graph: { docs: named(2) },
  links: { doc: DOC },
  lint: { doc: DOC },
  move_section: { docs: named(2), from: 'a.json', section: 'start', to: 'b.json' },
  relink: { doc: DOC, from: 'https://a.example/', to: 'https://b.example/' },
  rename_doc: { docs: named(2), from: 'a.json', to: 'c.json' },
  replace: { doc: DOC, old: 'water', new: 'juice' },
  search: { docs: named(1), query: 'water' },
  which: { docs: named(1), words: 'start' },
  section: { doc: DOC, id: 'start' },
  strings: { action: 'export', doc: DOC, to: 'nb' },
  table: { doc: DOC, table: 'start', op: 'transpose' },
};
// What an argument needs beside it, and which keys of the base it drops.
const WITH = { 'links.docs': { check: true, doc: undefined }, 'lint.docs': { doc: undefined }, 'relink.docs': { doc: undefined } };

const isDoc = (prop) => Array.isArray(prop?.type) && prop.type.includes('object') && prop.type.includes('array');

function nest(levels) {
  let value = [];
  for (let i = 0; i < levels; i++) value = [value];
  return value;
}

const BAD = {
  'a string': 'harbour',
  'a number': 42,
  'an object without blocks': { title: 'Harbour' },
  'a doc over the byte limit': { blocks: [{ id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'x'.repeat(MAX_MESSAGE_BYTES) }] }] },
  'a doc nested just past MAX_VALUE_DEPTH': { blocks: nest(MAX_VALUE_DEPTH) },
  'a doc nested 100,000 deep': { blocks: nest(100_000) },
  'an array of 200,000 empty objects': Array.from({ length: 200_000 }, () => ({})),
};
// The code each refusal above carries; the validate reason codes among them are what validate says.
const WHY = {
  'a string': 'not_a_doc',
  'a number': 'not_a_doc',
  'an object without blocks': 'not_a_doc',
  'a doc over the byte limit': 'too_large',
  'a doc nested just past MAX_VALUE_DEPTH': 'too_deep',
  'a doc nested 100,000 deep': 'too_deep',
  'an array of 200,000 empty objects': 'too_large',
};

/** Each argument of each tool that takes a doc: { tool, key, any, place(bad) → the call's arguments }. */
function docArguments() {
  const found = [];
  for (const tool of TOOLS) {
    const { properties, required } = tool.inputSchema;
    const base = BASE[tool.name] ?? (required.includes('doc') ? { doc: DOC } : {});
    for (const [key, prop] of Object.entries(properties)) {
      const own = (value) => {
        const args = { ...base, ...WITH[`${tool.name}.${key}`], [key]: value };
        for (const name of Object.keys(args)) if (args[name] === undefined) delete args[name];
        return args;
      };
      const list = base[key] ?? [DOC];
      const entries = base[key] ?? named(1);
      if (prop === VALIDATE_DOC || isDoc(prop)) found.push({ tool, key, any: prop === VALIDATE_DOC, place: (bad) => own(bad) });
      else if (prop.type === 'array' && isDoc(prop.items)) found.push({ tool, key: `${key}[0]`, place: (bad) => own(list.map((doc, i) => (i ? doc : bad))) });
      else if (prop.type === 'array' && isDoc(prop.items?.properties?.doc)) found.push({ tool, key: `${key}[0].doc`, place: (bad) => own(entries.map((entry, i) => (i ? entry : { ...entry, doc: bad }))) });
    }
  }
  return found;
}

const ARGUMENTS = docArguments();

// Every doc argument the schemas held when this list was last written, tool.key in TOOLS order. A tool or
// argument dropped, renamed or no longer typed as a doc fails here by name, not by a count that still fits.
const EXPECTED = `
  validate.doc lint.doc lint.docs[0].doc explain.doc apply_ops.doc ids.doc render.doc diff.a diff.b outline.doc
  outline.docs[0].doc upgrade.doc find.doc section.doc get.doc links.doc links.docs[0].doc stats.doc stats.docs[0].doc
  concat.docs[0] images.doc images.docs[0].doc toc.doc relink.doc relink.docs[0].doc split.doc search.docs[0].doc
  index.docs[0].doc strings.doc graph.docs[0].doc rename_doc.docs[0].doc move_section.docs[0].doc new.like
  set_doc.doc check.doc check.before words.doc words.docs[0].doc terms.docs[0].doc cite.docs[0].doc
  cite.references excerpt.doc excerpt.docs[0].doc feed.docs[0].doc tasks.doc tasks.docs[0].doc cards.docs[0].doc
  digest.docs[0].doc tree.doc replace.doc book.docs[0].doc format.doc format.docs[0].doc anchors.doc anchors.before
  report.docs[0].doc inventory.docs[0].doc badge.docs[0].doc table.doc tags.docs[0].doc related.docs[0].doc
  suggest.docs[0].doc approvals.docs[0].doc which.docs[0].doc accessibility.docs[0].doc assets.doc redact.doc
  bundle.doc duplicates.docs[0].doc translations.docs[0].doc
`.trim().split(/\s+/);
// validate and explain take any JSON value as their doc. Each answers every bad doc here with its reply,
// past MAX_VALUE_DEPTH too (validate says too_deep; explain only names blocks with it), except one over
// the JSON value count every call is held to.
const ANSWERED_BY_ANY = new Set(Object.keys(BAD).filter((what) => what !== 'an array of 200,000 empty objects'));

test('every bad doc has the code its refusal carries', () => {
  assert.deepEqual(Object.keys(WHY), Object.keys(BAD));
  assert.ok(['not_a_doc', 'too_deep'].every((code) => CODES.includes(code) && Object.values(WHY).includes(code)));
});

test('every tool that takes a doc is found, and each takes its base call', async () => {
  assert.deepEqual(ARGUMENTS.map(({ tool, key }) => `${tool.name}.${key}`), EXPECTED, 'the doc arguments differ from EXPECTED in tools-bad-docs.test.mjs');
  assert.equal(ARGUMENTS.length, 70);
  assert.deepEqual(ARGUMENTS.filter((a) => a.any).map(({ tool, key }) => `${tool.name}.${key}`), ['validate.doc', 'explain.doc']);
  for (const { tool, key, place } of ARGUMENTS) {
    const args = place(DOC);
    const missing = tool.inputSchema.required.filter((name) => !Object.hasOwn(args, name));
    assert.deepEqual(missing, [], `${tool.name}.${key}: the call lacks ${missing.join(', ')}; add a row to BASE in tools-bad-docs.test.mjs`);
  }
});

for (const [what, bad] of Object.entries(BAD)) {
  test(`every tool refuses ${what} with a plain InvalidParams ${WHY[what]} within a second`, async () => {
    for (const { tool, key, any, place } of ARGUMENTS) {
      const where = `${tool.name}.${key} given ${what}`;
      // The handler runs before callTool's promise is made, so underBudget measures all of its work.
      const outcome = await underBudget(1000, () => callTool({}, tool.name, place(bad)).then((reply) => ({ reply }), (error) => ({ error })));
      if (any && ANSWERED_BY_ANY.has(what)) {
        assert.ok(outcome.reply, `${where}: refused (${outcome.error?.data?.code}) instead of answering: ${outcome.error?.message}`);
        assert.equal(outcome.reply.isError, undefined, `${where}: a tool error, not the tool's reply: ${outcome.reply.content[0].text}`);
        if (tool.name === 'validate' && CODES.includes(WHY[what])) assert.ok(outcome.reply.structuredContent.errors.some((e) => e.code === WHY[what]), `${where}: validate does not say ${WHY[what]}`);
        continue;
      }
      const { error } = outcome;
      assert.ok(error, `${where}: answered instead of refusing: ${outcome.reply?.content[0].text.slice(0, 200)}`);
      assert.ok(error instanceof McpError, `${where}: a raw ${error?.constructor?.name}: ${error?.message}`);
      assert.equal(error.code, ErrorCode.InvalidParams, `${where}: code ${error.code}: ${error.message}`);
      assert.equal(error.data?.code, WHY[what], `${where}: data.code ${error.data?.code}: ${error.message}`);
      assert.doesNotMatch(error.message, /\n/, `${where}: the message is more than one line: ${error.message}`);
      assert.ok(error.message.length < 400, `${where}: the message is ${error.message.length} characters`);
    }
  });
}
