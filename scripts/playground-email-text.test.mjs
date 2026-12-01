// The playground's Text tab with For email ticked: prose wrapped at 72 cells, links as numbered notes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toPlainText } from '@portable-doc/text';
import { downloadOf } from './playground/outputs.js';
import { EMAIL_WIDTH, emailTextOf } from './playground/wrap.js';

const t = (value) => ({ type: 'text', value });
const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', attrs: { href } }] });
const words = 'The quick brown fox jumps over the lazy dog while the night is still young and calm. ';
const doc = {
  title: 'Weekly note',
  blocks: [{ type: 'paragraph', content: [t(words.repeat(2)), link('the docs', 'https://example.com/docs'), t(` and ${words.repeat(2)}`), link('the guide', 'https://example.org/guide'), t('.')] }],
};
const lines = (s) => s.replace(/\n$/, '').split('\n');

test('a long paragraph with two links: no line over 72 cells, [1] and [2] after the words, notes below', () => {
  assert.equal(EMAIL_WIDTH, 72);
  const out = emailTextOf(doc);
  assert.equal(out, toPlainText(doc, { width: 72, links: 'notes' }));
  assert.ok(lines(out).length > 3, 'it wraps');
  for (const line of lines(out)) assert.ok([...line].length <= 72, `too wide: ${JSON.stringify(line)}`);
  const flat = out.replace(/\s+/g, ' ');
  assert.ok(flat.includes('the docs [1]'), out);
  assert.ok(flat.includes('the guide [2]'), out);
  assert.deepEqual(lines(out).slice(-2), ['[1] https://example.com/docs', '[2] https://example.org/guide']);
  assert.ok(out.indexOf('[1] https://') > out.indexOf('the guide'), 'the notes come after the text');
});

test('Download on the Text tab saves the email text as .txt', () => {
  const text = emailTextOf(doc);
  assert.deepEqual(downloadOf('text', { text }, '{}', undefined, doc), { name: 'weekly-note.txt', type: 'text/plain;charset=utf-8', text });
});
