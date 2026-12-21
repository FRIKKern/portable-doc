// SPDX-License-Identifier: Apache-2.0
// A no-break space (U+00A0) toMan writes reads back from fromMan as itself, not as a plain space:
// toMan writes it \~, and fromMan folds only roff's own white space, so \~ and \  stay no-break.
import test from 'node:test';
import assert from 'node:assert/strict';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMan } from './man.js';
import { fromMan } from './man-import.js';

const NB = ' ';
const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const back = (blocks) => fromMan(toMan({ blocks })).doc.blocks;

test('toMan writes a no-break space as \\~', () => {
  const out = toMan({ blocks: [{ type: 'paragraph', content: [t(`10${NB}kg`)] }] });
  assert.match(out, /^10\\~kg$/m);
  assert.ok(!out.includes(NB));
});

test('a paragraph with a no-break space, plain and in bold, reads back with it', () => {
  assert.deepEqual(back([{ type: 'paragraph', content: [t(`10${NB}kg and `), t(`5${NB}m`, ['bold'])] }]), [
    { type: 'paragraph', content: [t(`10${NB}kg and `), { type: 'strong', children: [t(`5${NB}m`)] }] },
  ]);
});

test('a no-break space next to an emoji and in italic bold reads back', () => {
  assert.deepEqual(back([{ type: 'paragraph', content: [t(`a${NB}😀${NB}b `), t(`c${NB}d`, ['bold', 'italic'])] }]), [
    { type: 'paragraph', content: [t(`a${NB}😀${NB}b `), { type: 'strong', children: [{ type: 'em', children: [t(`c${NB}d`)] }] }] },
  ]);
});

test('a heading, a list item and table cells keep their no-break spaces', () => {
  assert.deepEqual(back([{ type: 'heading', level: 2, content: [t(`Part${NB}1`)] }]), [{ type: 'heading', level: 2, content: [t(`Part${NB}1`)] }]);
  assert.deepEqual(back([{ type: 'list', items: [[t(`x${NB}y`)]] }]), [{ type: 'list', ordered: false, items: [[t(`x${NB}y`)]] }]);
  const [table] = back([{ type: 'table', head: [`a${NB}b`, 'c'], rows: [[`d${NB}e`, 'f']] }]);
  assert.deepEqual(table.head, [[t(`a${NB}b`)], [t('c')]]);
  assert.deepEqual(table.rows, [[[t(`d${NB}e`)], [t('f')]]]);
});

test('a no-break space at a paragraph edge is kept; ordinary white space is still folded and trimmed', () => {
  assert.deepEqual(back([{ type: 'paragraph', content: [t(`${NB}a  \t b${NB}`)] }]), [{ type: 'paragraph', content: [t(`${NB}a b${NB}`)] }]);
});

test('every plain space at a paragraph edge is trimmed, even where pieces glued together leave more than one', () => {
  assert.deepEqual(fromMan('.PP\n\\fB \\fR a\n').doc.blocks, [{ type: 'paragraph', content: [t('a')] }]);
  assert.deepEqual(fromMan('.PP\na\n.B " "\n').doc.blocks, [{ type: 'paragraph', content: [t('a')] }]);
  assert.deepEqual(fromMan('.SH " \\fB \\fR Name "\n').doc.blocks, [{ type: 'heading', level: 2, content: [t('Name')] }]);
  assert.deepEqual(fromMan(`.PP\n\\fB \\fR\\~a\\~\n.B " "\n`).doc.blocks, [{ type: 'paragraph', content: [t(`${NB}a${NB}`)] }]);
});

test('a paragraph or a list item of only a no-break space between plain ones reads back as that no-break space', () => {
  assert.deepEqual(back([{ type: 'paragraph', content: [t(` ${NB} `)] }]), [{ type: 'paragraph', content: [t(NB)] }]);
  assert.deepEqual(back([{ type: 'list', items: [[t(` ${NB} `)]] }]), [{ type: 'list', ordered: false, items: [[t(NB)]] }]);
});

test('a bold no-break space stays bold, and a code line of one stays code', () => {
  assert.deepEqual(fromMan('.PP\na \\fB\\~\\fR b\n').doc.blocks, [{ type: 'paragraph', content: [t('a '), { type: 'strong', children: [t(NB)] }, t(' b')] }]);
  assert.deepEqual(fromMan('.EX\n\\~\n.EE\n').doc.blocks, [{ type: 'code', value: NB }]);
});

test('a code block of only a no-break space, alone or among plain spaces, is written and reads back', () => {
  assert.deepEqual(back([{ type: 'code', value: NB }]), [{ type: 'code', value: NB }]);
  assert.deepEqual(back([{ type: 'code', value: `  ${NB}  ` }]), [{ type: 'code', value: `  ${NB}  ` }]);
});

test('a wikilink of words edged with no-break spaces keeps them', () => {
  assert.deepEqual(back([{ type: 'paragraph', content: [t('a '), { type: 'wikilink', target: 'x', alias: ` ${NB}b${NB} ` }, t(' c')] }]), [{ type: 'paragraph', content: [t(`a ${NB}b${NB} c`)] }]);
});

test('fromMan reads \\~ and \\(space) as no-break spaces', () => {
  assert.deepEqual(fromMan('.PP\na\\~b c\\ d\n  e\n').doc.blocks, [{ type: 'paragraph', content: [t(`a${NB}b c${NB}d e`)] }]);
});

test('a long paragraph of no-break spaces is written and read in linear time', () => {
  const words = Array.from({ length: 40000 }, (_, i) => `w${i}`).join(`${NB} `);
  const doc = { blocks: [{ type: 'paragraph', content: [t(words)] }] };
  const { doc: back } = underBudget(500, () => fromMan(toMan(doc), { budget: 1e9 }));
  assert.equal(back.blocks[0].content[0].value, words);
});
