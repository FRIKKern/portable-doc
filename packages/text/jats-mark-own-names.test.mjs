// SPDX-License-Identifier: Apache-2.0
// fromJats reads an inline element as a mark only by a name its own MARKS table holds, so <constructor> or
// <__proto__> keeps its words as text with the kept-markup notice, never a node whose type is a function.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromJats } from './jats-import.js';

const body = (inner) => `<article><body><p>a <${inner}>b</${inner}> c</p></body></article>`;

for (const name of ['constructor', '__proto__']) {
  test(`fromJats: <${name}> is no mark; its words stay text`, () => {
    const { doc, notices } = fromJats(body(name));
    const content = doc.blocks[0].content;
    for (const n of content) assert.equal(typeof n.type, 'string');
    assert.deepEqual(content, [{ type: 'text', value: 'a b c' }]);
    assert.ok(notices.some((n) => n.code === 'markup_kept_as_text' && n.element === name));
    assert.equal(validate(doc).ok, true);
  });
}

test('fromJats: a mark its table names still reads as that mark', () => {
  const { doc } = fromJats(body('bold'));
  assert.deepEqual(doc.blocks[0].content[1], { type: 'strong', children: [{ type: 'text', value: 'b' }] });
});
