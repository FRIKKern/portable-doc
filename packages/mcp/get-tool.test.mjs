import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const para = (id, text = id) => ({ id, type: 'paragraph', text });
const tip = para('tip', 'Bring a coat.');
const doc = {
  blocks: [
    { id: 'intro', type: 'heading', level: 2, text: 'Intro' },
    { id: 'box', type: 'section', blocks: [para('first'), { type: 'heading', level: 3, text: 'Getting there' }] },
    { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Note' }], slots: { body: [tip] } },
  ],
};

const got = async (key, d = doc) => (await callTool({}, 'get', { doc: d, key })).structuredContent;
const refused = (key, pattern, d = doc) =>
  assert.rejects(callTool({}, 'get', { doc: d, key }), (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message));

test('a JSON pointer gives the nested block there and its path', async () => {
  assert.deepEqual(await got('/blocks/1/blocks/0'), { block: para('first'), path: '/blocks/1/blocks/0' });
  assert.deepEqual(await got('/blocks/2/slots/body/0'), { block: tip, path: '/blocks/2/slots/body/0' });
  assert.deepEqual((await got('/blocks/0')).block, doc.blocks[0]);
});

test('an id gives that block, nested ones too, and its path', async () => {
  assert.deepEqual(await got('intro'), { block: doc.blocks[0], path: '/blocks/0' });
  assert.deepEqual(await got('tip'), { block: tip, path: '/blocks/2/slots/body/0' });
});

test('a heading without an id is found by its anchor, with or without the #', async () => {
  const heading = { type: 'heading', level: 3, text: 'Getting there' };
  assert.deepEqual(await got('getting-there'), { block: heading, path: '/blocks/1/blocks/1' });
  assert.deepEqual(await got('#getting-there'), { block: heading, path: '/blocks/1/blocks/1' });
});

test('a doc that is a blocks array is read the same', async () => {
  assert.deepEqual(await got('first', doc.blocks), { block: para('first'), path: '/blocks/1/blocks/0' });
});

test('a key that names nothing is InvalidParams naming the closest id or path', async () => {
  await refused('intr', /no block with id or anchor "intr"; Did you mean "intro"\?/);
  await refused('/blocks/1/blocks/9', /no block at "\/blocks\/1\/blocks\/9"; Did you mean "\/blocks\/1\/blocks\/0"\?/);
  await refused('nothing-like-it', /no block with id or anchor "nothing-like-it"$/);
});

test('a doc that is not a doc, and a key that is not a string, are InvalidParams', async () => {
  await refused('intro', /doc must be an object with a blocks array/, 'x');
  await assert.rejects(callTool({}, 'get', { doc, key: 3 }), (e) => e.code === ErrorCode.InvalidParams && /key must be/.test(e.message));
  await assert.rejects(callTool({}, 'get', { doc }), (e) => e.code === ErrorCode.InvalidParams && /get needs key/.test(e.message));
});
