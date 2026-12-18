// SPDX-License-Identifier: Apache-2.0
// Journey F03 without Elixir: a broken doc is refused with the same reason by @portable-doc/validate
// and by the MCP server over SDK stdio. Every broken fixture, Barkpark's synced value-depth cases and
// a doc past MAX_ERRORS go through the validate tool, and every doc among them through check, render
// and apply_ops too: each gives the validator's own errors, codes, paths and messages, in its order.
// The fixtures' codes and paths are the ones Barkpark's Elixir validator gave in the signed-off replay
// (docs/journeys/verify.mjs), so the reason table in JOURNEYS.md is held to the fixtures it counted.
// Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { CODES, MAX_ERRORS, MAX_VALUE_DEPTH, validate, walkDepth } from '@portable-doc/validate';
import { REQUEST } from './test/request.mjs';

const BIN = fileURLToPath(new URL('bin/portable-doc-mcp.mjs', import.meta.url));
const root = new URL('../../', import.meta.url);
const read = (file) => JSON.parse(fs.readFileSync(new URL(file, root), 'utf8'));
const jsonIn = (dir) => fs.readdirSync(new URL(dir, root)).filter((f) => f.endsWith('.json')).sort().map((f) => `${dir}${f}`);
const codePaths = (errors) => errors.map(({ code, path }) => ({ code, path }));

const broken = jsonIn('fixtures/broken/').map((file) => ({ file, ...read(file) }));
const depth = read('goldens/limits/value-too-deep.json');
const valid = [
  ...jsonIn('fixtures/valid/').map((file) => ({ file, doc: read(file) })),
  ...jsonIn('goldens/blocks/').map((file) => ({ file, doc: { blocks: [read(file).input] } })),
  { file: 'goldens/nested-list-carriers.json', doc: read('goldens/nested-list-carriers.json') },
  ...jsonIn('goldens/ops/').flatMap((file) => ['before', 'after'].map((key) => ({ file: `${file} ${key}`, doc: read(file)[key] }))),
];
// More errors than one result lists: each block an unknown type.
const MANY = { blocks: Array.from({ length: MAX_ERRORS + 250 }, (_, i) => ({ id: `b${i}`, type: 'no-such-type' })) };
// Every case a refusal is held on: the fixtures, the value-depth cases past the limit and MANY.
const refused = [
  ...broken.map(({ file, doc, expect }) => ({ name: file, doc, expect })),
  ...depth.cases.filter((c) => c.expect.length).map(({ name, doc, expect }) => ({ name: `value-too-deep: ${name}`, doc, expect })),
  { name: `${MAX_ERRORS + 250} unknown block types`, doc: MANY, expect: codePaths(validate(MANY).errors) },
];
// A doc nested past MAX_VALUE_DEPTH is refused by the argument limit before any tool but validate reads it.
const reachesTools = ({ doc }) => walkDepth(doc) <= MAX_VALUE_DEPTH;
const isDoc = (doc) => Array.isArray(doc) || (doc !== null && typeof doc === 'object' && Array.isArray(doc.blocks));

/** The reason table in JOURNEYS.md: { code: [js, elixir, mcp] }. */
function reasonTable() {
  const text = fs.readFileSync(new URL('JOURNEYS.md', root), 'utf8');
  const section = text.split('\n### Reason table\n')[1]?.split('\n### ')[0] ?? '';
  const rows = [...section.matchAll(/^\| `([a-z_]+)` \| (\d+) \| (\d+) \| (\d+) \|$/gm)];
  return Object.fromEntries(rows.map((m) => [m[1], m.slice(2, 5).map(Number)]));
}

