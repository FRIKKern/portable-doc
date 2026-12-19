// SPDX-License-Identifier: Apache-2.0
// toTypst: a strong or an em open again inside itself, or set twice on one run (strong and bold), is
// written once. A * or _ only toggles in Typst, so *a *b* c* read back as a strong "a ", the plain word b
// and a strong " c": the inner words lost their bold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toTypst } from './typst.js';
import { fromTypst } from './typst-import.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const para = (content) => ({ blocks: [{ type: 'paragraph', content }] });
const NAME = { strong: 'strong', bold: 'strong', em: 'em', italic: 'em', strikethrough: 's', strike: 's' };
// Each word read back with the marks around it, sorted, so how the reader splits runs does not matter.
function flat(nodes, marks = [], out = []) {
  for (const n of nodes) {
    if (n.type === 'text') {
      const all = [...new Set([...marks, ...(n.marks ?? []).map((m) => NAME[m] ?? m)])].sort();
      for (const w of n.value.split(/\s+/).filter(Boolean)) out.push(`${w}:${all.join('+')}`);
    } else flat(n.children ?? [], [...marks, NAME[n.type] ?? n.type], out);
  }
  return out;
}
const back = (content) => flat(fromTypst(toTypst(para(content))).doc.blocks[0].content);

test('a strong in a strong is written once and every word reads back strong', () => {
  const doc = [{ type: 'strong', children: [t('a '), { type: 'strong', children: [t('b')] }, t(' c')] }];
  assert.equal(toTypst(para(doc)), '*a b c*\n');
  assert.deepEqual(back(doc), ['a:strong', 'b:strong', 'c:strong']);
});

test('an em in an em around an emoji reads back all em', () => {
  const doc = [{ type: 'em', children: [t('a '), { type: 'em', children: [t('b 😀')] }, t(' c')] }];
  assert.equal(toTypst(para(doc)), '_a b 😀 c_\n');
  assert.deepEqual(back(doc), ['a:em', 'b:em', '😀:em', 'c:em']);
});

test('a run marked strong and bold is wrapped once', () => {
  assert.equal(toTypst(para([t('x', ['strong', 'bold'])])), '*x*\n');
  assert.deepEqual(back([t('x', ['strong', 'bold'])]), ['x:strong']);
});

test('a leaf marked strong inside a strong keeps only its other marks', () => {
  const doc = [{ type: 'strong', children: [t('a '), t('b', ['strong', 'em']), t(' c')] }];
  assert.equal(toTypst(para(doc)), '*a _b_ c*\n');
  assert.deepEqual(back(doc), ['a:strong', 'b:em+strong', 'c:strong']);
});

test('a strong in an em in a strong is written in the outer strong alone', () => {
  const doc = [{ type: 'strong', children: [t('a '), { type: 'em', children: [t('b '), { type: 'strong', children: [t('c')] }] }, t(' d')] }];
  assert.equal(toTypst(para(doc)), '*a _b c_ d*\n');
  assert.deepEqual(back(doc), ['a:strong', 'b:em+strong', 'c:em+strong', 'd:strong']);
});

test('a strong in a card title heading is not wrapped a second time', () => {
  const doc = { blocks: [{ type: 'card', slots: { title: [{ type: 'heading', level: 3, content: [t('a '), t('b', ['strong'])] }] } }] };
  const out = toTypst(doc);
  assert.ok(!out.includes('**') && !out.includes('*a *b'), out);
});

test('different marks side by side and a strike in a strong are kept as before', () => {
  assert.equal(toTypst(para([{ type: 'strong', children: [t('a')] }, t(' '), { type: 'em', children: [t('b')] }])), '*a* _b_\n');
  const doc = [{ type: 'strong', children: [t('a '), { type: 'strike', children: [t('b')] }, t(' c')] }];
  assert.equal(toTypst(para(doc)), '*a #strike[b] c*\n');
  assert.deepEqual(back(doc), ['a:strong', 'b:s+strong', 'c:strong']);
});

test('20,000 strongs in one strong are written in linear time', () => {
  const kids = [];
  for (let i = 0; i < 20000; i++) kids.push({ type: 'strong', children: [t(`w${i}`, ['bold'])] }, t(' '));
  const doc = para([{ type: 'strong', children: kids }]);
  const out = underBudget(2000, () => toTypst(doc));
  assert.equal((out.match(/\*/g) ?? []).length, 2);
});
