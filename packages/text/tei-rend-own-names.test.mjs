// A <hi rend> word is read only from the importer's own table of looks, so a word named like an
// inherited member of a plain object (constructor, __proto__) is no look, not a node
// whose type is a function.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromTei } from './tei-import.js';

const tei = (rend) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>a <hi rend="${rend}">b</hi> c</p></body></text></TEI>`;

for (const word of ['constructor', '__proto__']) {
  test(`fromTei: rend="${word}" is no look, and the doc is valid`, () => {
    const { doc } = fromTei(tei(word));
    assert.equal(validate(doc).ok, true);
    assert.deepEqual(doc.blocks[0].content, [{ type: 'text', value: 'a b c' }]);
  });
}

test('fromTei: rend="constructor bold" keeps only the bold', () => {
  const { doc } = fromTei(tei('constructor bold'));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].content, [
    { type: 'text', value: 'a ' },
    { type: 'strong', children: [{ type: 'text', value: 'b' }] },
    { type: 'text', value: ' c' },
  ]);
});
