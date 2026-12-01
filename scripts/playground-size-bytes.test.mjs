// The playground's size line counts blocks as `portable-doc stats` does (nested ones too) and
// says how much of the editor's 2 MB cap the doc's laid-out JSON takes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { stats } from '../packages/cli/doc-stats.js';
import { prettyBytes } from './playground/parse.js';
import { sizeOf } from './playground/size.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));

test('sizeOf counts blocks with stats() and bytes as the editor lays the JSON out', () => {
  const size = sizeOf(starter);
  assert.ok(size.blocks > 1, 'the starter doc has blocks');
  assert.equal(size.blocks, stats(starter).blocks);
  assert.equal(size.bytes, prettyBytes(starter));
  assert.equal(size.bytes, Buffer.byteLength(JSON.stringify(starter, null, 2)));
  assert.ok(size.line.startsWith(`${size.blocks} blocks · `));
  assert.ok(size.line.endsWith(` · ${(size.bytes / 1000).toFixed(1)} kB of 2 MB`));
});

test('a one-block doc says 1 block', () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Tides' }] }] };
  const size = sizeOf(doc);
  assert.equal(size.blocks, 1);
  assert.ok(size.line.startsWith('1 block · 1 word · '));
  assert.ok(size.line.endsWith(` · ${(prettyBytes(doc) / 1000).toFixed(1)} kB of 2 MB`));
});
