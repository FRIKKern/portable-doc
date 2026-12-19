// SPDX-License-Identifier: Apache-2.0
// fromEditorconfig reads end_of_line and charset words only from its own tables, so a value named like an
// inherited member (constructor, __proto__, tostring) is an unknown value with its notice, not a table cell
// whose text is a function or an object.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { BAD_VALUE, fromEditorconfig } from './editorconfig-import.js';

const cells = (doc) => doc.blocks.filter((b) => b.type === 'table').flatMap((b) => b.rows);

for (const [key, value] of [['end_of_line', 'constructor'], ['end_of_line', '__proto__'], ['charset', 'constructor'], ['charset', 'toString'], ['charset', 'hasOwnProperty']]) {
  test(`${key} = ${value} is an unknown value, not an inherited member`, () => {
    const { doc, notices } = fromEditorconfig(`[*]\n${key} = ${value}\n`);
    const [row] = cells(doc);
    const said = row[2];
    assert.equal(said.length, 1);
    assert.equal(typeof said[0].value, 'string');
    assert.equal(said[0].value, 'not a known value: editors ignore it');
    assert.equal(notices.filter((n) => n.code === BAD_VALUE).length, 1);
    assert.deepEqual(validate(doc).errors ?? [], []);
  });
}

test('the values editors know are still read in words', () => {
  const { doc, notices } = fromEditorconfig('[*]\nend_of_line = CRLF\ncharset = utf-8-bom\n');
  assert.deepEqual(cells(doc).map((r) => r[2][0].value), ['CRLF line endings', 'UTF-8 with a byte order mark']);
  assert.equal(notices.length, 0);
});
