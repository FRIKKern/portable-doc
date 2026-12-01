// explain names the top-level heading each error sits under, so a person finds it in a long doc.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const doc = {
  blocks: [
    { type: 'paragraph', text: 'Before any heading' },
    { type: 'h2', text: 'Install' },
    { type: 'paragraph', text: 'Run the installer.' },
    { type: 'bannr', text: 'Heads up' },
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Use   it' }] },
    { type: 'section', blocks: [{ type: 'h3', text: 'Nested' }, { type: 'bannr' }] },
  ],
};
const explain = async (errors, given) => (await callTool({}, 'explain', given === undefined ? { errors } : { errors, doc: given })).structuredContent.explanations;
const under = async (path, given = doc) => (await explain([{ code: 'unknown_block_type', path }], given))[0].under;

test('an unknown_block_type error at /blocks/3/type under h2 Install is under Install', async () => {
  const [told] = await explain([{ code: 'unknown_block_type', path: '/blocks/3/type', message: '"bannr" is not a PortableDoc block type' }], doc);
  assert.equal(told.under, 'Install');
  assert.match(told.where, /^block 4 \(bannr\) › field "type"$/);
  assert.match(told.text, /^block 4 \(bannr\) › field "type": "bannr" is not a PortableDoc block type\. /);
});

test('an error before the first heading is under null', async () => {
  assert.equal(await under('/blocks/0/text'), null);
  assert.equal(await under('/blocks/0'), null);
});

test('errors without a doc, or at the doc or blocks array itself, are under null', async () => {
  const told = await explain([{ code: 'unknown_block_type', path: '/blocks/3/type' }, { code: 'not_a_doc', path: '' }]);
  assert.deepEqual(told.map((t) => t.under), [null, null]);
  assert.equal(await under('', doc), null);
  assert.equal(await under('/blocks', doc), null);
  assert.equal(await under('/blocks/3/type', 'x'), null);
});

test('a heading is under itself, its words on one line; a nested heading does not count', async () => {
  assert.equal(await under('/blocks/1/text'), 'Install');
  assert.equal(await under('/blocks/4/level'), 'Use it');
  assert.equal(await under('/blocks/5/blocks/1/type'), 'Use it');
  assert.equal(await under('/blocks/99/type'), 'Use it');
});

test('a bare blocks array reads its first index as the top-level block', async () => {
  assert.equal(await under('/3/type', doc.blocks), 'Install');
  assert.equal(await under('/blocks/3/type', doc.blocks), null);
});

test('validate with explain: true gives under too, one per error', async () => {
  const checked = (await callTool({}, 'validate', { doc, explain: true })).structuredContent;
  assert.equal(checked.explanations.length, checked.errors.length);
  assert.ok(checked.explanations.every((t) => Object.hasOwn(t, 'under')));
  assert.equal(checked.explanations.find((t) => t.path === '/blocks/3/type').under, 'Install');
});
