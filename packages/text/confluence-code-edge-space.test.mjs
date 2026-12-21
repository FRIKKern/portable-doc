// SPDX-License-Identifier: Apache-2.0
// fromConfluence keeps a space at the edge of inline code as a space beside it: toConfluence writes
// code `a ` then b as <code>a </code>b, and the space must stay between the words, not be cut so
// the paragraph reads back as ab. Synthetic snippets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromConfluence, toConfluence, toPlainText } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const para = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
const back = (doc) => {
  const out = fromConfluence(toConfluence(doc));
  assert.ok(validate(out.doc).ok);
  return out.doc;
};
const words = (doc) => toPlainText(doc).trim();

test('code ending in a space, then words, reads back with the space between them', () => {
  const doc = para(t('run '), t('npm ', ['code']), t('ci now'));
  assert.equal(toConfluence(doc).trim(), '<p>run <code>npm </code>ci now</p>');
  const got = back(doc);
  assert.deepEqual(got.blocks[0].content, [t('run '), { type: 'code', value: 'npm' }, t(' ci now')]);
  assert.equal(words(got), 'run npm ci now');
});

test('code starting with a space after a word keeps the words apart', () => {
  assert.deepEqual(fromConfluence('<p>x<code> a</code></p>').doc.blocks[0].content, [t('x '), { type: 'code', value: 'a' }]);
  assert.deepEqual(fromConfluence('<p>x <code> a </code> y</p>').doc.blocks[0].content, [t('x '), { type: 'code', value: 'a' }, t(' y')]);
});

test('two code spans side by side, the first ending in a space, stay two words', () => {
  const doc = para(t('a ', ['code']), t('.', ['code']));
  const got = back(doc);
  assert.deepEqual(got.blocks[0].content, [{ type: 'code', value: 'a' }, t(' '), { type: 'code', value: '.' }]);
});

test('code in a bold or a link, with emoji, keeps its edge space; plain and marked words as before', () => {
  assert.equal(words(back(para(t('😀 ', ['code', 'bold']), t('x')))), '😀 x');
  assert.equal(words(back(para(t('go ', ['code', { type: 'link', attrs: { href: 'https://example.com/a' } }]), t('on')))), 'go (https://example.com/a) on');
  assert.equal(words(back(para(t('plain '), t('bold ', ['bold']), t('end')))), 'plain bold end');
  assert.deepEqual(fromConfluence('<p><code>npm ci</code>.</p>').doc.blocks[0].content, [{ type: 'code', value: 'npm ci' }, t('.')]);
  assert.deepEqual(fromConfluence('<p>a<code> </code>b</p>').doc.blocks[0].content, [t('a b')]);
  assert.deepEqual(fromConfluence('<p><code>a\n\t</code>b</p>').doc.blocks[0].content, [{ type: 'code', value: 'a' }, t(' b')]);
});

test('many code spans with edge spaces read back in linear time', () => {
  const n = 20000;
  const doc = para(...Array.from({ length: n }, (_, i) => t(`c${i} `, ['code'])), t('end'));
  const xml = toConfluence(doc);
  const out = underBudget(1500, () => fromConfluence(xml));
  assert.equal(out.doc.blocks[0].content.filter((s) => s.type === 'code').length, n);
  assert.ok(words(out.doc).endsWith(`c${n - 1} end`));
});
