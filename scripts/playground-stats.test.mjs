// The playground's Check pane ends with the doc's size: words, headings, links and reading time,
// counted by the same code as `portable-doc stats`, and that code goes into the browser bundle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { stats } from '../packages/cli/commands/stats.js';
import { bundlePlayground } from './playground/build.mjs';
import { sizeOf } from './playground/outputs.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));

test('the size line counts the starter doc as portable-doc stats does', () => {
  const size = sizeOf(starter);
  const counted = stats(starter);
  assert.deepEqual([size.words, size.headings, size.links, size.minutes], [counted.words, counted.headings, counted.links, counted.minutes]);
  assert.ok(size.words > 0 && size.headings > 0 && size.links > 0, 'the starter doc has words, headings and links to count');
  assert.equal(size.line, `${counted.words} words · ${counted.headings} headings · ${counted.links} ${counted.links === 1 ? 'link' : 'links'} · about ${counted.minutes} min read`);
});

test('the size line counts nested headings and links, and says one in the singular', () => {
  const doc = {
    blocks: [
      { type: 'callout', tone: 'info', slots: { body: [{ type: 'h2', text: 'Moorings' }] } },
      { type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] }] },
    ],
  };
  const { words, minutes } = stats(doc);
  assert.deepEqual(sizeOf(doc), { words, headings: 1, links: 1, minutes, line: `${words} ${words === 1 ? 'word' : 'words'} · 1 heading · 1 link · about ${minutes} min read` });
  assert.equal(sizeOf({ blocks: [] }).line, '0 words · 0 headings · 0 links · about 0 min read');
});

test('the bundle carries the size line, so stats builds for the browser', () => {
  assert.ok(bundlePlayground().toString('utf8').includes('min read'), 'bundle has no size line');
});
