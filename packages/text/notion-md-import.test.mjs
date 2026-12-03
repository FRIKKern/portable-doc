// SPDX-License-Identifier: Apache-2.0
// The Markdown import reads Notion's own forms back (notion-import.js): a quote led by a callout
// emoji is a callout of that emoji's tone, and a - ▸ toggle with blocks under it an expandable, so
// what toMarkdown's flavor 'notion' writes reads back with the same callouts and expandables.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkdown, readMarkdown, toMarkdown } from './index.js';
import { NOTION_CALLOUT_EMOJI } from './notion-flavor.js';

const t = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [t(value)] });
const list = (...words) => ({ type: 'list', ordered: false, items: words.map((w) => [t(w)]) });

test('a quote led by a callout emoji is a callout of its tone; its first line, when lines follow, is the title', () => {
  assert.deepEqual(fromMarkdown('> 💡 Tip\n> text\n'), [{ type: 'callout', tone: 'info', title: 'Tip', content: [t('text')] }]);
  assert.deepEqual(fromMarkdown('> ⚠️ text\n'), [{ type: 'callout', tone: 'warning', content: [t('text')] }]);
  assert.deepEqual(fromMarkdown('> 💡 **Before you start**\n'), [{ type: 'callout', tone: 'info', title: 'Before you start', content: [] }]);
  assert.deepEqual(fromMarkdown('> ✅ Shipped.\n>\n> The rest.\n'), [{ type: 'callout', tone: 'success', content: [t('Shipped.')], slots: { body: [para('The rest.')] } }]);
  // Every row of the shared table, with or without its U+FE0F.
  for (const [emoji, tone] of NOTION_CALLOUT_EMOJI) {
    for (const lead of [emoji, emoji.replace(/️/g, '')]) assert.deepEqual(fromMarkdown(`> ${lead} x\n`), [{ type: 'callout', tone, content: [t('x')] }], lead);
  }
});

test('a quote led by another emoji, or a lead emoji written as a character reference, stays a quote', () => {
  assert.deepEqual(fromMarkdown('> 🎉 text\n'), [{ type: 'blockquote', content: [t('🎉 text')] }]);
  assert.deepEqual(fromMarkdown('> &#x1F4A1; text\n'), [{ type: 'blockquote', content: [t('💡 text')] }]);
  assert.deepEqual(fromMarkdown('> 💡text\n'), [{ type: 'blockquote', content: [t('💡text')] }]);
});

test('a ▸ toggle with blocks under it is an expandable; one with none, or an escaped ▸, stays a list item', () => {
  assert.deepEqual(fromMarkdown('- ▸ More\n  - a\n  - b\n'), [{ type: 'expandable', summary: 'More', blocks: [list('a', 'b')] }]);
  assert.deepEqual(fromMarkdown('- ▶ More\n\n  Body.\n'), [{ type: 'expandable', summary: 'More', blocks: [para('Body.')] }]);
  assert.deepEqual(fromMarkdown('- ▸ alone\n'), [list('▸ alone')]);
  assert.deepEqual(fromMarkdown('- &#9656; words\n  - a\n'), [{ type: 'list', ordered: false, items: [{ content: [t('▸ words')], children: [list('a')] }] }]);
  // Items around a toggle stay lists, in source order.
  assert.deepEqual(fromMarkdown('- one\n- ▸ More\n  - a\n- two\n'), [list('one'), { type: 'expandable', summary: 'More', blocks: [list('a')] }, list('two')]);
});

// The shared cases: the writers' pinned docs (fixtures/writers), and the Notion flavour's own forms.
const FIXTURES = fs
  .readdirSync(new URL('../../fixtures/writers/', import.meta.url))
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => ({ name: f, blocks: JSON.parse(fs.readFileSync(new URL(`../../fixtures/writers/${f}`, import.meta.url), 'utf8')).blocks }));
const CASES = FIXTURES.concat([
  { name: 'tones and titles', blocks: ['info', 'success', 'warning', 'danger'].flatMap((tone) => [{ type: 'callout', tone, title: `A ${tone}`, content: [t('Its text.')] }, { type: 'callout', tone, content: [t(`No title, ${tone}.`)] }]) },
  { name: 'nested', blocks: [{ type: 'expandable', summary: 'Outer', blocks: [{ type: 'callout', tone: 'warning', title: 'Inside', content: [t('Mind it.')], slots: { body: [list('x', 'y')] } }, { type: 'expandable', summary: 'Inner', blocks: [para('Deep.')] }] }] },
  { name: 'side by side', blocks: [{ type: 'expandable', summary: 'One', blocks: [para('1')] }, { type: 'expandable', summary: 'Two', blocks: [para('2')] }, para('After.')] },
]);

// Each callout and expandable among the blocks, in order, read through callout bodies and expandables (a
// list item's blocks are read as its text, notion or not).
const words = (content) => content.map((n) => (n.type === 'text' ? n.value : words(n.children ?? []))).join('');
const shapes = (blocks) =>
  blocks.flatMap((b) =>
    b.type === 'callout' ? [`callout ${b.tone} ${b.title ?? '-'}: ${words(b.content)}`].concat(shapes(b.slots?.body ?? []))
      : b.type === 'expandable' ? [`expandable ${b.summary}`].concat(shapes(b.blocks))
        : []);

test('every shared case written with flavor notion reads back with the same callouts and expandables', () => {
  for (const { name, blocks } of CASES) {
    const back = fromMarkdown(toMarkdown({ blocks }, { flavor: 'notion' }));
    assert.ok(validate({ blocks: back }).ok, name);
    assert.deepEqual(shapes(back), shapes(blocks), name);
  }
  assert.ok(shapes(CASES.flatMap((c) => c.blocks)).length >= 15);
});

test('10,000 nested toggles are cut under 1 s, every word kept, and the doc validates', () => {
  const md = Array.from({ length: 10_000 }, (_, i) => `${'  '.repeat(i % 100)}- ▸ t${i}`).join('\n');
  const { blocks, notices } = underBudget(1000, () => readMarkdown(md));
  assert.ok(validate({ blocks }).ok);
  assert.equal(blocks[0].type, 'expandable');
  assert.ok(notices.some((n) => n.rule === 'budget'));
  assert.match(JSON.stringify(blocks), /t9999/);
});
