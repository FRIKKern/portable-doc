import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { callTool } from './tools.js';

// One unknown type before any heading, one in the Install section.
const doc = {
  blocks: [
    { id: 'lead', type: 'zzzz' },
    { id: 'install', type: 'h2', text: 'Install' },
    { id: 'step', type: 'paragraph', text: 'Run the installer.' },
    { id: 'note', type: 'calout' },
  ],
};

const explained = async (args) => (await callTool({}, 'explain', args)).structuredContent.explanations;

test('an error at /blocks/3/type under h2 Install is under Install; one before the first heading is under null', async () => {
  const { errors } = validate(doc);
  assert.deepEqual(errors.map((e) => [e.code, e.path]), [['unknown_block_type', '/blocks/0/type'], ['unknown_block_type', '/blocks/3/type']]);
  const told = await explained({ errors, doc });
  assert.deepEqual(told.map((w) => [w.path, w.under]), [['/blocks/0/type', null], ['/blocks/3/type', 'Install']]);
  // text and where stay as they were.
  assert.match(told[1].where, /^block 4 \(calout, id "note"\) › field "type"$/);
  assert.match(told[1].text, /^block 4 \(calout, id "note"\) › field "type": /);
  // A bare blocks array reads the same.
  const bare = await explained({ errors: validate(doc.blocks).errors, doc: doc.blocks });
  assert.deepEqual(bare.map((w) => w.under), [null, 'Install']);
});

test('validate with explain: true carries the same under', async () => {
  const checked = (await callTool({}, 'validate', { doc, explain: true })).structuredContent;
  assert.deepEqual(checked.explanations.map((w) => w.under), [null, 'Install']);
});

test('errors without a doc are under null', async () => {
  const told = await explained({ errors: validate(doc).errors });
  assert.deepEqual(told.map((w) => w.under), [null, null]);
});
