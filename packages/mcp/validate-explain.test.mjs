import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { explain } from './explain.js';
import { TOOLS, callTool } from './tools.js';

const broken = { blocks: [{ id: 'rn-heading', type: 'heading', level: 9, text: 'The render path' }] };
const fine = { blocks: [{ id: 'd', type: 'divider' }] };
const check = async (args) => (await callTool({}, 'validate', args)).structuredContent;

test('validate takes an optional boolean explain', () => {
  const schema = TOOLS.find((t) => t.name === 'validate').inputSchema;
  assert.equal(schema.properties.explain.type, 'boolean');
  assert.deepEqual(schema.required, ['doc']);
});

test('a doc with a heading level 9 gives errors and an explanation naming the heading', async () => {
  const checked = await check({ doc: broken, explain: true });
  assert.equal(checked.ok, false);
  assert.deepEqual(checked.errors, validate(broken).errors);
  assert.deepEqual(checked.explanations, explain(checked.errors, broken));
  assert.equal(checked.explanations[0].path, '/blocks/0/level');
  assert.equal(checked.explanations[0].where, 'block 1 (heading, id "rn-heading") › field "level"');
  assert.match(checked.explanations[0].text, /^block 1 \(heading, id "rn-heading"\) › field "level": 9 is above 6\. Refused when /);
});

test('an ok doc stays { ok: true } with explain, and without explain nothing changes', async () => {
  assert.deepEqual(await check({ doc: fine, explain: true }), { ok: true });
  assert.deepEqual(await check({ doc: broken }), validate(broken));
  assert.deepEqual(await check({ doc: broken, explain: false }), validate(broken));
});

test('more stays as it is, and each kept error gets one explanation', async () => {
  const doc = { blocks: Array.from({ length: 1001 }, (_, i) => ({ id: `h${i}`, type: 'heading', level: 9, text: 'x' })) };
  const plain = validate(doc);
  assert.ok(plain.more > 0, 'the doc must have more errors than validate keeps');
  const checked = await check({ doc, explain: true });
  assert.equal(checked.more, plain.more);
  assert.deepEqual(checked.errors, plain.errors);
  assert.equal(checked.explanations.length, plain.errors.length);
});

test('an explain that is not a boolean is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'validate', { doc: broken, explain: 'yes' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, /explain must be true or false/);
    return true;
  });
});
