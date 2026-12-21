// fromBBCode reads a [code] that is a paragraph's first word, with nothing after its [/code] on the
// line, as a code block. A paragraph or quote that starts with inline code alone on its line is
// written with a zero-width space before it, and the reader drops that space, so the inline code
// reads back inline, in its paragraph, not as a code block.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromBBCode, toBBCode } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const Z = '​';
const back = (blocks) => fromBBCode(toBBCode({ blocks })).doc.blocks;

test('a paragraph of only inline code reads back as that paragraph, not a code block', () => {
  assert.equal(toBBCode({ blocks: [p(t('npm test', ['code']))] }), `${Z}[code]npm test[/code]\n`);
  assert.deepEqual(back([p(t('npm test', ['code']))]), [p({ type: 'code', value: 'npm test' })]);
});

test('inline code then a line break and words reads back as one paragraph', () => {
  assert.deepEqual(back([p(t('a', ['code']), t('\nmore'))]), [p({ type: 'code', value: 'a' }, t('\nmore'))]);
});

test('inline code in an emoji or astral words reads back whole', () => {
  assert.deepEqual(back([p(t('😀 x', ['code']))]), [p({ type: 'code', value: '😀 x' })]);
});

test('a quote that starts with inline code alone on its line reads back as that quote', () => {
  assert.deepEqual(back([{ type: 'blockquote', content: [t('a', ['code'])] }]), [{ type: 'blockquote', content: [{ type: 'code', value: 'a' }] }]);
  assert.deepEqual(back([{ type: 'blockquote', content: [t('a', ['code'])], cite: 'N' }]), [{ type: 'blockquote', content: [{ type: 'code', value: 'a' }], cite: 'N' }]);
});

test("a doc's own zero-width space before inline code is kept", () => {
  assert.deepEqual(back([p(t(Z), t('a', ['code']))]), [p(t(Z), { type: 'code', value: 'a' })]);
});

test('a code block still reads back as a code block, and inline code with words after it gets no space', () => {
  assert.equal(toBBCode({ blocks: [{ type: 'code', value: 'a' }] }), '[code]a[/code]\n');
  assert.deepEqual(back([{ type: 'code', value: 'a' }]), [{ type: 'code', value: 'a' }]);
  assert.equal(toBBCode({ blocks: [p(t('a', ['code']), t(' b'))] }), '[code]a[/code] b\n');
  assert.equal(fromBBCode('[code]a[/code]\n').doc.blocks[0].type, 'code');
});

test('a list item and a paragraph after words keep their inline code with no space', () => {
  assert.equal(toBBCode({ blocks: [{ type: 'list', items: [[t('a', ['code'])]] }] }), '[list]\n[*][code]a[/code]\n[/list]\n');
  assert.deepEqual(back([p(t('x')), p(t('a', ['code']))]), [p(t('x')), p({ type: 'code', value: 'a' })]);
});

test('many paragraphs of inline code are written and read in linear time', () => {
  const blocks = Array.from({ length: 20000 }, (_, i) => p(t(`c${i}`, ['code'])));
  const src = underBudget(300, () => toBBCode({ blocks }));
  const read = underBudget(600, () => fromBBCode(src).doc.blocks);
  assert.equal(read.length, 20000);
  assert.ok(read.every((b) => b.type === 'paragraph'));
  const long = `${Z.repeat(50000)}[code]${'x'.repeat(50000)}[/code]\n`;
  assert.equal(underBudget(200, () => fromBBCode(long).doc.blocks).length, 1);
  const wide = p(...Array.from({ length: 20000 }, (_, i) => t(`w${i} `, i % 2 ? ['code'] : undefined)));
  assert.equal(underBudget(300, () => back([wide])).length, 1);
});

test("a doc's own zero-width space on the line above inline code is kept", () => {
  assert.equal(toBBCode({ blocks: [p(t(`${Z}\n`), t('x', ['code']))] }), `${Z}\n[code]x[/code]\n`);
  assert.deepEqual(back([p(t(`${Z}\n`), t('x', ['code']))]), [p(t(`${Z}\n`), { type: 'code', value: 'x' })]);
  assert.deepEqual(fromBBCode(`${Z}\n[code]x[/code]\n`).doc.blocks, [p(t(`${Z}\n`), { type: 'code', value: 'x' })]);
});

test('a list item or callout whose first block is a paragraph of inline code gets no zero-width space', () => {
  const item = { type: 'list', items: [{ content: [t('parent')], children: [p(t('x', ['code']))] }] };
  const s = toBBCode({ blocks: [item] });
  assert.equal(s, '[list]\n[*]parent\n[code]x[/code]\n[/list]\n');
  assert.ok(!JSON.stringify(fromBBCode(s).doc).includes('\\u200b') && !JSON.stringify(fromBBCode(s).doc).includes(Z));
  const box = { type: 'callout', tone: 'info', content: [t('words')], slots: { body: [p(t('x', ['code']))] } };
  const c = toBBCode({ blocks: [box] });
  assert.ok(!c.includes(Z), c);
  assert.ok(!JSON.stringify(fromBBCode(c).doc).includes(Z));
});

test('a long zero-width run before many empty [code] tags on one line is read in linear time', () => {
  const n = 60000;
  const src = `${Z.repeat(n)}${`[code][/code]${' '.repeat(200)}`.repeat(n)}`;
  const read = underBudget(250, () => fromBBCode(src));
  assert.equal(read.doc.blocks.length, 1);
  assert.deepEqual(read.notices, []);
});
