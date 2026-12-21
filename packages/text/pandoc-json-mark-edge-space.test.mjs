// SPDX-License-Identifier: Apache-2.0
// fromPandocJson: a Space at the edge of a mark's or a link's words goes beside it, not away, so a, then
// bold " b ", then c reads back as a, bold b and c with their spaces, not as the words abc. pandoc writes
// such a Space for a<b> b </b>c, and toPandocJson writes one for words whose mark holds their spaces.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromPandocJson } from './pandoc-json-import.js';
import { toPandocJson } from './pandoc-json.js';

const t = (value) => ({ type: 'text', value });
const m = (value, marks) => ({ type: 'text', value, marks });
const s = (c) => ({ t: 'Str', c });
const SP = { t: 'Space' };
const ast = (blocks) => JSON.stringify({ 'pandoc-api-version': [1, 23, 1], meta: {}, blocks });
const read = (...c) => fromPandocJson(ast([{ t: 'Para', c }])).doc.blocks;
const back = (...content) => fromPandocJson(toPandocJson({ blocks: [{ type: 'paragraph', content }] })).doc.blocks;
const words = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : words(n.children ?? []))).join('');

test('a Space at the edge of a Strong, an Emph, an Underline or a Strikeout goes beside it, and the words keep their spaces', () => {
  assert.deepEqual(read(s('a'), { t: 'Strong', c: [SP, s('b'), SP] }, s('c')), [{ type: 'paragraph', content: [t('a '), { type: 'strong', children: [t('b')] }, t(' c')] }]);
  assert.deepEqual(read(s('a'), { t: 'Emph', c: [SP, s('b')] }), [{ type: 'paragraph', content: [t('a '), { type: 'em', children: [t('b')] }] }]);
  assert.deepEqual(read({ t: 'Underline', c: [s('b'), SP] }, s('c')), [{ type: 'paragraph', content: [{ type: 'underline', children: [t('b')] }, t(' c')] }]);
  assert.deepEqual(read(s('a'), { t: 'Strikeout', c: [{ t: 'SoftBreak' }, s('b')] }), [{ type: 'paragraph', content: [t('a '), { type: 'strikethrough', children: [t('b')] }] }]);
  // A mark of only a Space is that space; a paragraph's own edges are still trimmed.
  assert.deepEqual(read(s('a'), { t: 'Strong', c: [SP] }, s('b')), [{ type: 'paragraph', content: [t('a b')] }]);
  assert.deepEqual(read({ t: 'Strong', c: [SP, s('b'), SP] }), [{ type: 'paragraph', content: [{ type: 'strong', children: [t('b')] }] }]);
  // A space inside the words stays inside the mark.
  assert.deepEqual(read(s('a'), SP, { t: 'Strong', c: [s('b'), SP, s('c')] }), [{ type: 'paragraph', content: [t('a '), { type: 'strong', children: [t('b c')] }] }]);
});

test('a Space at the edge of nested marks goes beside the outermost one', () => {
  assert.deepEqual(read(s('a'), { t: 'Strong', c: [{ t: 'Emph', c: [SP, s('b'), SP] }] }, s('c')), [
    { type: 'paragraph', content: [t('a '), { type: 'strong', children: [{ type: 'em', children: [t('b')] }] }, t(' c')] },
  ]);
  assert.deepEqual(read(s('a'), { t: 'Strong', c: [s('b'), { t: 'Emph', c: [s('c'), SP] }] }, s('d')), [
    { type: 'paragraph', content: [t('a'), { type: 'strong', children: [t('b'), { type: 'em', children: [t('c')] }] }, t(' d')] },
  ]);
  // Inline code at the mark's edge holds its own spaces: none of them moves.
  assert.deepEqual(read(s('a'), { t: 'Strong', c: [{ t: 'Code', c: [['', [], []], ' x '] }] }, s('c')), [
    { type: 'paragraph', content: [t('a'), { type: 'strong', children: [{ type: 'code', value: ' x ' }] }, t('c')] },
  ]);
});

test("a Space at the edge of a link's words goes beside the link; a link of only spaces is its address, the space beside it", () => {
  const link = (...c) => ({ t: 'Link', c: [['', [], []], c, ['https://example.com/', '']] });
  assert.deepEqual(read(s('see'), link(SP, s('here'), SP), s('now')), [
    { type: 'paragraph', content: [t('see '), { type: 'link', href: 'https://example.com/', children: [t('here')] }, t(' now')] },
  ]);
  assert.deepEqual(read(s('a'), link(SP), s('b')), [
    { type: 'paragraph', content: [t('a '), { type: 'link', href: 'https://example.com/', children: [t('https://example.com/')] }, t('b')] },
  ]);
  // A link with a refused address is its words, its spaces kept.
  assert.deepEqual(read(s('a'), { t: 'Link', c: [['', [], []], [SP, s('w'), SP], ['javascript:alert(1)', '']] }, s('b')), [{ type: 'paragraph', content: [t('a w b')] }]);
});

test('words toPandocJson writes with their spaces in a mark read back with those spaces: emoji, surrogate pairs and links too', () => {
  for (const content of [
    [t('a'), m(' b ', ['bold']), t('c')],
    [t('a '), m('b ', ['italic']), t('c')],
    [t('😀'), m(' 𝒳 ', ['bold', 'italic']), t('😀')],
    [t('a'), m(' w ', [{ type: 'link', attrs: { href: 'https://example.com/' } }]), t('b')],
    [t('a'), m(' w ', ['bold', { type: 'link', attrs: { href: 'https://example.com/' } }]), t('b')],
  ]) {
    const blocks = back(...content);
    assert.equal(validate({ blocks }).ok, true, JSON.stringify(content));
    assert.equal(words(blocks[0].content), words(content), JSON.stringify(content));
  }
  assert.deepEqual(back(t('a'), m(' b ', ['bold']), t('c')), [{ type: 'paragraph', content: [t('a '), { type: 'strong', children: [t('b')] }, t(' c')] }]);
});

test('a paragraph of many marks each with a Space at its edges, and marks nested deep, read in linear time', () => {
  const many = Array.from({ length: 20_000 }, () => ({ t: 'Strong', c: [SP, s('b'), SP] }));
  const { doc } = underBudget(250, () => fromPandocJson(ast([{ t: 'Para', c: many }])));
  assert.equal(doc.blocks[0].content.length, 2 * 20_000 - 1);
  assert.equal(words(doc.blocks[0].content) === ' b '.repeat(20_000).trim(), true);
  // Marks in marks, each with a Space at both edges.
  let deep = s('x');
  for (let i = 0; i < 40; i++) deep = { t: i % 2 ? 'Strong' : 'Emph', c: [SP, deep, SP] };
  const nested = Array.from({ length: 500 }, () => deep);
  const out = underBudget(250, () => fromPandocJson(ast([{ t: 'Para', c: nested }])));
  assert.equal(words(out.doc.blocks[0].content).split(' ').filter(Boolean).length, 500);
});

test('a node named like an Object property, constructor, __proto__ or toString, is no mark but its words', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    const { doc } = fromPandocJson(ast([{ t: 'Para', c: [s('a'), { t: name, c: [s('b')] }] }]));
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('ab')] }], name);
    assert.equal(validate({ blocks: doc.blocks }).ok, true, name);
  }
});
