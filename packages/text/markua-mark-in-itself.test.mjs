// SPDX-License-Identifier: Apache-2.0
// toMarkua writes a mark open again inside itself once: an italic in an italic is *x*, not **x** (which
// fromMarkua reads as bold), a bold in a bold **x**, not ****x****, and a strike in a strike ~~x~~, not
// ~~~~x~~~~. The same for a text run that names one mark twice. Marks of other kinds still nest. Inside an
// italic or bold, a * run between two words gets a word beside it as a reference, so it cannot close the span
// around it: italic of bold a, b, bold c is ***a**&#98;**c***. Synthetic words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkua } from './markua-import.js';
import { inlineText } from './inline.js';
import { toMarkua } from './markua.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const em = (...children) => ({ type: 'em', children });
const strong = (...children) => ({ type: 'strong', children });
const strike = (...children) => ({ type: 'strikethrough', children });
const underline = (...children) => ({ type: 'underline', children });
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

test('an italic of bold a, italic b and bold c reads back as written: no ** left over, c still bold', () => {
  const out = toMarkua([p(em(strong(t('a')), em(t('b')), strong(t('c'))))]);
  assert.equal(out, '***a**&#98;**c***\n');
  assert.deepEqual(back(out), [em(strong(t('a')), t('b'), strong(t('c')))]);
  // The same with no italic around b, and the bold and italic the other way round.
  assert.deepEqual(back(toMarkua([p(em(strong(t('a')), t('b'), strong(t('c'))))])), [em(strong(t('a')), t('b'), strong(t('c')))]);
  assert.deepEqual(back(toMarkua([p(strong(em(t('a')), t('b'), em(t('c'))))])), [strong(em(t('a')), t('b'), em(t('c')))]);
});

test('two italics of bold side by side read back as one, with no _ or **** between them', () => {
  const out = toMarkua([p(em(strong(t('a'))), em(strong(t('b'))))]);
  assert.equal(out, '***ab***\n');
  assert.deepEqual(back(out), [em(strong(t('ab')))]);
  const under = toMarkua([p(em(strong(t('a'))), underline(em(strong(t('b')))))]);
  assert.ok(!under.includes('_') && !under.includes('****'), under);
  assert.deepEqual(back(under), [em(strong(t('ab')))]);
});

test('a bold beside an italic that holds a bold reads back as one bold, not **a****b**', () => {
  const out = toMarkua([p(em(em(strong(t('a'))), strong(strong(t('b')))))]);
  assert.equal(out, '***ab***\n');
  assert.deepEqual(back(out), [em(strong(t('ab')))]);
});

test('a one-letter word after a bold closer in an italic stays as written, so the italic still ends before the next bold', () => {
  const out = toMarkua([p(em(strong(t('cc')), t('é')), strong(t('b')))]);
  assert.equal(out, '***cc**é***b**\n');
  assert.deepEqual(back(out), [em(strong(t('cc')), t('é')), strong(t('b'))]);
});

test('the same in a strike: struck bold a and b, then struck c, read back struck, with no ~~ left over', () => {
  const out = toMarkua([p(em(strike(strong(t('a')), t('b')), strike(t('c'))))]);
  assert.equal(out, '*~~**a**b~~~~c~~*\n');
  assert.deepEqual(back(out), [em(strike(strong(t('a')), t('b')), strike(t('c')))]);
});

test('a span nested too deep cuts only its own words, not a shallow neighbour', () => {
  let deep = t('u');
  for (let i = 0; i < 499; i++) deep = underline(deep);
  const out = toMarkua([p(strong(t('keep')), t(' '), deep)]);
  assert.equal(out, '**keep** u\n');
  assert.deepEqual(back(out), [strong(t('keep')), t(' u')]);
});

test('a deep bold joined to a shallow one keeps each child at its own depth, so the shallow words stay', () => {
  for (const [n, words] of [[498, 'u'], [700, 'Nested too deep to show']]) {
    let deep = strong(t('u'));
    for (let i = 0; i < n; i++) deep = underline(deep);
    const out = toMarkua([p(strong(em(t('keep'))), deep)]);
    assert.ok(out.includes('keep'), out);
    assert.equal(inlineText(back(out)), `keep${words}`);
  }
  const out = toMarkua([p(strong(em(t('keep'))), (() => { let d = strong(t('u')); for (let i = 0; i < 498; i++) d = underline(d); return d; })())]);
  assert.equal(out, '***keep*u**\n');
  assert.deepEqual(back(out), [strong(em(t('keep')), t('u'))]);
});

test('words at the depth cut join no shallow neighbour, so they are cut, not written beside it', () => {
  const U = (n, node) => {
    for (let i = 0; i < n; i++) node = underline(node);
    return node;
  };
  const cut = 'Nested too deep to show';
  const cases = [
    [[strong(t('a')), U(499, strong(t('DEEP')))], `**a${cut}**\n`],
    [[U(499, strong(t('DEEP'))), strong(t('a'))], `**${cut}a**\n`],
    [[strong(em(t('a'))), U(499, strong(em(t('DEEP'))))], null],
    [[em(t('a')), U(499, em(t('DEEP')))], `*a${cut}*\n`],
  ];
  for (const [content, want] of cases) {
    const out = toMarkua([p(...content)]);
    if (want) assert.equal(out, want);
    assert.ok(!out.includes('DEEP'), out);
    assert.ok(inlineText(back(out)).includes(cut), out);
    assert.ok(inlineText(back(out)).includes('a'), out);
  }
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

test('a deep nest of italic, bold, strike and underline in turn is written in linear time, each mark once', () => {
  const kinds = [em, strong, strike, underline];
  const nest = (n) => {
    let node = t('core');
    for (let i = 0; i < n; i++) node = kinds[i % 4](t(`a${i} `), node, t(` b${i}`));
    return [p(node)];
  };
  assert.equal(toMarkua(nest(8)), 'a7 ~~a6 **a5 *a4 a3 a2 a1 a0 core b0 b1 b2 b3 b4* b5** b6~~ b7\n');
  // 400 levels of long words, under the depth cut: every word written, each mark opened once.
  const N = 400;
  const long = nest(N);
  let node = long[0].content[0];
  for (let i = 0; i < N; i++, node = node.children[1]) {
    node.children[0].value = `${'a'.repeat(200)} `;
    node.children[2].value = ` ${'b'.repeat(200)}`;
  }
  const out = underBudget(250, () => toMarkua(long));
  assert.equal(out.length, N * 402 + 'core'.length + '~~***'.length * 2 + 1);
  assert.equal((out.match(/\*\*|~~/g) ?? []).length, 4);
});
