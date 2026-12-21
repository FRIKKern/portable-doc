// SPDX-License-Identifier: Apache-2.0
// toGemtext leads each line of code holding ``` with one space, so the block cannot close early. fromGemtext
// takes that space off again, so the code reads back as written, not with a space before every line.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toGemtext } from './gemtext.js';
import { fromGemtext } from './index.js';

const code = (value, lang) => ({ type: 'code', value, ...(lang ? { lang } : {}) });
const back = (blocks) => fromGemtext(toGemtext(blocks)).doc.blocks;

test('code holding ``` reads back as written: lines, blank lines, indents, tabs and emoji', () => {
  for (const value of [
    'a\n```\nb',
    '```',
    '```\n```',
    'say ``` here',
    '  indented\n```js\n\ttab\n\n\nlast',
    ' already led\n```',
    '😀 ```\n👍🏽 b',
  ]) {
    assert.deepEqual(back([code(value)]), [code(value)], JSON.stringify(value));
    assert.deepEqual(back([code(value, 'md')]), [code(value, 'md')], JSON.stringify(value));
  }
});

test('code beside other blocks reads back whole, and a block left open at the end is unled too', () => {
  const doc = [{ type: 'paragraph', content: [{ type: 'text', value: 'Before.' }] }, code('a\n```\nb', 'sh'), { type: 'paragraph', content: [{ type: 'text', value: 'After.' }] }];
  assert.deepEqual(back(doc), doc);
  const written = toGemtext([code('a\n```\nb')]);
  assert.equal(written, '```\n a\n ```\n b\n```\n');
  assert.deepEqual(fromGemtext(written.replace(/```\n$/, '')).doc.blocks, [code('a\n```\nb')]);
});

test('code toGemtext did not lead keeps every space: no ``` in it, or a line not led', () => {
  for (const page of ['```\n a\n b\n```\n', '```\n a\nb ```\n```\n', '```\n a ``` b\nc\n```\n', '```\n\n```\n']) {
    const lines = page.split('\n').slice(1, -2);
    assert.deepEqual(fromGemtext(page).doc.blocks, lines.length ? [code(lines.join('\n'))] : [], JSON.stringify(page));
  }
  // Code with no ``` is written as is, its own leading spaces kept both ways.
  assert.deepEqual(back([code(' a\n b')]), [code(' a\n b')]);
});

test('a large led block reads back in linear time', () => {
  const value = 'x ``` y\n'.repeat(200_000).slice(0, -1);
  const page = toGemtext([code(value)]);
  const read = underBudget(400, () => fromGemtext(page));
  assert.deepEqual(read.notices, []);
  assert.equal(read.doc.blocks[0].value, value);
});
