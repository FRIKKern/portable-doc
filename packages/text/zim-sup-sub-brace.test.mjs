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
const link = { type: 'link', href: 'https://example.com/x' };
// Every leaf read back with the marks, node types and link targets above it, flattened.
const leaves = (nodes, above = []) =>
  nodes.flatMap((n) =>
    n.type === 'text' ? [[n.value, [...above, ...(n.marks ?? [])].sort().join(',')]]
    : n.type === 'code' ? [[n.value, [...above, 'code'].sort().join(',')]]
    : n.type === 'link' ? leaves(n.children, [...above, `link:${n.href}`])
    : leaves(n.children ?? [], [...above, n.type]),
  );
const read = (src) => fromZim(src).doc;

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

  test(`an @ that opens a ${mark} piece after a } is no tag: the doc gets no meta.tags`, () => {
    const out = write(t('x '), t('a}@alice', [mark]));
    const doc = read(out);
    assert.equal(doc.meta?.tags, undefined);
    assert.equal(words(out), 'x a}@alice');
    assert.deepEqual(leaves(doc.blocks[0].content), [['x ', ''], ['a', mark], ['}', ''], ['@alice', mark]]);
  });

  test(`a bold inside or outside a ${mark} holding a } stays bold, never its ** as words`, () => {
    // Bold inside the mark: each piece is bold whole. Zim's ${open}…} reads its words plain, so the bold of the
    // sup pieces is not read back (as for any bold in a ${mark}); the } between them is read bold.
    const inside = write(t('x '), t('a}b', [mark, 'strong']));
    assert.equal(inside, `x ${open}**a**}**}**${open}**b**}\n`);
    assert.deepEqual(leaves(read(inside).blocks[0].content), [['x ', ''], ['a', mark], ['}', 'strong'], ['b', mark]]);
    // Bold outside the mark: one bold around the pieces.
    const outside = write(t('x '), t('a}b', ['strong', mark]));
    assert.equal(outside, `x **${open}a}}${open}b}**\n`);
    assert.deepEqual(leaves(read(outside).blocks[0].content), [['x ', ''], ['a', ['strong', mark].sort().join(',')], ['}', 'strong'], ['b', ['strong', mark].sort().join(',')]]);
  });

  test(`a linked ${mark} holding a } is whole links, never its [[ ]] or address as words`, () => {
    const out = write(t('x '), t('a}b', [mark, link]));
    assert.equal(out, `x ${open}[[https://example.com/x|a]]}[[https://example.com/x|}]]${open}[[https://example.com/x|b]]}\n`);
    const got = leaves(read(out).blocks[0].content);
    assert.equal(got.map(([v]) => v).join(''), 'x a}b');
    assert.ok(got.every(([v]) => !v.includes('[[') && !v.includes(']]') && !v.includes('https:')), JSON.stringify(got));
    assert.deepEqual(got[2], ['}', 'link:https://example.com/x']);
  });

  test(`a ${mark} holding no } is written as before`, () => {
    assert.equal(write(t('m'), t('2', [mark])), `m${open}2}\n`);
  });

  test(`a long ${mark} run of } and words writes in linear time`, () => {
    const v = 'a}'.repeat(10000);
    const out = underBudget(1000, () => write(t(v, [mark])));
    assert.equal(words(out), v);
  });
}
