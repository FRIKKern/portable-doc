// The playground's Check pane ends with the doc's size: viewOf takes it from sizeOf, which counts
// with the same stats() as `portable-doc stats`, so the two never disagree.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { stats } from '../packages/cli/commands/stats.js';
import { prettyBytes } from './playground/parse.js';
import { sizeOf } from './playground/size.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));

test('viewOf carries the stats line', () => {
  const size = sizeOf(starter);
  const counted = stats(starter);
  assert.ok(counted.words > 0 && counted.headings > 0 && counted.links > 0, 'the starter doc has words, headings and links');
  assert.deepEqual({ words: size.words, headings: size.headings, links: size.links, minutes: size.minutes }, { words: counted.words, headings: counted.headings, links: counted.links, minutes: counted.minutes });
  const n = (count, one) => `${count} ${count === 1 ? one : `${one}s`}`;
  const kB = (prettyBytes(starter) / 1000).toFixed(1);
  assert.equal(size.line, `${n(counted.blocks, 'block')} · ${n(counted.words, 'word')} · ${n(counted.headings, 'heading')} · ${n(counted.links, 'link')} · about ${counted.minutes} min read · ${kB} kB of 2 MB`);
});

test('sizeOf says one in the singular, and an empty or bare-array doc counts as stats does', () => {
  const doc = [
    { type: 'heading', level: 1, text: 'Tides' },
    { type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href: 'https://example.com/tides' }] }] },
  ];
  const { words } = stats(doc);
  assert.ok(words > 1);
  const kB = (prettyBytes(doc) / 1000).toFixed(1);
  assert.equal(sizeOf(doc).line, `2 blocks · ${words} words · 1 heading · 1 link · about 1 min read · ${kB} kB of 2 MB`);
  assert.equal(sizeOf({ blocks: [] }).line, '0 blocks · 0 words · 0 headings · 0 links · nothing to read · 0.0 kB of 2 MB');
  assert.equal(sizeOf('not a doc').words, 0);
});
