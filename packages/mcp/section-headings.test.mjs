import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const para = (id) => ({ id, type: 'paragraph', content: text(id) });
const head = (level, id, words) => ({ id, type: 'heading', level, content: text(words) });

const doc = {
  blocks: [
    head(1, 'title', 'Guide'),
    head(2, 'install', 'Install'),
    para('pi'),
    head(3, 'mac', 'On a Mac'),
    para('pm'),
    head(3, 'linux', 'On Linux'),
    para('pl'),
    head(2, 'use', 'Use'),
    para('pu'),
    { id: 'box', type: 'section', blocks: [head(2, 'a', 'A'), para('pa'), head(3, 'deep', 'Deep'), para('pd')] },
  ],
};

const read = async (d, id) => (await callTool({}, 'section', { doc: d, id })).structuredContent;

test('a section lists the headings inside it after its own, each with its pointer into the doc', async () => {
  const small = { blocks: doc.blocks.slice(1, 7) };
  const got = await read(small, 'install');
  assert.deepEqual(got.headings, [
    { level: 3, text: 'On a Mac', id: 'mac', path: '/blocks/2' },
    { level: 3, text: 'On Linux', id: 'linux', path: '/blocks/4' },
  ]);
  // The other keys stay as they were.
  assert.deepEqual([got.from, got.to, got.next, got.parent], [0, 6, null, '/blocks']);
});

test('paths count from the start of the doc, not of the cut, and nested headings are listed too', async () => {
  const got = await read(doc, 'title');
  assert.deepEqual(
    got.headings.map((h) => [h.text, h.path]),
    [['Install', '/blocks/1'], ['On a Mac', '/blocks/3'], ['On Linux', '/blocks/5'], ['Use', '/blocks/7'], ['A', '/blocks/9/blocks/0'], ['Deep', '/blocks/9/blocks/2']],
  );
  assert.deepEqual((await read(doc, 'install')).headings.map((h) => h.path), ['/blocks/3', '/blocks/5']);
});

test('a section inside a section gives paths under its parent list', async () => {
  const got = await read(doc, 'a');
  assert.deepEqual(got.headings, [{ level: 3, text: 'Deep', id: 'deep', path: '/blocks/9/blocks/2' }]);
});

test('a section with no inner heading gives []', async () => {
  assert.deepEqual((await read(doc, 'mac')).headings, []);
  assert.deepEqual((await read(doc, 'deep')).headings, []);
  assert.deepEqual((await read({ blocks: [head(2, 'only', 'Only')] }, 'only')).headings, []);
});

test('each listed path, given to section, reads that subsection', async () => {
  for (const id of ['title', 'install', 'a']) {
    for (const h of (await read(doc, id)).headings) {
      const sub = await read(doc, h.path);
      assert.deepEqual(sub.blocks[0].id, h.id, h.path);
      assert.deepEqual(sub, await read(doc, h.id), h.path);
    }
  }
});
