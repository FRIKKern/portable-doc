// toDita writes a code block whose first line is blank, or holds only spaces, with one line end more after
// <codeblock>: fromDita, as DITA readers do, drops a blank first line as the line end of the tag itself, so
// without it the code read back lost its own first line. Code that starts with words is written as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDita, toDita } from './index.js';

const code = (value) => ({ type: 'code', value });
const readBack = (value) => fromDita(toDita({ title: 'T', blocks: [code(value)] })).doc.blocks;

test('a code block starting with a blank or spaces-only line reads back with that line', () => {
  for (const value of ['\n  indented', '\n\ntwo blank lines', '  \n spaces first', '\t\ntab first', '\nfirst\nsecond']) {
    const blocks = readBack(value);
    assert.equal(blocks.length, 1, JSON.stringify(value));
    assert.equal(blocks[0].value, value, JSON.stringify(value));
  }
});

test('a carriage-return first line still keeps a line, read back as a line end', () => {
  for (const value of ['\r\nafter', '\rafter']) assert.equal(readBack(value)[0].value, '\nafter', JSON.stringify(value));
});

test('code that starts with words is written exactly as before, no line end added', () => {
  for (const value of ['words', '  indented', 'a\n\nb']) {
    assert.match(toDita({ blocks: [code(value)] }), new RegExp(`<codeblock>${value.replace(/\n/g, '\\n')}</codeblock>`));
    assert.equal(readBack(value)[0].value, value);
  }
  assert.match(toDita({ blocks: [code('\nx')] }), /<codeblock>\n\nx<\/codeblock>/);
});

test('a long code block with a blank first line is written and read back in linear time', () => {
  const value = `\n${'line of code\n'.repeat(20000)}end`;
  const blocks = underBudget(1000, () => readBack(value));
  assert.equal(blocks[0].value, value);
});