describe('F03 over SDK stdio', () => {
  let client;
  before(async () => {
    client = new Client({ name: 'f03', version: '0.0.0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN], stderr: 'pipe' }), REQUEST);
  });
  after(() => client?.close());

  /** structuredContent, which must equal the JSON in content; a raised error as { refused }. */
  async function call(name, args) {
    let reply;
    try {
      reply = await client.callTool({ name, arguments: args }, undefined, REQUEST);
    } catch (error) {
      assert.ok(error instanceof McpError, `${name}: ${error}`);
      return { refused: error };
    }
    assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent, `${name}: content and structuredContent differ`);
    return { reply: reply.structuredContent, isError: reply.isError === true };
  }

  test('the cases are all there: each fixture, each value-depth case and each code', () => {
    assert.equal(broken.length, 34, 'the signed-off replay refused 34 broken fixtures');
    assert.ok(broken.every((f) => f.expect.length > 0), 'a broken fixture expects no error');
    // ADR 0014's approved split takes goldens/blocks from 80 goldens to the 46 of the public core and its
    // packs. The replay's other 40 controls (11 valid fixtures, the nested list, 14 ops before and after) stay.
    const goldens = jsonIn('goldens/blocks/').length;
    assert.ok([80, 46].includes(goldens), `${goldens} goldens: the replay counted 80, ADR 0014's core and packs 46`);
    assert.equal(valid.length, 40 + goldens, `the signed-off replay accepted 40 controls and ${goldens} block inputs`);
    assert.equal(depth.maxValueDepth, MAX_VALUE_DEPTH);
    assert.ok(depth.cases.some((c) => c.expect.length === 0) && depth.cases.some((c) => c.expect.length > 0), 'a value-depth case at the limit and one past it');
    assert.deepEqual([...new Set(refused.flatMap((c) => c.expect.map((e) => e.code)))].sort(), [...CODES].sort());
    assert.ok(refused.some((c) => !isDoc(c.doc)) && refused.some((c) => isDoc(c.doc)), 'cases that are docs and cases that are not');
  });

  test('validate: the reply is the JS result whole, and its codes and paths are the expected ones', async () => {
    for (const { name, doc, expect } of refused) {
      const js = validate(doc);
      const { reply } = await call('validate', { doc });
      assert.deepEqual(reply, js, name);
      assert.equal(js.ok, false, name);
      assert.deepEqual(codePaths(js.errors), expect, name);
      assert.ok(js.errors.every((e) => typeof e.message === 'string' && e.message.length > 0), `${name}: an error without a message`);
    }
  });

  test('validate: a refusal past MAX_ERRORS keeps the same first errors and the same more', async () => {
    const js = validate(MANY);
    assert.equal(js.errors.length, MAX_ERRORS);
    assert.equal(js.more, 250);
    assert.deepEqual((await call('validate', { doc: MANY })).reply, js);
  });

  test('validate: every control passes in both, the value-depth case at the limit too', async () => {
    const controls = [...valid, ...depth.cases.filter((c) => !c.expect.length).map(({ name, doc }) => ({ file: name, doc }))];
    for (const { file, doc } of controls) {
      assert.deepEqual(validate(doc), { ok: true }, file);
      assert.deepEqual((await call('validate', { doc })).reply, { ok: true }, file);
    }
  });

  test('validate: the same doc twice gives the same reasons in the same order', async () => {
    for (const { name, doc } of refused) {
      assert.deepEqual(validate(doc), validate(doc), name);
      assert.deepEqual((await call('validate', { doc })).reply, (await call('validate', { doc })).reply, name);
    }
  });

  test('check, render and apply_ops give a broken doc the validator\'s own errors', async () => {
    let held = 0;
    for (const { name, doc } of refused.filter((c) => isDoc(c.doc) && reachesTools(c))) {
      const js = validate(doc);
      const n = js.errors.length + (js.more ?? 0);
      const checked = (await call('check', { doc })).reply;
      assert.equal(checked.ok, false, name);
      assert.equal(checked.counts.validate, js.errors.length, name);
      const rows = checked.problems.filter((p) => p.check === 'validate');
      assert.deepEqual(rows.map(({ rule, path, message }) => ({ code: rule, path, message })), js.errors, `${name}: check`);
      assert.ok(rows.every((p) => p.severity === 'error'), `${name}: a validate row that is not an error`);

      const rendered = await call('render', { doc, format: 'text' });
      assert.equal(rendered.isError, true, `${name}: render did not refuse`);
      const more = js.more ? { more: js.more } : {};
      assert.deepEqual(rendered.reply, { error: `the doc does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: js.errors, ...more }, `${name}: render`);

      const applied = (await call('apply_ops', { doc, ops: [] })).reply;
      assert.deepEqual(applied.check, js, `${name}: apply_ops check`);
      held++;
    }
    // 31 fixtures (34 less 3 not_a_doc) and MANY; the value-depth case past the limit never reaches them.
    assert.equal(held, 32, `${held} broken docs reached check, render and apply_ops, not the 32 the cases hold`);
  });

  test('check, render and apply_ops refuse what validate calls not_a_doc or too_deep with that code', async () => {
    const past = refused.filter((c) => !isDoc(c.doc) || !reachesTools(c));
    assert.ok(past.some((c) => !isDoc(c.doc)) && past.some((c) => isDoc(c.doc)), 'not-a-doc and too-deep cases');
    assert.equal(past.length, 4, 'three not_a_doc fixtures and the value-depth case past the limit');
    for (const { name, doc } of past) {
      const reasons = new Set(validate(doc).errors.map((e) => e.code));
      const code = isDoc(doc) ? 'too_deep' : 'not_a_doc';
      assert.ok(reasons.has(code), `${name}: validate does not say ${code}`);
      for (const [tool, args] of [['check', { doc }], ['render', { doc, format: 'text' }], ['apply_ops', { doc, ops: [] }]]) {
        const { refused: error } = await call(tool, args);
        assert.ok(error, `${name}: ${tool} answered`);
        assert.deepEqual([error.code, error.data], [ErrorCode.InvalidParams, { code }], `${name}: ${tool}: ${error.message}`);
      }
    }
  });
});

test('the reason table in JOURNEYS.md counts the fixtures it was signed off on, the same in each column', () => {
  const table = reasonTable();
  const pairs = broken.flatMap((f) => f.expect);
  const counted = Object.fromEntries(CODES.map((code) => [code, pairs.filter((p) => p.code === code).length]));
  assert.deepEqual(Object.keys(table).sort(), [...CODES].sort(), 'a row per reason code');
  for (const [code, [js, elixir, mcp]] of Object.entries(table)) {
    assert.ok(js === elixir && elixir === mcp, `${code}: JS ${js}, Elixir ${elixir}, MCP ${mcp}`);
    assert.equal(js, counted[code], `${code}: the table says ${js}, the fixtures hold ${counted[code]}; rerun docs/journeys/verify.mjs with Elixir before changing the table`);
  }
  assert.equal(pairs.length, 36, 'the signed-off replay matched 36 code and path pairs');
});
