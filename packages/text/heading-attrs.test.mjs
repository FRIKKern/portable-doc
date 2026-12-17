import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkdown, readMarkdown, toMarkdown } from './index.js';

const heading = (level, value, id) => ({ type: 'heading', level, ...(id === undefined ? {} : { id }), content: [{ type: 'text', value }] });

test("'## Install {#install}' imports as a heading with id install and text Install", () => {
  assert.deepEqual(fromMarkdown('## Install {#install}'), [heading(2, 'Install', 'install')]);
  assert.deepEqual(readMarkdown('## Install {#install}').blocks, [heading(2, 'Install', 'install')]);
});

test('a heading whose text ends in a mark keeps the mark and loses only the {#id}', () => {
  const [h] = fromMarkdown('# Use *this* {#use}');
  assert.equal(h.id, 'use');
  assert.deepEqual(h.content[0], { type: 'text', value: 'Use ' });
  assert.equal(h.content.length, 2);
  assert.match(JSON.stringify(h.content[1]), /this/);
  assert.doesNotMatch(JSON.stringify(h), /\{#/);
});

test("toMarkdown's headingIds reads back with the same ids", () => {
  const doc = [
    heading(1, 'Install', 'install'),
    { type: 'paragraph', content: [{ type: 'text', value: 'Body.' }] },
    heading(2, 'Install'),
    heading(2, 'Set it up', 'setup'),
    heading(3, 'Café & tea'),
  ];
  const back = fromMarkdown(toMarkdown(doc, { headingIds: true }));
  assert.deepEqual(back.filter((b) => b.type === 'heading').map((b) => [b.id, b.content[0].value]), [
    ['install', 'Install'],
    ['install-2', 'Install'],
    ['setup', 'Set it up'],
    ['café-tea', 'Café & tea'],
  ]);
  assert.equal(validate(back).ok, true);
});

test('a second heading with the same {#a} keeps it as text', () => {
  const blocks = fromMarkdown('## One {#a}\n\n## Two {#a}');
  assert.deepEqual(blocks, [heading(2, 'One', 'a'), heading(2, 'Two {#a}')]);
  assert.equal(validate(blocks).ok, true);
});

test('an id a fence block already has stays as text', () => {
  const fence = '```portabledoc\n[{"type":"paragraph","id":"a","content":[{"type":"text","value":"x"}]}]\n```';
  const blocks = fromMarkdown(`## One {#a}\n\n${fence}`);
  assert.deepEqual(blocks[0], heading(2, 'One {#a}'));
  assert.equal(validate(blocks).ok, true);
});

test("'## Cost {x}' and other near forms are unchanged", () => {
  for (const md of ['## Cost {x}', '## Cost{#x}', '## {#x}', '## Cost {#x} more', '## Cost {#a b}', 'Cost {#x}']) {
    assert.equal(JSON.stringify(fromMarkdown(md)).includes('"id"'), false, md);
  }
  assert.deepEqual(fromMarkdown('## Cost {x}'), [heading(2, 'Cost {x}')]);
});

test('round-trip mode lists a heading that would read back with an id it lacks', () => {
  const { lost } = toMarkdown([heading(2, 'Cost {#a}')], { mode: 'round-trip' });
  assert.deepEqual(lost, [{ path: '/blocks/0', id: null, type: 'heading', reason: 'changed' }]);
  const kept = [heading(2, 'Cost', 'a')];
  assert.deepEqual(fromMarkdown(toMarkdown(kept, { mode: 'round-trip' }).markdown), kept);
});

test('a heading with a long run of spaces is read in linear time, its text and id exact', () => {
  const gap = ' '.repeat(100_000);
  // No brace block at the end: the text stays whole and the heading gets no id.
  assert.deepEqual(underBudget(200, () => fromMarkdown(`# a${gap}b`)), [heading(1, `a${gap}b`)]);
  assert.deepEqual(underBudget(200, () => fromMarkdown(`# a${gap}{#b`)), [heading(1, `a${gap}{#b`)]);
  // A brace block after the same run still becomes the id, and the run goes with it.
  assert.deepEqual(underBudget(200, () => fromMarkdown(`# a${gap}x ${gap}{#b}`)), [heading(1, `a${gap}x`, 'b')]);
});
