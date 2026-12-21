// A bare address toAsciiDoc writes reads back whole: fromAsciiDoc reads one as written, escapes and
// all, so a ^ ~ or + of the doc's own inside it is written as is, not \^ \~ or &#43;, which used to
// stay in the link (see http://x.y\~a~). The same character outside an address is still escaped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromAsciiDoc, toAsciiDoc } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'doc', blocks: [{ type: 'paragraph', content }] });
const back = (doc) => fromAsciiDoc(toAsciiDoc(doc)).doc.blocks[0].content;
const link = (href) => ({ type: 'link', href, children: [t(href)] });

test('a ~ or ^ pair in a bare address is written as is and reads back in the link', () => {
  assert.equal(toAsciiDoc(para(t('see http://x.y/~a~'))), 'see http://x.y/~a~\n');
  assert.deepEqual(back(para(t('see http://x.y/~a~ now'))), [t('see '), link('http://x.y/~a~'), t(' now')]);
  assert.deepEqual(back(para(t('see http://x.y/^a^'))), [t('see '), link('http://x.y/^a^')]);
});

test('a ++ pair in a bare address reads back as ++, not &#43;', () => {
  assert.equal(toAsciiDoc(para(t('see http://x.y/c++a++'))), 'see http://x.y/c++a++\n');
  assert.deepEqual(back(para(t('see http://x.y/c++a++'))), [t('see '), link('http://x.y/c++a++')]);
});

test('the same marks outside the address are still escaped and read back as text', () => {
  const doc = para(t('H~2~O at http://x.y/~u/ and x^2^'));
  assert.equal(toAsciiDoc(doc), 'H\\~2~O at http://x.y/~u/ and x\\^2^\n');
  assert.deepEqual(back(doc), [t('H~2~O at '), link('http://x.y/~u/'), t(' and x^2^')]);
});

test('an address in bold keeps its ~ pair', () => {
  const doc = para(t('see '), { type: 'strong', children: [t('http://x.y/~a~')] }, t(' z'));
  assert.deepEqual(back(doc), [t('see '), { type: 'strong', children: [link('http://x.y/~a~')] }, t(' z')]);
});

test('many addresses with ~ pairs are written and read back in linear time', () => {
  const words = Array.from({ length: 5000 }, (_, i) => `http://x.y/~u${i}~`).join(' ');
  const out = underBudget(2000, () => back(para(t(words))));
  assert.equal(out.filter((n) => n.type === 'link').length, 5000);
  assert.ok(out.every((n) => n.type !== 'link' || !n.href.includes('\\')));
});
