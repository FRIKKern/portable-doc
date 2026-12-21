// SPDX-License-Identifier: Apache-2.0
// toTypst: inline code keeps a no-break space inside it. Code is written on one line with its white-space
// runs folded to one space, and the fold used \s, which takes a no-break space (and the other Unicode
// spaces) too: code of 10, a no-break space and kg read back as 10, a plain space and kg. Only ASCII white
// space and line ends fold now in backtick code; spaces at the code's edges go beside it as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTypst } from './typst-import.js';
import { toTypst } from './typst.js';

const t = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value });
const p = (...content) => ({ type: 'paragraph', content });
const read = (s) => fromTypst(s).doc.blocks;

test('a no-break space inside inline code is written and reads back as itself', () => {
  for (const v of ['10 kg', '10 kg', 'a　b', 'a b']) {
    const doc = [p(t('see '), code(v), t(' here'))];
    assert.equal(toTypst(doc), `see \`${v}\` here\n`);
    assert.deepEqual(read(toTypst(doc)), doc);
  }
});

test('ASCII white space and line ends in inline code still fold to one space, edges beside it', () => {
  assert.equal(toTypst([p(code('a  b'))]), '`a b`\n');
  assert.equal(toTypst([p(code('a\n\tb'))]), '`a b`\n');
  assert.equal(toTypst([p(code('a b'))]), '`a b`\n');
  assert.equal(toTypst([p(t('x'), code(' a '), t('y'))]), 'x `a` y\n');
  assert.equal(toTypst([p(t('x'), code(' a'), t('y'))]), 'x `a`y\n');
  assert.equal(toTypst([p(t('x'), code('   '), t('y'))]), 'x y\n');
});

test('inline code of a long run of spaces and no-break spaces is written in linear time', () => {
  const v = `a${'  '.repeat(100_000)}b`;
  const out = underBudget(500, () => toTypst([p(code(v))]));
  assert.equal(out, `\`a${'  '.repeat(100_000)}b\`\n`);
});
