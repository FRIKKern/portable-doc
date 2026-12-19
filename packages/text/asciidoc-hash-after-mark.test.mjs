// toAsciiDoc and the doc's own # just after an underline or a strike: the mark is written single,
// [.underline]#a#, and a # straight after it made [.underline]#a##, which fromAsciiDoc reads as a mark
// with no end, so the whole span came back as its words. That # is written &#35; now, and the
// mark and the # both read back. Its ; counts as a word, so a mark after it is written double.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromAsciiDoc } from './asciidoc-import.js';
import { toAsciiDoc } from './asciidoc.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const write = (...content) => toAsciiDoc({ blocks: [{ type: 'paragraph', content }] });
const back = (adoc) => fromAsciiDoc(adoc).doc.blocks[0].content;

test('a # just after an underline or a strike is &#35;, and both read back', () => {
  for (const [mark, role] of [['underline', 'underline'], ['strikethrough', 'line-through']]) {
    const out = write(t('x '), t('ab', [mark]), t('#y'));
    assert.equal(out, `x [.${role}]#ab#&#35;y\n`, mark);
    assert.deepEqual(back(out), [t('x '), { type: mark, children: [t('ab')] }, t('#y')], mark);
  }
});

test('a # that ends the line, or has a space after it, reads back outside the mark', () => {
  assert.deepEqual(back(write(t('ab', ['underline']), t('#'))), [{ type: 'underline', children: [t('ab')] }, t('#')]);
  assert.deepEqual(back(write(t('ab', ['strikethrough']), t('# y'))), [{ type: 'strikethrough', children: [t('ab')] }, t('# y')]);
});

test('a mark just after that &#35; is written double, as its ; is a word to the reader', () => {
  const out = write(t('x '), t('a', ['underline']), t('#'), t('b', ['strong']), t('^y'));
  assert.equal(out, 'x [.underline]#a#&#35;**b**^y\n');
  assert.deepEqual(back(out), [t('x '), { type: 'underline', children: [t('a')] }, t('#'), { type: 'strong', children: [t('b')] }, t('^y')]);
});

test('a # after a double mark, or after a word, is written as before', () => {
  assert.equal(write(t('x'), t('ab', ['underline']), t('#y')), 'x[.underline]##ab###y\n');
  assert.equal(write(t('a#b')), 'a#b\n');
  assert.equal(write(t('ab', ['strong']), t('*y')), '*ab**y\n');
});
