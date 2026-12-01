// The playground's Links pane: viewOf takes its list from linksOf, which lists the doc's links
// as `portable-doc links` does, each with the JSON pointer of its block, so a click selects that
// block in the editor through rangeOfPointer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { links } from '../packages/cli/commands/links.js';
import { linksOf } from './playground/links.js';
import { rangeOfPointer } from './playground/parse.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));

test('viewOf lists links with their paths', () => {
  const shown = linksOf(starter);
  assert.ok(shown.list.length > 0, 'the starter doc has links');
  assert.equal(shown.more, 0);
  assert.deepEqual(shown.list.map(({ href, text, path }) => ({ href, text, path })), links(starter.blocks));
  const text = JSON.stringify(starter, null, 2);
  for (const link of shown.list) {
    const range = rangeOfPointer(text, link.path);
    assert.ok(range, link.path);
    assert.ok(text.slice(range.start, range.end).includes(JSON.stringify(link.href)), `${link.path} selects the block that holds ${link.href}`);
  }
});

test('linksOf marks an empty or unsafe address, caps the list, and points into a bare blocks array', () => {
  const doc = [
    { type: 'paragraph', children: [{ type: 'text', value: 'tides', marks: [{ type: 'link', href: 'https://example.com/tides' }] }] },
    { type: 'paragraph', children: [{ type: 'text', value: 'run me', marks: [{ type: 'link', href: 'javascript:alert(1)' }] }] },
    { type: 'paragraph', children: [{ type: 'text', value: 'nowhere', marks: [{ type: 'link', href: '' }] }] },
  ];
  const { list, more } = linksOf(doc);
  assert.deepEqual(list.map((l) => [l.path, l.unsafe]), [['/0', false], ['/1', true], ['/2', true]]);
  assert.equal(more, 0);
  const capped = linksOf({ blocks: doc }, 2);
  assert.deepEqual(capped.list.map((l) => l.path), ['/blocks/0', '/blocks/1']);
  assert.equal(capped.more, 1);
  assert.deepEqual(linksOf('not a doc'), { list: [], more: 0 });
});
