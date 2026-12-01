// The playground's Links pane lists the links `portable-doc links` prints, each with the JSON pointer
// of its block; viewOf (main.jsx) takes the list from linksOf, and a click selects the block through
// rangeOfPointer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { links } from '../packages/cli/commands/links.js';
import { LINKS_SHOWN, linksOf } from './playground/links.js';
import { rangeOfPointer } from './playground/parse.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));

test('viewOf lists links with their paths', () => {
  const listed = linksOf(starter);
  assert.ok(listed.links.length > 0, 'the starter doc has links');
  assert.deepEqual(listed, { links: links(starter.blocks), more: 0 });
  const text = JSON.stringify(starter, null, 2);
  for (const link of listed.links) {
    const range = rangeOfPointer(text, link.path);
    assert.ok(range, link.path);
    const block = JSON.parse(text.slice(range.start, range.end));
    assert.deepEqual(links([block]).map((l) => l.href), [link.href], `${link.path} selects the link's own block`);
  }
});

test('linksOf reads a bare blocks array, nested blocks too, and counts the links past the list', () => {
  const callout = { type: 'callout', tone: 'info', slots: { body: [{ type: 'paragraph', content: [{ type: 'text', value: 'x', marks: [{ type: 'link', href: '' }] }] }] } };
  const bare = [{ type: 'paragraph', text: 'none' }, callout];
  const { links: found, more } = linksOf(bare);
  assert.deepEqual(found, [{ href: '', text: 'x', path: '/1/slots/body/0' }]);
  assert.equal(more, 0);
  assert.ok(rangeOfPointer(JSON.stringify(bare), found[0].path), 'the bare-array path selects text');
  const many = { blocks: Array.from({ length: LINKS_SHOWN + 3 }, (_, i) => ({ type: 'image', src: `/img/${i}.png`, alt: `${i}` })) };
  const capped = linksOf(many);
  assert.equal(capped.links.length, LINKS_SHOWN);
  assert.equal(capped.more, 3);
  assert.deepEqual(linksOf('not a doc'), { links: [], more: 0 });
});
