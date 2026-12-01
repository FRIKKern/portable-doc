// The callouts option: 'github' writes each callout as a GitHub alert, > [!WARNING] alone on its first
// line, its title in bold, then its text and body; 'label' is the default form; another value, or
// round-trip mode with 'github', throws.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const say = (tone, text, extra = {}) => [{ type: 'callout', tone, content: [{ type: 'text', value: text }], ...extra }];
const github = (doc) => toMarkdown(doc, { callouts: 'github' });

test("callouts 'github': a warning callout is a quote opening > [!WARNING] that holds its text", () => {
  const out = github(say('warning', 'Back up first.'));
  assert.ok(out.startsWith('> [!WARNING]\n'), out);
  assert.ok(out.trimEnd().split('\n').every((l) => l.startsWith('>')), out);
  assert.ok(out.includes('> Back up first.'), out);
  assert.ok(!out.includes('**Warning:**'), out);
});

test("callouts 'github': each tone takes its alert", () => {
  const kinds = { info: 'NOTE', neutral: 'NOTE', peace: 'NOTE', success: 'TIP', warning: 'WARNING', danger: 'CAUTION', loss: 'CAUTION', odd: 'NOTE' };
  for (const [tone, kind] of Object.entries(kinds)) assert.equal(github(say(tone, 'Hi.')).split('\n')[0], `> [!${kind}]`, tone);
});

test("callouts 'github': a title is in bold under the marker, then the text and the body", () => {
  const body = { body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Then restart.' }] }] };
  const out = github(say('danger', 'It deletes the folder.', { title: 'Careful', slots: body }));
  assert.equal(out, '> [!CAUTION]\n> **Careful**\n>\n> It deletes the folder.\n>\n> Then restart.\n');
});

test("callouts 'label' (the default) keeps the bold label form, and plain text ignores the option", () => {
  const doc = say('warning', 'Back up first.');
  assert.equal(toMarkdown(doc, { callouts: 'label' }), toMarkdown(doc));
  assert.ok(toMarkdown(doc).startsWith('> **Warning:** Back up first.'));
  assert.equal(toPlainText(doc, { callouts: 'github' }), toPlainText(doc));
});

test('callouts: another value, or round-trip mode with github, is a TypeError', () => {
  const doc = say('warning', 'Back up first.');
  assert.throws(() => toMarkdown(doc, { callouts: 'x' }), TypeError);
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', callouts: 'github' }), TypeError);
  assert.equal(typeof toMarkdown(doc, { mode: 'round-trip', callouts: 'label' }).markdown, 'string');
});
