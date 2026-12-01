// The playground's Links list holds the links `portable-doc links` prints, each with the JSON pointer
// of its block; clicking one selects that block in the editor through rangeOfPointer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { links } from '../packages/cli/commands/links.js';
import { MAX_LINKS, linksOf } from './playground/links.js';
import { rangeOfPointer } from './playground/parse.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));

test('viewOf lists links with their paths', () => {
  const listed = linksOf(starter);
  assert.ok(listed.links.length > 0, 'the starter doc has links to list');
  assert.equal(listed.more, 0);
  assert.deepEqual(
    listed.links.map(({ href, text, path }) => ({ href, text, path })),
    links(starter.blocks),
  );
  const text = JSON.stringify(starter, null, 2);
  for (const link of listed.links) {
    const range = rangeOfPointer(text, link.path);
    assert.ok(range, link.path);
    const block = JSON.parse(text.slice(range.start, range.end));
    assert.equal(typeof block.type, 'string', `${link.path} selects a block`);
    assert.ok(JSON.stringify(block).includes(JSON.stringify(link.href)), `${link.path} selects the block that holds ${link.href}`);
  }
});

test('linksOf marks an unsafe or empty address and reads a bare blocks array', () => {
  const doc = [
    { type: 'paragraph', content: [{ type: 'link', href: 'javascript:alert(1)', children: [{ type: 'text', value: 'Trap' }] }] },
    { type: 'callout', slots: { body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Bare', marks: ['link'] }, { type: 'text', value: ' ok', marks: [{ type: 'link', href: '/tides' }] }] }] } },
  ];
  assert.deepEqual(linksOf(doc).links, [
    { href: 'javascript:alert(1)', text: 'Trap', path: '/0', unsafe: true },
    { href: '', text: 'Bare', path: '/1/slots/body/0', unsafe: true },
    { href: '/tides', text: 'ok', path: '/1/slots/body/0', unsafe: false },
  ]);
  const text = JSON.stringify(doc, null, 2);
  const range = rangeOfPointer(text, '/1/slots/body/0');
  assert.equal(JSON.parse(text.slice(range.start, range.end)).type, 'paragraph');
});

test('linksOf lists at most MAX_LINKS and counts the rest', () => {
  const blocks = Array.from({ length: MAX_LINKS + 3 }, (_, i) => ({ type: 'image', src: `/img/${i}.png`, alt: `Picture ${i}` }));
  const listed = linksOf({ blocks });
  assert.equal(listed.links.length, MAX_LINKS);
  assert.equal(listed.more, 3);
  assert.deepEqual(linksOf({ blocks: [] }), { links: [], more: 0 });
});
