import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { callTool } from './tools.js';

const linkTo = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const guide = (title, other) => ({
  title,
  blocks: [
    { type: 'heading', id: 'install', level: 2, content: [{ type: 'text', value: 'Install' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'First do the ' }, linkTo('#install', 'install'), { type: 'text', value: ', then ' }, linkTo(other, 'more')] },
  ],
});

test('concat points the second doc\'s #install link at install-2 and leaves the first doc\'s alone', async () => {
  const a = guide('Harbour guide', '#other');
  const b = guide('Fuel dock', '#other');
  const reply = await callTool({}, 'concat', { docs: [a, b] });
  assert.equal(reply.isError, undefined);
  const { doc, renamed, relinked } = reply.structuredContent;
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  assert.deepEqual(doc.blocks.map((x) => x.id), ['install', undefined, 'install-2', undefined]);
  assert.deepEqual(renamed, [{ from: 'install', to: 'install-2', path: '/blocks/2/id' }]);
  assert.equal(doc.blocks[1].content[1].marks[0].href, '#install', 'the first doc\'s link still goes to its own install');
  assert.equal(doc.blocks[3].content[1].marks[0].href, '#install-2', 'the second doc\'s link follows the rename');
  assert.equal(doc.blocks[1].content[3].marks[0].href, '#other');
  assert.equal(doc.blocks[3].content[3].marks[0].href, '#other', 'a link to an id not renamed is left alone');
  assert.deepEqual(relinked, [{ from: 'install', to: 'install-2', path: '/blocks/3' }]);
  assert.deepEqual(validate(doc), { ok: true });
  // The docs sent are left as they were.
  assert.equal(b.blocks[1].content[1].marks[0].href, '#install');
});

test('a link node and an action href in the renamed doc follow too; a doc with no clash keeps its links', async () => {
  const a = { blocks: [{ type: 'heading', id: 'fuel', level: 2, content: [{ type: 'text', value: 'Fuel' }] }] };
  const b = {
    blocks: [
      { type: 'heading', id: 'fuel', level: 2, content: [{ type: 'text', value: 'Fuel dock' }] },
      { type: 'paragraph', content: [{ type: 'link', href: '#fuel', children: [{ type: 'text', value: 'fuel' }] }] },
      { type: 'card', title: 'Fuel', slots: { action: [{ type: 'action', href: '#fuel', label: 'Go to fuel' }] } },
    ],
  };
  const c = { blocks: [{ type: 'paragraph', content: [linkTo('#fuel', 'the first fuel')] }] };
  const { doc, relinked } = (await callTool({}, 'concat', { docs: [a, b, c] })).structuredContent;
  assert.equal(doc.blocks[2].content[0].href, '#fuel-2');
  assert.equal(doc.blocks[3].slots.action[0].href, '#fuel-2');
  assert.equal(doc.blocks[4].content[0].marks[0].href, '#fuel', 'a doc that renamed nothing keeps its links');
  assert.deepEqual(relinked, [
    { from: 'fuel', to: 'fuel-2', path: '/blocks/2' },
    { from: 'fuel', to: 'fuel-2', path: '/blocks/3/slots/action/0' },
  ]);
});
