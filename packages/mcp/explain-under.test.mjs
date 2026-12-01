import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const doc = {
  blocks: [
    { id: 'early', type: 'banner', text: 'Before any heading' },
    { id: 'install', type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', text: 'Run the installer.' },
    { id: 'late', type: 'banner', text: 'Heads up' },
  ],
};
const errors = [
  { code: 'unknown_block_type', path: '/blocks/3/type' },
  { code: 'unknown_block_type', path: '/blocks/0/type' },
];
const explain = async (args) => (await callTool({}, 'explain', args)).structuredContent.explanations;

test('explain names the top-level heading an error sits under, and null before the first heading', async () => {
  const [late, early] = await explain({ errors, doc });
  assert.equal(late.under, 'Install');
  assert.equal(early.under, null);
  assert.match(late.where, /^block 4 \(banner, id "late"\)/);
  assert.match(late.text, /^block 4 \(banner, id "late"\) › field "type": /);
});

test('explain without a doc gives under null for every error', async () => {
  assert.deepEqual((await explain({ errors })).map((w) => w.under), [null, null]);
});

test('a bare blocks array and the heading block itself count; validate with explain: true gives the same under', async () => {
  assert.equal((await explain({ errors: [{ code: 'unknown_block_type', path: '/3/type' }], doc: doc.blocks }))[0].under, 'Install');
  assert.equal((await explain({ errors: [{ code: 'value_not_allowed', path: '/blocks/1/level' }], doc }))[0].under, 'Install');
  const checked = (await callTool({}, 'validate', { doc, explain: true })).structuredContent;
  const late = checked.explanations.find((w) => w.path === '/blocks/3/type');
  assert.equal(late.under, 'Install');
});
