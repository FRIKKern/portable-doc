// The playground's Edit as Markdown mode: the doc goes JSON -> round-trip Markdown -> doc again,
// and a block Markdown cannot keep is named before the switch.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentNames } from '@portable-doc/text';
import { lostLine, lostWarning, markdownModeOf, readBack } from './playground/markdown-mode.js';

const blocks = [
  { type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] },
  { type: 'list', ordered: false, items: [[{ type: 'text', value: 'High water' }], [{ type: 'text', value: 'Low water' }]] },
];

test('a doc with a heading and a list survives JSON -> Markdown -> doc', () => {
  const doc = { title: 'Harbour', blocks };
  const mode = markdownModeOf(doc);
  assert.deepEqual(mode.lost, []);
  assert.equal(lostWarning(mode.lost), '');
  assert.match(mode.markdown, /^title: Harbour$/m);
  const back = readBack(mode.markdown);
  assert.equal(back.error, undefined);
  assert.deepEqual(back.notices, []);
  const parsed = JSON.parse(back.text);
  assert.equal(parsed.title, 'Harbour');
  assert.deepEqual(parsed.blocks, currentNames(blocks));
});

test('a block Markdown cannot keep is reported before the switch', () => {
  // A bar chart is no ```portabledoc fence type, and its own Markdown reads back as a table.
  const chart = { type: 'bar-chart', id: 'sizes', values: true, bars: [{ label: 'paragraph', value: 40 }, { label: 'heading', value: 25 }] };
  const mode = markdownModeOf({ blocks: [...blocks, chart] });
  assert.equal(mode.lost.length, 1);
  assert.equal(mode.lost[0].path, '/blocks/2');
  assert.equal(mode.lost[0].type, 'bar-chart');
  assert.match(lostLine(mode.lost[0]), /^\/blocks\/2 bar-chart #sizes: /);
  assert.match(lostWarning(mode.lost), /^Markdown cannot keep 1 block of this doc\./);
});

test('no doc to show, and the import notices as lines', () => {
  assert.ok(markdownModeOf(null).error);
  const back = readBack('```portabledoc\nnot json\n```\n');
  assert.ok(back.text);
  assert.equal(back.notices.length, 1);
  assert.match(back.notices[0], /^fence_not_json at line \d+: /);
});
