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
