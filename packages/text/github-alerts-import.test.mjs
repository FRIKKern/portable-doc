// A GitHub alert written by toMarkdown(doc, { callouts: 'github' }) imports as the callout it came
// from: its tone, its bold title, its text and its body. Obsidian's fold sign gives the fold fields.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });

test("callouts 'github' read back: each tone keeps its tone, title, content and body", () => {
  for (const tone of ['success', 'warning', 'danger', 'info']) {
    const block = { type: 'callout', tone, title: 'Careful now', content: [t('It deletes the folder.')], slots: { body: [p('Then restart.')] } };
    const md = toMarkdown([block], { callouts: 'github' });
    const back = fromMarkdown(md);
    assert.deepEqual(back, [block], md);
    assert.equal(validate({ blocks: back }).ok, true, md);
  }
});

test('the alert kinds: TIP success, CAUTION danger, WARNING warning, NOTE and IMPORTANT info', () => {
  const kinds = { TIP: 'success', CAUTION: 'danger', WARNING: 'warning', NOTE: 'info', IMPORTANT: 'info' };
  for (const [kind, tone] of Object.entries(kinds)) {
    assert.deepEqual(fromMarkdown(`> [!${kind}] Text`), [{ type: 'callout', tone, content: [t('Text')] }], kind);
  }
});

test('a title with no text after it is a callout with empty content', () => {
  assert.deepEqual(fromMarkdown('> [!WARNING]\n> **Mind**'), [{ type: 'callout', tone: 'warning', title: 'Mind', content: [] }]);
});

test('a bold run on the marker\'s own line, or among words, stays content', () => {
  const bold = { type: 'strong', children: [t('Hi')] };
  assert.deepEqual(fromMarkdown('> [!tip] **Hi**'), [{ type: 'callout', tone: 'success', content: [bold] }]);
  assert.deepEqual(fromMarkdown('> [!tip]\n> **Hi** there'), [{ type: 'callout', tone: 'success', content: [bold, t(' there')] }]);
});

test('the fold sign: [!note]- is folded, [!note]+ foldable and open', () => {
  assert.deepEqual(fromMarkdown('> [!note]- Hidden'), [{ type: 'callout', tone: 'info', collapsible: true, collapsed: true, content: [t('Hidden')] }]);
  assert.deepEqual(fromMarkdown('> [!note]+ Shown'), [{ type: 'callout', tone: 'info', collapsible: true, content: [t('Shown')] }]);
});

test('round-trip mode\'s > [!tone] form reads back unchanged, bold content included', () => {
  const block = { type: 'callout', tone: 'success', content: [{ type: 'strong', children: [t('Done')] }] };
  const { markdown } = toMarkdown([block], { mode: 'round-trip' });
  assert.deepEqual(fromMarkdown(markdown), [block], markdown);
});
