// toFountain with no title page before the script: a first line that reads as Key: value, as
// fromFountain opens a title page on, gets the ! that forces action, so the doc's first block reads
// back as itself and not as meta. A doc with a title page, or a first line that is no Key:, is
// written as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromFountain } from './fountain-import.js';
import { toFountain, writer } from './writers/fountain.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const para = (value) => ({ blocks: [p(t(value))] });

test('a first paragraph of Key: value words is written forced and reads back as the paragraph, not meta', () => {
  for (const words of ['Note: bring water', 'Draft date: tomorrow', 'go https://example.com/a now', 'Title: not the title', 'Key:']) {
    const out = toFountain(para(words));
    assert.equal(out, `!${words}\n`);
    assert.deepEqual(fromFountain(out).doc, para(words), words);
  }
});

test('a first quote, code block or line break of Key: value words reads back whole', () => {
  const quote = toFountain({ blocks: [{ type: 'blockquote', content: [t('Note: a')] }] });
  assert.equal(quote, '!Note: a\n');
  assert.deepEqual(fromFountain(quote).doc.blocks, [p(t('Note: a'))]);
  const code = toFountain({ blocks: [{ type: 'code', value: 'Key: v' }] });
  assert.deepEqual(fromFountain(code).doc.blocks, [p(t('Key: v'))]);
  const twoLines = toFountain({ blocks: [p(t('Mood: 😀 calm\nthen on'))] });
  assert.equal(twoLines, '!Mood: 😀 calm\nthen on\n');
  assert.deepEqual(fromFountain(twoLines).doc.blocks, [p(t('Mood: 😀 calm\nthen on'))]);
});

test('the registry writer, which leaves the title page out, forces the first line too', () => {
  const [row] = writer.registry;
  const { output } = row.write([p(t('Note: a'))]);
  assert.equal(output, '!Note: a\n');
  assert.deepEqual(fromFountain(output).doc.blocks, [p(t('Note: a'))]);
});

test('with a title page, or a first line that is no Key:, the script is written as before', () => {
  const titled = { title: 'Trip', blocks: [p(t('Note: a'))] };
  const out = toFountain(titled);
  assert.match(out, /^Title: Trip\n/);
  assert.match(out, /\n\nNote: a\n$/);
  assert.deepEqual(fromFountain(out).doc.blocks, [p(t('Note: a'))]);
  for (const doc of [para('no key here'), para('10:30 sharp'), { blocks: [p(t('Note', ['bold']), t(': a'))] }, para('a b, then: c')]) {
    assert.equal(toFountain(doc).startsWith('!'), false, JSON.stringify(doc));
  }
  assert.equal(toFountain({ blocks: [] }), '');
});

test('a long first line of letters, with or without a colon, is checked in linear time', () => {
  const long = 'a'.repeat(2_000_000);
  assert.equal(underBudget(250, () => toFountain(para(`${long}: v`))), `!${long}: v\n`);
  assert.equal(underBudget(250, () => toFountain(para(`${long} ${long}`))), `${long} ${long}\n`);
});
