// toLatex writes a callout as a framed box led by its label in bold: \textbf{Warning:} or
// \textbf{Warning — Title:}. fromLatex reads that label back as the callout's tone and title, so a
// warning reads back a warning with its title, not an info callout with "Warning — Title:" in its words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromLatex, toLatex } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const back = (blocks) => fromLatex(toLatex({ blocks })).doc.blocks;

test('each tone a callout names reads back as that tone, its label not left in its words', () => {
  for (const tone of ['info', 'success', 'warning', 'danger', 'neutral', 'loss', 'peace']) {
    assert.deepEqual(back([{ type: 'callout', tone, content: [t('Mind the gap')] }]), [{ type: 'callout', tone, content: [t('Mind the gap')] }], tone);
  }
});

test('a callout title reads back as its title, a colon, a dash or & in it kept', () => {
  assert.deepEqual(back([{ type: 'callout', tone: 'warning', title: 'Heads up', content: [t('hot')] }]), [{ type: 'callout', tone: 'warning', title: 'Heads up', content: [t('hot')] }]);
  assert.deepEqual(back([{ type: 'callout', tone: 'danger', title: 'Step 2: a — b & c', content: [t('x')] }]), [{ type: 'callout', tone: 'danger', title: 'Step 2: a — b & c', content: [t('x')] }]);
});

test('an alias tone reads back as the tone toLatex labels it', () => {
  assert.deepEqual(back([{ type: 'callout', tone: 'tip', content: [t('x')] }]), [{ type: 'callout', tone: 'success', content: [t('x')] }]);
  assert.deepEqual(back([{ type: 'callout', tone: 'caution', content: [t('x')] }]), [{ type: 'callout', tone: 'danger', content: [t('x')] }]);
});

test('marked, emoji and empty words after the label, and body blocks, read back as written', () => {
  assert.deepEqual(back([{ type: 'callout', tone: 'warning', content: [t('bold', ['bold']), t(' then 😀 plain')] }]), [
    { type: 'callout', tone: 'warning', content: [{ type: 'strong', children: [t('bold')] }, t(' then 😀 plain')] },
  ]);
  assert.deepEqual(back([{ type: 'callout', tone: 'success', title: 'Done', content: [] }]), [{ type: 'callout', tone: 'success', title: 'Done', content: [] }]);
  assert.deepEqual(back([{ type: 'callout', tone: 'danger', content: [t('lead')], slots: { body: [{ type: 'paragraph', content: [t('more')] }] } }]), [
    { type: 'callout', tone: 'danger', content: [t('lead')], slots: { body: [{ type: 'paragraph', content: [t('more')] }] } },
  ]);
});

test('a framed box led by other bold words is an info callout that keeps them', () => {
  const read = (tex) => fromLatex(tex).doc.blocks;
  assert.deepEqual(read('\\begin{framed}\n\\textbf{Note:} hi\n\\end{framed}'), [{ type: 'callout', tone: 'info', content: [{ type: 'strong', children: [t('Note:')] }, t(' hi')] }]);
  assert.deepEqual(read('\\begin{framed}\n\\textbf{Warning} hi\n\\end{framed}'), [{ type: 'callout', tone: 'info', content: [{ type: 'strong', children: [t('Warning')] }, t(' hi')] }]);
  assert.deepEqual(read('\\begin{framed}\nWarning: hi\n\\end{framed}'), [{ type: 'callout', tone: 'info', content: [t('Warning: hi')] }]);
});

test('a long title and 2 000 callouts read back in linear time', () => {
  const title = `${'a — '.repeat(20000)}end`;
  const [one] = underBudget(400, () => back([{ type: 'callout', tone: 'warning', title, content: [t('x')] }]));
  assert.equal(one.tone, 'warning');
  assert.equal(one.title, title);
  const many = Array.from({ length: 2000 }, (_, i) => ({ type: 'callout', tone: i % 2 ? 'danger' : 'success', title: `T${i}`, content: [t(`w${i}`)] }));
  const read = underBudget(800, () => back(many));
  assert.deepEqual(read, many);
});
