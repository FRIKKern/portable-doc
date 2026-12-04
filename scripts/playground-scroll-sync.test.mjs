// The playground's scroll sync: each top-level block's lines in the JSON editor, the preview's
// marked block at its top, and the frame-throttled sync that follows the side the viewer scrolls.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineColumn } from './playground/parse.js';
import {
  BLOCK_ATTR, blockAtLine, blockAtOffset, blockAtTop, blockLines, blockMark, lineOfBlock, readSync, saveSync, scrollSync, SYNC_KEY, tagBlocks, topOfBlock, withoutMarks,
} from './playground/scroll-sync.js';

const text = (value) => [{ type: 'text', value }];
const block = (i) => (i % 5 === 0
  ? { type: 'heading', level: 2, content: text(`Part ${i}`) }
  : i % 7 === 0
    ? { type: 'list', items: [text(`item ${i}`), { text: `parent ${i}`, children: [{ type: 'list', items: [text(`child ${i}`)] }] }] }
    : { type: 'paragraph', content: text(`Line "${i}" with a , [comma] and \\ a slash`) });
const DOC = { title: 'Fifty', blocks: Array.from({ length: 50 }, (_, i) => block(i)) };
const JSON_TEXT = JSON.stringify(DOC, null, 2);

// A preview laid out as the editor is: each block as tall as its lines, 20 px a line and 10 px between.
const topsOf = (blocks) => {
  let top = 0;
  return blocks.map((b, index) => {
    const height = (b.last - b.first + 1) * 20;
    const t = { index, top, height };
    top += height + 10;
    return t;
  });
};

// A sync whose frames run when the test says, on a clock the test moves.
const harness = (on = () => true) => {
  const frames = [];
  const followed = [];
  let clock = 1000;
  const sync = scrollSync({ on, follow: (lead) => followed.push(lead), frame: (fn) => frames.push(fn), now: () => clock });
  return { sync, followed, run: () => frames.splice(0).forEach((fn) => fn()), wait: (ms) => { clock += ms; }, frames };
};

test('the block-to-line map gives each of 50 blocks its range: the text there is the block, from its first line to its last', () => {
  const blocks = blockLines(JSON_TEXT);
  assert.equal(blocks.length, 50);
  blocks.forEach((b, i) => {
    assert.deepEqual(JSON.parse(JSON_TEXT.slice(b.start, b.end)), DOC.blocks[i], `block ${i}`);
    assert.equal(b.first, lineColumn(JSON_TEXT, b.start).line, `block ${i} first line`);
    assert.equal(b.last, lineColumn(JSON_TEXT, b.end - 1).line, `block ${i} last line`);
  });
  // A bare blocks array, a BOM, compact JSON and a doc with no blocks.
  assert.deepEqual(blockLines(`﻿${JSON.stringify(DOC.blocks.slice(0, 3))}`).map((b) => [b.first, b.last]), [[1, 1], [1, 1], [1, 1]]);
  assert.deepEqual(blockLines('{"title": "x"}'), []);
  assert.deepEqual(blockLines('{"blocks": []}'), []);
  assert.deepEqual(blockLines('{"blocks": [ {"type": "divider"'), []);
});

test('scrolling the editor to block 30 asks the preview to show block 30 at its top, through one frame', () => {
  const blocks = blockLines(JSON_TEXT);
  const tops = topsOf(blocks);
  const { sync, followed, run, frames } = harness();
  sync.scrolled('editor');
  sync.scrolled('editor');
  assert.equal(frames.length, 1, 'many scroll events in one frame make one update');
  run();
  assert.deepEqual(followed, ['editor']);
  const at = blockAtLine(blocks, blocks[30].first);
  assert.deepEqual(at, { index: 30, fraction: 0 });
  assert.equal(topOfBlock(tops, at.index, at.fraction), tops[30].top);
  // Halfway through block 30's lines is halfway down its element; the gap after it stays with it.
  const half = blockAtLine(blocks, (blocks[30].first + blocks[30].last + 1) / 2);
  assert.equal(half.index, 30);
  assert.equal(topOfBlock(tops, 30, half.fraction), tops[30].top + tops[30].height / 2);
  assert.equal(blockAtLine(blocks, 1).index, 0, 'the lines above the first block show the first block');
  // And back: the preview at block 30 puts block 30's first line at the editor's top.
  const back = blockAtTop(tops, tops[30].top);
  assert.deepEqual(back, { index: 30, fraction: 0 });
  assert.equal(lineOfBlock(blocks, back.index, back.fraction), blocks[30].first);
  assert.equal(topOfBlock(tops, 99), null);
  assert.equal(lineOfBlock(blocks, 99), null);
});

