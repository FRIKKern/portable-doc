// SPDX-License-Identifier: Apache-2.0
// fromNginx names a location's match only by a modifier MATCH holds itself, so a modifier spelled like an
// inherited member (constructor, toString, __proto__) is kept as its own word, not a function or an object.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromNginx } from './nginx-import.js';

const matchCell = (modifier) => {
  const { doc } = fromNginx(`server {\n  listen 80;\n  location ${modifier} /a {\n    root /srv;\n  }\n}\n`);
  assert.ok(validate(doc).ok, `the doc for ${modifier} is valid`);
  const at = doc.blocks.findIndex((b) => b.type === 'heading' && b.content[0]?.value === 'Locations');
  return doc.blocks[at + 1].rows[0][0];
};

test('a location modifier named like an inherited member is kept as written', () => {
  for (const modifier of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.deepEqual(matchCell(modifier), [{ type: 'text', value: modifier }], modifier);
  }
});

test('the modifiers nginx knows are still named in words', () => {
  assert.deepEqual(matchCell('='), [{ type: 'text', value: 'exact' }]);
  assert.deepEqual(matchCell('~'), [{ type: 'text', value: 'regex' }]);
  assert.deepEqual(matchCell('~*'), [{ type: 'text', value: 'regex, any case' }]);
  assert.deepEqual(matchCell('^~'), [{ type: 'text', value: 'prefix, before regex' }]);
});
