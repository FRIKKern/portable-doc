// toZim: Zim closes ^{sup} and _{sub} at the first } and has no escape for one, so a } in a sup or sub's
// words is written between two runs of the mark, outside it. Written raw, sup a}b was ^{a}b}: fromZim read
// sup a, then the words }b} with a stray } after them, a brace the doc never held.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromZim } from './zim-import.js';
import { toZim } from './zim.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const body = (out) => out.split('\n\n').slice(1).join('\n\n');
const write = (...content) => body(toZim({ blocks: [{ type: 'paragraph', content }] }));
const runs = (src) => fromZim(src).doc.blocks[0].content.map((n) => [n.value, (n.marks ?? []).join(',')]);
const words = (src) => runs(src).map(([v]) => v).join('');

for (const mark of ['sup', 'sub']) {
  const open = mark === 'sup' ? '^{' : '_{';
  test(`a } in a ${mark}'s words is written outside the mark, and reads back with no stray }`, () => {
    const out = write(t('x '), t('a}b', [mark]), t(' y'));
    assert.equal(out, `x ${open}a}}${open}b} y\n`);
    assert.deepEqual(runs(out), [['x ', ''], ['a', mark], ['}', ''], ['b', mark], [' y', '']]);
    assert.equal(words(out), 'x a}b y');
  });

  test(`a } at either end of a ${mark}'s words, or two side by side, keeps every word and no more`, () => {
    for (const v of ['}a', 'a}', 'a}}b', '}', 'H}2}O']) assert.equal(words(write(t('x '), t(v, [mark]), t(' y'))), `x ${v} y`, v);
    assert.deepEqual(runs(write(t(`a}`, [mark]), t(' y'))), [['a', mark], ['} y', '']]);
  });

  test(`a ${mark} holding no } is written as before`, () => {
    assert.equal(write(t('m'), t('2', [mark])), `m${open}2}\n`);
  });

  test(`a long ${mark} run of } and words writes in linear time`, () => {
    const v = 'a}'.repeat(20000);
    const out = underBudget(1000, () => write(t(v, [mark])));
    assert.equal(words(out), v);
  });
}
