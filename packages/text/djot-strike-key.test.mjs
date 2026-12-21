// toDjot: struck words that open on a key's characters and an = (a=b) are written {-a\=b-}, not {-a=b-}.
// Alone on its line, {-a=b-} is Djot's { } attributes (the key -a, the value b-), so fromDjot read the
// paragraph as attributes for the next block and its words were lost.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDjot } from './djot-import.js';
import { toDjot } from './writers/djot.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const write = (...blocks) => toDjot({ blocks });
const read = (s) => fromDjot(s).doc.blocks;
const text = (value) => ({ type: 'text', value });
const del = (...children) => ({ type: 'strikethrough', children });
const em = (...children) => ({ type: 'em', children });

test('a paragraph of struck a=b is written {-a\\=b-} and reads back as the strike', () => {
  const out = write(p(t('a=b', ['strike'])));
  assert.equal(out, '{-a\\=b-}\n');
  assert.deepEqual(read(out), [{ type: 'paragraph', content: [del(text('a=b'))] }]);
});

test('struck words of many key=value pairs read back whole, with no attributes notice', () => {
  const out = write(p(t('key-1=v_2 c=d', ['strike'])));
  const { doc, notices } = fromDjot(out);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [del(text('key-1=v_2 c=d'))] }]);
  assert.equal(notices.some((n) => n.code === 'djot_attributes_dropped'), false);
});

test('a strike over italic k=v, {-_k\\=v_-}, reads back as both marks', () => {
  const out = write(p(t('k=v', ['strike', 'italic'])));
  assert.equal(out, '{-_k\\=v_-}\n');
  assert.deepEqual(read(out), [{ type: 'paragraph', content: [del(em(text('k=v')))] }]);
});

test('a strike node of a=b, and one around an em node, read back', () => {
  const out = write(p({ type: 's', children: [t('a=b')] }), p({ type: 'strike', children: [{ type: 'em', children: [t('x=y')] }] }));
  assert.deepEqual(read(out), [
    { type: 'paragraph', content: [del(text('a=b'))] },
    { type: 'paragraph', content: [del(em(text('x=y')))] },
  ]);
});

test('struck a=b in a quote, after a word, and with an emoji, keeps its words', () => {
  const out = write({ type: 'quote', content: [t('a=😀', ['strike'])] }, p(t('x '), t('a=b', ['strike'])), p(t('-=b', ['strike'])));
  const blocks = read(out);
  assert.deepEqual(blocks.at(-2), { type: 'paragraph', content: [text('x '), del(text('a=b'))] });
  assert.deepEqual(blocks.at(-1), { type: 'paragraph', content: [del(text('-=b'))] });
  assert.equal(blocks.length, 3);
  assert.equal(JSON.stringify(blocks[0]).includes('a=😀'), true);
});

test('struck words with no = before a space, and other marks, are written as before', () => {
  assert.equal(write(p(t('ab', ['strike']))), '{-ab-}\n');
  assert.equal(write(p(t('a b=c', ['strike']))), '{-a b=c-}\n');
  assert.equal(write(p(t('a=b', ['underline']))), '{+a=b+}\n');
  assert.equal(write(p(t('a=b', ['bold']))), '*a=b*\n');
  assert.equal(write(p(t('a=b'))), 'a=b\n');
});

test('a long struck key=value is written in linear time and reads back whole', () => {
  const words = `${'k'.repeat(200_000)}=${'v'.repeat(200_000)}`;
  const out = underBudget(250, () => write(p(t(words, ['strike']))));
  assert.equal(out, `{-${'k'.repeat(200_000)}\\=${'v'.repeat(200_000)}-}\n`);
  assert.deepEqual(read(out), [{ type: 'paragraph', content: [del(text(words))] }]);
});

test('many struck a=b paragraphs are written in linear time', () => {
  const blocks = [];
  for (let i = 0; i < 20_000; i++) blocks.push(p(t('a=b', ['strike'])));
  const out = underBudget(500, () => write(...blocks));
  assert.equal(out.match(/\{-a\\=b-\}/g).length, 20_000);
});
