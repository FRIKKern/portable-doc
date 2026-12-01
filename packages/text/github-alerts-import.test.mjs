// A GitHub alert that toMarkdown(doc, { callouts: 'github' }) writes imports as the callout it came
// from: its tone, its bold title, its content and its body. Obsidian's fold sign is kept.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });

test("callouts 'github' reads back with its tone, title, content and body", () => {
  for (const tone of ['success', 'warning', 'danger', 'info']) {
    const doc = [{ type: 'callout', tone, title: 'Careful', content: [t('It deletes the folder.')], slots: { body: [p('Then restart.')] } }];
    const markdown = toMarkdown(doc, { callouts: 'github' });
    assert.deepEqual(fromMarkdown(markdown), doc, `${tone}:\n${markdown}`);
  }
});

test('[!TIP] is success, [!CAUTION] danger, [!IMPORTANT] info, and a marker followed by text keeps it as content', () => {
  assert.deepEqual(fromMarkdown('> [!TIP] Text'), [{ type: 'callout', tone: 'success', content: [t('Text')] }]);
  assert.deepEqual(fromMarkdown('> [!CAUTION]\n> Text'), [{ type: 'callout', tone: 'danger', content: [t('Text')] }]);
  assert.deepEqual(fromMarkdown('> [!IMPORTANT]\n> Text'), [{ type: 'callout', tone: 'info', content: [t('Text')] }]);
  assert.deepEqual(fromMarkdown('> [!TIP] **Bold** text'), [{ type: 'callout', tone: 'success', content: [{ type: 'strong', children: [t('Bold')] }, t(' text')] }]);
});

test('a bold line on the marker\'s own line, or bold with more text under the marker, is content, not a title', () => {
  assert.deepEqual(fromMarkdown('> [!NOTE] **Bold**'), [{ type: 'callout', tone: 'info', content: [{ type: 'strong', children: [t('Bold')] }] }]);
  assert.deepEqual(fromMarkdown('> [!NOTE]\n> **Bold** more'), [{ type: 'callout', tone: 'info', content: [{ type: 'strong', children: [t('Bold')] }, t(' more')] }]);
});

test('[!note]- is collapsible and collapsed, [!note]+ collapsible', () => {
  assert.deepEqual(fromMarkdown('> [!note]- Hidden'), [{ type: 'callout', tone: 'info', content: [t('Hidden')], collapsible: true, collapsed: true }]);
  assert.deepEqual(fromMarkdown('> [!note]+ Shown'), [{ type: 'callout', tone: 'info', content: [t('Shown')], collapsible: true }]);
  assert.deepEqual(fromMarkdown('> [!note]-\n> **Title**\n>\n> Hidden'), [{ type: 'callout', tone: 'info', title: 'Title', content: [t('Hidden')], collapsible: true, collapsed: true }]);
});

test('a titled alert whose next block is not a paragraph has empty content, and that block is its body', () => {
  const [callout] = fromMarkdown('> [!WARNING]\n> **Careful**\n>\n> - one');
  assert.deepEqual([callout.tone, callout.title, callout.content, callout.slots.body.map((b) => b.type)], ['warning', 'Careful', [], ['list']]);
});
