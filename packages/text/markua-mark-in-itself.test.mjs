// SPDX-License-Identifier: Apache-2.0
// toMarkua writes a mark open again inside itself once: an italic in an italic is *x*, not **x** (which
// fromMarkua reads as bold), a bold in a bold **x**, not ****x****, and a strike in a strike ~~x~~, not
// ~~~~x~~~~. The same for a text run that names one mark twice. Marks of other kinds still nest.
// Synthetic words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkua } from './markua-import.js';
import { toMarkua } from './markua.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const em = (...children) => ({ type: 'em', children });
const strong = (...children) => ({ type: 'strong', children });
const strike = (...children) => ({ type: 'strikethrough', children });
const back = (out) => fromMarkua(out).doc.blocks[0].content;

test('an italic in an italic is written *x* and reads back as the italic, not bold', () => {
  const out = toMarkua([p(em(em(t('quiet'))))]);
  assert.equal(out, '*quiet*\n');
  assert.deepEqual(back(out), [em(t('quiet'))]);
});

test('an italic in an italic with words around it reads back as one italic', () => {
  const out = toMarkua([p(t('say '), em(t('a '), em(t('b')), t(' c')), t(' now'))]);
  assert.equal(out, 'say *a b c* now\n');
  assert.deepEqual(back(out), [t('say '), em(t('a b c')), t(' now')]);
});

test('a bold in a bold is written **x** and reads back as the bold', () => {
  const out = toMarkua([p(strong(strong(t('loud'))))]);
  assert.equal(out, '**loud**\n');
  assert.deepEqual(back(out), [strong(t('loud'))]);
});

test('a strike in a strike is written ~~x~~ and reads back struck', () => {
  const out = toMarkua([p(strike(strike(t('gone'))))]);
  assert.equal(out, '~~gone~~\n');
  assert.deepEqual(back(out), [strike(t('gone'))]);
});

test('an italic run inside an italic span, and a run that names italic twice, are written once', () => {
  assert.equal(toMarkua([p(em(t('x', 'em')))]), '*x*\n');
  assert.equal(toMarkua([p(t('x', 'em', 'italic'))]), '*x*\n');
  assert.deepEqual(back(toMarkua([p(t('x', 'em', 'italic'))])), [em(t('x'))]);
});

test('an italic in a bold in an italic keeps both marks, emoji and all', () => {
  const out = toMarkua([p(em(strong(em(t('😀 é')))))]);
  assert.equal(out, '***😀 é***\n');
  assert.deepEqual(back(out), [em(strong(t('😀 é')))]);
});

test('a deep nest of italics is written in linear time as one italic', () => {
  const N = 200;
  let node = t('core');
  for (let i = 0; i < N; i++) node = em(t('a '), node, t(' b'));
  const out = underBudget(250, () => toMarkua([p(node)]));
  assert.equal(out, `*${'a '.repeat(N)}core${' b'.repeat(N)}*\n`);
  const paras = [];
  for (let i = 0; i < 20000; i++) paras.push(em(em(t(`w${i}`))), t(' '));
  const wide = underBudget(500, () => toMarkua([p(...paras)]));
  assert.ok(wide.startsWith('*w0* *w1* '));
  assert.ok(!wide.includes('**'));
});
