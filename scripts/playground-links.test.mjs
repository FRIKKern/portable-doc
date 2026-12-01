// The playground's Links list holds the same links `portable-doc links` prints, each with the JSON
// pointer of its block; clicking one selects that block in the editor through rangeOfPointer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_ERRORS } from '@portable-doc/validate';
import { links } from '../packages/cli/commands/links.js';
import { bundlePlayground } from './playground/build.mjs';
import { playgroundExamples } from './playground/examples.mjs';
import { linksOf } from './playground/links.js';
import { rangeOfPointer } from './playground/parse.js';

test('viewOf lists links with their paths', () => {
  const [starter] = playgroundExamples();
  const listed = linksOf(starter.doc);
  assert.ok(listed.links.length > 0, 'the starter doc has links');
  assert.equal(listed.more, 0);
  assert.deepEqual(listed.links.map(({ href, text, path }) => ({ href, text, path })), links(starter.doc.blocks));
  const text = JSON.stringify(starter.doc, null, 2);
  for (const link of listed.links) {
    const range = rangeOfPointer(text, link.path);
    assert.ok(range, link.path);
    const block = JSON.parse(text.slice(range.start, range.end));
    assert.equal(typeof block.type, 'string', `${link.path} selects a block`);
    assert.ok(JSON.stringify(block).includes(JSON.stringify(link.href)), `${link.path} selects the block that holds ${link.href}`);
  }
  assert.ok(bundlePlayground().toString('utf8').includes('No links in this doc.'), 'the bundle carries the Links pane');
});

test('linksOf marks an empty or unsafe address, and reads a bare blocks array', () => {
  const blocks = [
    { type: 'paragraph', content: [{ type: 'text', value: 'run me', marks: [{ type: 'link', href: 'javascript:alert(1)' }] }] },
    { type: 'image', src: '', alt: 'Nothing yet' },
    { type: 'image', src: '/img/harbour.jpg', alt: 'The harbour' },
  ];
  assert.deepEqual(linksOf(blocks), {
    links: [
      { href: 'javascript:alert(1)', text: 'run me', path: '/0', flag: 'unsafe' },
      { href: '', text: 'Nothing yet', path: '/1', flag: 'empty' },
      { href: '/img/harbour.jpg', text: 'The harbour', path: '/2', flag: null },
    ],
    more: 0,
  });
  assert.equal(rangeOfPointer(JSON.stringify(blocks, null, 2), '/2') !== null, true);
  assert.deepEqual(linksOf('not a doc'), { links: [], more: 0 });
});

test('linksOf lists as many links as the Check list shows and counts the rest', () => {
  const blocks = Array.from({ length: MAX_ERRORS + 3 }, (_, i) => ({ type: 'image', src: `/img/${i}.jpg`, alt: `Photo ${i}` }));
  const listed = linksOf({ blocks });
  assert.equal(listed.links.length, MAX_ERRORS);
  assert.equal(listed.more, 3);
  assert.equal(listed.links.at(-1).path, `/blocks/${MAX_ERRORS - 1}`);
});
