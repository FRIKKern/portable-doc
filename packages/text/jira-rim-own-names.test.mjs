// toJira braces a mark's * _ - or + against a letter or digit by the mark's own name only, so a mark
// or a node named like an inherited member (constructor, toString, __proto__) is no effect and the
// bold beside it is still written {*}b{*}, which Jira reads as bold.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toJira } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const doc = (...content) => ({ type: 'doc', blocks: [{ type: 'paragraph', content }] });

for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
  test(`a bold run between letters with an extra mark named ${name} is still braced`, () => {
    assert.equal(toJira(doc(t('a'), t('b', [{ type: name }, 'strong']), t('c'))), 'a{*}b{*}c\n');
    assert.equal(toJira(doc(t('a'), t('b', [name, 'em']), t('c'))), 'a{_}b{_}c\n');
  });
}

test('the bold run alone is braced the same, so the extra mark changes nothing', () => {
  assert.equal(toJira(doc(t('a'), t('b', ['strong']), t('c'))), 'a{*}b{*}c\n');
});
