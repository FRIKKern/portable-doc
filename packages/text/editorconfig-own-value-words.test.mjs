// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromEditorconfig, BAD_VALUE } from './editorconfig-import.js';

const rowsOf = (doc) => doc.blocks.find((b) => b.type === 'table').rows;

for (const [prop, value] of [['end_of_line', 'constructor'], ['end_of_line', '__proto__'], ['charset', 'constructor'], ['charset', '__proto__']]) {
  test(`${prop} = ${value} is not a known value, not words read from Object.prototype`, () => {
    const { doc, notices } = fromEditorconfig(`[*]\n${prop} = ${value}\n`);
    const [row] = rowsOf(doc);
    assert.deepEqual(row[2], [{ type: 'text', value: 'not a known value: editors ignore it' }]);
    assert.equal(notices.filter((k) => k.code === BAD_VALUE).length, 1);
    assert.equal(notices[0].line, 2);
  });
}

test('known values keep their words', () => {
  const { doc, notices } = fromEditorconfig('[*]\nend_of_line = lf\ncharset = utf-8\n');
  assert.deepEqual(rowsOf(doc).map((r) => r[2][0].value), ['LF line endings', 'UTF-8']);
  assert.deepEqual(notices, []);
});
