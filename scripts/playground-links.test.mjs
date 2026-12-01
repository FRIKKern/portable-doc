// The playground's Links pane lists what `portable-doc links` lists, each with the JSON pointer of
// its block; clicking one selects that block in the editor through rangeOfPointer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { links } from '../packages/cli/commands/links.js';
import { playgroundExamples } from './playground/examples.mjs';
import { LINKS_SHOWN, linksOf } from './playground/links.js';
import { rangeOfPointer } from './playground/parse.js';

// Each link's path selects a block in `text` that holds the link's address.
function selectsItsBlock(text, link) {
  const range = rangeOfPointer(text, link.path);
  assert.ok(range, link.path);
  const block = JSON.parse(text.slice(range.start, range.end));
  assert.equal(typeof block.type, 'string', `${link.path} selects a block`);
  assert.ok(JSON.stringify(block).includes(JSON.stringify(link.href)), `${link.path} holds ${link.href}`);
}

// viewOf (main.jsx) takes the pane's list from linksOf.
test('viewOf lists links with their paths', () => {
  const { doc } = playgroundExamples().find((example) => example.id === 'starter');
  const { shown, more } = linksOf(doc);
  assert.ok(shown.length > 0, 'the starter doc has links');
  assert.equal(more, 0);
  assert.deepEqual(
    shown.map(({ unsafe, ...link }) => link),
    links(doc.blocks),
  );
  const text = JSON.stringify(doc, null, 2);
  for (const link of shown) {
    assert.equal(link.unsafe, false, link.href);
    selectsItsBlock(text, link);
  }
});

test('linksOf marks an empty or unsafe address, reads a bare blocks array, and caps a long list', () => {
  const bare = [
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Old files', marks: [{ type: 'link', href: 'ftp://example.com/files' }] },
        { type: 'text', value: ' nowhere', marks: [{ type: 'link', href: '' }] },
      ],
    },
    { type: 'image', src: '/img/harbour.jpg', alt: 'The harbour' },
  ];
  const { shown, more } = linksOf(bare);
  assert.deepEqual(shown, [
    { href: 'ftp://example.com/files', text: 'Old files', path: '/0', unsafe: true },
    { href: '', text: 'nowhere', path: '/0', unsafe: true },
    { href: '/img/harbour.jpg', text: 'The harbour', path: '/1', unsafe: false },
  ]);
  assert.equal(more, 0);
  selectsItsBlock(JSON.stringify(bare, null, 2), shown[2]);

  const many = { blocks: Array.from({ length: LINKS_SHOWN + 3 }, (_, i) => ({ type: 'image', src: `/img/${i}.jpg`, alt: `Picture ${i}` })) };
  const capped = linksOf(many);
  assert.equal(capped.shown.length, LINKS_SHOWN);
  assert.equal(capped.more, 3);
  assert.equal(capped.shown.at(-1).path, `/blocks/${LINKS_SHOWN - 1}`);
  assert.deepEqual(linksOf('not a doc'), { shown: [], more: 0 });
});
