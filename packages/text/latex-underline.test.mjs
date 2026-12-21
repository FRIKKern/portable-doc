// toLatex writes underlined words as \uline{…} (ulem, which the preamble already loads for \sout),
// and fromLatex reads \uline back as underline, so underline is no longer dropped on the way out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromLatex, toLatex } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const body = (...blocks) => toLatex(blocks, { body: true }).trimEnd();
const back = (tex) => fromLatex(tex).doc.blocks;

test('an underlined leaf is written \\uline{…}', () => {
  assert.equal(body(p(t('a '), t('key', ['underline']), t(' b'))), 'a \\uline{key} b');
});

test('an underline node is written \\uline{…}', () => {
  assert.equal(body(p({ type: 'underline', children: [t('key')] })), '\\uline{key}');
});

test('underline sits with bold, a link and escaped characters', () => {
  assert.equal(body(p(t('x_{y}', ['bold', 'underline']))), '\\textbf{\\uline{x\\_\\{y\\}}}');
  assert.equal(body(p(t('go', ['underline', { type: 'link', attrs: { href: 'https://e.x/a' } }]))), '\\href{https://e.x/a}{\\uline{go}}');
});

test('underlined words read back as underline, a full document too', () => {
  assert.deepEqual(back(body(p(t('a '), t('key', ['underline']), t(' b')))), [
    { type: 'paragraph', content: [{ type: 'text', value: 'a ' }, { type: 'underline', children: [{ type: 'text', value: 'key' }] }, { type: 'text', value: ' b' }] },
  ]);
  const doc = toLatex({ blocks: [p(t('😀 ü', ['underline']))] });
  assert.match(doc, /\\usepackage\[normalem\]\{ulem\}/);
  assert.deepEqual(back(doc), [{ type: 'paragraph', content: [{ type: 'underline', children: [{ type: 'text', value: '😀 ü' }] }] }]);
});

test('bold underlined words read back with both marks', () => {
  assert.deepEqual(back(body(p(t('k', ['bold', 'underline'])))), [
    { type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'underline', children: [{ type: 'text', value: 'k' }] }] }] },
  ]);
});

test('\\uline and \\underline both read as underline', () => {
  for (const cmd of ['uline', 'underline']) {
    assert.deepEqual(back(`\\${cmd}{w}`), [{ type: 'paragraph', content: [{ type: 'underline', children: [{ type: 'text', value: 'w' }] }] }]);
  }
});

test('many underlined runs are written and read back in linear time', () => {
  const n = 20000;
  const content = Array.from({ length: n }, (_, i) => t(i % 2 ? ' ' : 'w', i % 2 ? undefined : ['underline']));
  const tex = underBudget(400, () => body(p(...content)));
  assert.equal(tex.split('\\uline{w}').length - 1, n / 2);
  const blocks = underBudget(800, () => back(tex));
  assert.equal(blocks[0].content.filter((c) => c.type === 'underline').length, n / 2);
});

test('a leaf of 50 000 spaces under 50 000 underline marks is written in linear time', () => {
  const marks = Array.from({ length: 50000 }, () => 'underline');
  assert.equal(underBudget(200, () => body(p(t('a'), t(' '.repeat(50000), marks), t('b')))), `a${' '.repeat(50000)}b`);
  const tex = underBudget(200, () => body(p(t(`${' '.repeat(50000)}w`, marks))));
  assert.equal(tex, `${'\\uline{'.repeat(50000)}${' '.repeat(50000)}w${'}'.repeat(50000)}`.trimEnd());
});
