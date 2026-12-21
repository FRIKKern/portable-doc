// toTid: TiddlyWiki reads a table cell's opening ^ or , as its top or bottom alignment and drops the
// character, so a cell whose words start with one writes it as an entity and shows it as written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toTid } from './tid.js';

const t = (value) => ({ type: 'text', value });
const tid = (rows, head = []) => toTid([{ type: 'table', head, rows }], { body: true });

test('a cell starting with a comma keeps the comma', () => {
  assert.equal(tid([[[t(', then more')], [t('b')]]]), '|&#44; then more|b|\n');
  assert.equal(tid([[[t('a')], [t(',x')]]], [[t(',h')], [t('k')]]), '|&#44;h|k|h\n|a|&#44;x|\n');
});

test('a comma that opens a head cell mark does not make the cell a head cell', () => {
  assert.equal(tid([[[t(',!x')]]]), '|&#44;!x|\n');
});

test('a cell starting with a caret, an exclamation mark or neither is written as before', () => {
  assert.equal(tid([[[t('^x')], [t('!1')], [t('a, b')]]]), '|&#94;x|&#33;1|a, b|\n');
});

const mark = (value, m) => ({ type: 'text', value, marks: [m] });

test('a cell opening with a superscript or subscript keeps its marks as written', () => {
  assert.equal(tid([[[mark('up', 'sup')], [t('z')]]]), '|^^up^^|z|\n');
  assert.equal(tid([[[mark('dn', 'sub')], [t('z')]]]), '|,,dn,,|z|\n');
  assert.equal(tid([[[mark('up', 'sup'), t(' tail')], [t('z')]]]), '|^^up^^ tail|z|\n');
  // The same in a head cell.
  assert.equal(tid([[[t('a')]]], [[mark('up', 'sup')], [mark('dn', 'sub')]]), '|^^up^^|,,dn,,|h\n|a| |\n');
});

test('a caret or comma TiddlyWiki would read as alignment is escaped, twins written as text too', () => {
  assert.equal(tid([[[t('^!x')], [t('^^x')], [t(',,x')]]]), '|&#94;!x|&#94;&#94;x|&#44;&#44;x|\n');
  assert.equal(tid([[[t('a')]]], [[t('^h')], [t(',h')]]), '|&#94;h|&#44;h|h\n|a| |\n');
});

test('a subscript comma or a superscript caret is written inside its marks as an entity', () => {
  assert.equal(tid([[[mark(',', 'sub')], [t('z')]]]), '|,,&#44;,,|z|\n');
  assert.equal(tid([[[mark('^', 'sup')], [t('z')]]]), '|^^&#94;^^|z|\n');
  // Mid-paragraph too: a run ending in a comma beside a subscript.
  assert.equal(toTid([{ type: 'paragraph', content: [t('a,'), mark('x', 'sub')] }], { body: true }), 'a&#44;,,x,,\n');
});

test('two runs that meet at a comma or a caret do not join into a mark', () => {
  assert.equal(tid([[[t(','), t(',x')], [t('z')]]]), '|&#44;&#44;x|z|\n');
  assert.equal(tid([[[t('^'), t('^x')], [t('z')]]]), '|&#94;&#94;x|z|\n');
});
