import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { callTool } from './tools.js';

const text = (value) => ({ type: 'text', value });
const linkTo = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const guide = (title) => ({
  title,
  blocks: [
    { type: 'heading', level: 2, content: [text('Install')] },
    { type: 'paragraph', content: [text('See '), linkTo('#install', 'install'), text(' and '), linkTo('#use', 'use')] },
  ],
});

test('concat points the second doc\'s #install at install-2, the anchor its Install heading has in the joined doc', async () => {
  const b = guide('Fuel dock');
  b.blocks.push({ type: 'heading', level: 2, content: [text('Use')] });
  const reply = await callTool({}, 'concat', { docs: [guide('Harbour guide'), b] });
  assert.equal(reply.isError, undefined);
  const { doc, renamed, relinked } = reply.structuredContent;
  assert.deepEqual(renamed, []);
  assert.equal(doc.blocks[1].content[1].marks[0].href, '#install', 'the first doc\'s link still goes to its own heading');
  assert.equal(doc.blocks[3].content[1].marks[0].href, '#install-2', 'the second doc\'s link follows its heading');
  assert.equal(doc.blocks[1].content[3].marks[0].href, '#use', 'a link to another doc\'s heading is left alone');
  assert.equal(doc.blocks[3].content[3].marks[0].href, '#use', 'a link that already lands right is left alone');
  assert.deepEqual(relinked, [{ from: 'install', to: 'install-2', path: '/blocks/3' }]);
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(b.blocks[1].content[1].marks[0].href, '#install', 'the docs sent are left as they were');
});

test('a link whose name is also a block id follows the id rule only', async () => {
  const a = guide('Harbour guide');
  const b = guide('Fuel dock');
  b.blocks.push({ type: 'paragraph', id: 'install', content: [text('Install notes')] });
  const { doc, renamed, relinked } = (await callTool({}, 'concat', { docs: [a, b] })).structuredContent;
  assert.deepEqual(renamed, []);
  assert.equal(doc.blocks[3].content[1].marks[0].href, '#install', 'the block id install is not renamed, so the link stays');
  assert.deepEqual(relinked, []);
});

test('docs with no repeated headings give relinked []', async () => {
  const a = { blocks: [{ type: 'heading', level: 2, content: [text('Fuel')] }, { type: 'paragraph', content: [linkTo('#fuel', 'fuel')] }] };
  const b = { blocks: [{ type: 'heading', level: 2, content: [text('Moorings')] }, { type: 'paragraph', content: [linkTo('#moorings', 'moorings')] }] };
  const { doc, relinked } = (await callTool({}, 'concat', { docs: [a, b] })).structuredContent;
  assert.deepEqual(relinked, []);
  assert.equal(doc.blocks[1].content[0].marks[0].href, '#fuel');
  assert.equal(doc.blocks[3].content[0].marks[0].href, '#moorings');
});
