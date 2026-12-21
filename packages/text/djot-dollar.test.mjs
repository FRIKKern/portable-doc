// SPDX-License-Identifier: Apache-2.0
// toDjot: words that end in $ just before a code span end in \$. Djot reads $`x` as inline maths and $$`x`
// as display maths, so "costs $" then code 5 read back as "costs " and code 5, the $ gone, and a paragraph
// of just $ then code read back as an equation block. The Djot reader reads \$ as a $.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDjot } from './djot-import.js';
import { toDjot } from './writers/djot.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const code = (value) => ({ type: 'code', value });
const p = (...content) => ({ type: 'paragraph', content });
const back = (content) => fromDjot(toDjot([p(...content)])).doc.blocks;

test('words ending in $ before a code span read back with their $, and the span as code', () => {
  assert.equal(toDjot([p(t('costs $'), code('5'))]), 'costs \\$`5`\n');
  assert.deepEqual(back([t('costs $'), code('5')]), [p(t('costs $'), code('5'))]);
  assert.deepEqual(back([t('costs $'), t('5', 'code'), t(' each')]), [p(t('costs $'), code('5'), t(' each'))]);
});

test('a paragraph of just $ then code reads back as that paragraph, not as an equation', () => {
  assert.equal(toDjot([p(t('$'), code('x'))]), '\\$`x`\n');
  assert.deepEqual(back([t('$'), code('x')]), [p(t('$'), code('x'))]);
});

test('$$ before a code span keeps both, never display maths', () => {
  assert.equal(toDjot([p(t('a$$'), code('x'), t(' b'))]), 'a$\\$`x` b\n');
  assert.deepEqual(back([t('a$$'), code('x'), t(' b')]), [p(t('a$$'), code('x'), t(' b'))]);
});

test('a backslash before the last $ stays a backslash', () => {
  assert.equal(toDjot([p(t('a\\$'), code('n'))]), 'a\\\\\\$`n`\n');
  assert.deepEqual(back([t('a\\$'), code('n')]), [p(t('a\\$'), code('n'))]);
});

test('a $ inside a mark, before code or with code after it, reads back as written', () => {
  assert.deepEqual(back([t('em $', 'em'), code('x')]), [p({ type: 'em', children: [t('em $')] }, code('x'))]);
  assert.deepEqual(back([{ type: 'em', children: [t("'$"), code('q|z'), t('~/')] }]), [p({ type: 'em', children: [t("'$"), code('q|z'), t('~/')] })]);
});

test('a $ not at the end of its words is written as it stands', () => {
  assert.equal(toDjot([p(t('5$ off, $5 on'), code('x'))]), '5$ off, $5 on`x`\n');
  assert.equal(toDjot([p(t('US$ 5'))]), 'US$ 5\n');
  assert.deepEqual(back([t('5$ off, $5 on'), code('x')]), [p(t('5$ off, $5 on'), code('x'))]);
});

test('many $-ending words beside code spans write and read back in linear time', () => {
  const N = 20000;
  const content = Array.from({ length: N }, (_, i) => [t(`w${i}$`), code('c')]).flat();
  const out = underBudget(250, () => toDjot([p(...content)]));
  assert.equal(out.split('\\$`c`').length - 1, N);
  const blocks = underBudget(500, () => fromDjot(out).doc.blocks);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].content.filter((n) => n.type === 'code').length, N);
  assert.equal(blocks[0].content.filter((n) => n.type === 'text' && n.value.endsWith('$')).length, N);
});