test('the side the viewer scrolls leads: the follower\'s echo is ignored, and a scroll there once the lead stops leads', () => {
  const { sync, followed, run, wait } = harness();
  sync.scrolled('editor');
  run();
  wait(16);
  sync.scrolled('preview');
  run();
  assert.deepEqual(followed, ['editor'], 'the preview\'s scroll right after the sync moved it is the sync\'s own');
  wait(500);
  sync.scrolled('preview');
  run();
  assert.deepEqual(followed, ['editor', 'preview']);
  // A click in the preview makes it lead: the editor scrolling to the caret does not move the preview back.
  wait(500);
  sync.hold('preview');
  sync.scrolled('editor');
  run();
  assert.deepEqual(followed, ['editor', 'preview']);
});

test('a preview click on block 12 moves the caret to its first line, and a caret in the editor picks its block', () => {
  const blocks = blockLines(JSON_TEXT);
  const caret = blocks[12].start;
  assert.equal(lineColumn(JSON_TEXT, caret).line, blocks[12].first);
  assert.equal(JSON_TEXT.slice(caret, caret + 1), '{');
  assert.equal(blockAtOffset(blocks, caret), 12);
  assert.equal(blockAtOffset(blocks, blocks[12].end - 1), 12);
  assert.equal(blockAtOffset(blocks, blocks[12].end + 1), 12, 'the comma after a block is still that block');
  assert.equal(blockAtOffset(blocks, 0), 0);
  assert.equal(blockAtOffset([], 0), -1);
});

test('the toggle stops both directions and the picked block, and is kept per viewer', () => {
  let on = false;
  const { sync, followed, run, frames } = harness(() => on);
  sync.scrolled('editor');
  sync.scrolled('preview');
  assert.equal(frames.length, 0);
  on = true;
  sync.scrolled('preview');
  on = false;
  run();
  assert.deepEqual(followed, [], 'turned off before its frame, the update does nothing');
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.equal(readSync(storage), true, 'on until the viewer turns it off');
  saveSync(storage, false);
  assert.equal(kept.get(SYNC_KEY), 'off');
  assert.equal(readSync(storage), false);
  saveSync(storage, true);
  assert.equal(readSync(storage), true);
  const refusing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(readSync(refusing), true);
  assert.doesNotThrow(() => saveSync(refusing, false));
  assert.equal(readSync(null), true);
});

test('a nested list item maps to its list: in the render only top-level blocks carry the mark, and in the JSON its caret is the list\'s', async () => {
  const { renderPortableDocument } = await import('@portable-doc/react');
  const blocks = blockLines(JSON_TEXT);
  const nestedAt = JSON_TEXT.indexOf('child 7');
  assert.equal(blockAtOffset(blocks, nestedAt), 7);
  const html = renderPortableDocument(tagBlocks(DOC.blocks), { blockAttributes: blockMark });
  const marks = [...html.matchAll(/ data-pg-block="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(marks, DOC.blocks.map((_, i) => i), 'one mark per top-level block, in order');
  assert.match(html, /<ul data-pg-block="7"><li><span>item 7<\/span><\/li><li><span>parent 7<\/span><ul><li><span>child 7<\/span><\/li><\/ul><\/li><\/ul>/);
  assert.equal(withoutMarks(html), renderPortableDocument(DOC.blocks), 'an EPUB gets the render without the marks');
  assert.equal(BLOCK_ATTR, 'data-pg-block');
  assert.equal(blockMark({ type: 'paragraph' }), undefined);
  assert.deepEqual(tagBlocks([null, 'x']), [null, 'x']);
});
