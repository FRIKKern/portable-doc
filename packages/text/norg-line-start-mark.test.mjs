// SPDX-License-Identifier: Apache-2.0
// toNorg: a line's start is escaped only before a mark fromNorg reads there, one sign repeated (*, --, >>)
// then a space or the line's end. A bold, italic, underline or strike of a sign such as ~, = or : at a
// line's start (*~*, _=_ then) is no mark, so it is written as it is and reads back marked, not as the
// words *~*.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromNorg } from './norg-import.js';
import { toNorg } from './writers/norg.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const TYPE = { bold: 'strong', italic: 'em', underline: 'underline', strike: 'strikethrough' };
const write = (content) => toNorg({ blocks: [{ type: 'paragraph', content }] }, { body: true });
const blocks = (s) => fromNorg(s).doc.blocks;

test('a mark of one sign at a line start, alone or then words, reads back as that mark', () => {
  for (const sign of ['~', '=', ':', '~~', '=:']) {
    for (const [mark, type] of Object.entries(TYPE)) {
      for (const tail of [[], [t(' then')]]) {
        const norg = write([t(sign, [mark]), ...tail]);
        assert.ok(!norg.startsWith('\\'), `${mark} ${sign}: ${JSON.stringify(norg)}`);
        assert.deepEqual(blocks(norg), [{ type: 'paragraph', content: [{ type, children: [t(sign)] }, ...tail] }], `${mark} ${sign}: ${JSON.stringify(norg)}`);
      }
    }
  }
});

test('a mark of a sign after a line break reads back as that mark', () => {
  const norg = write([t('a'), { type: 'hardBreak' }, t('~', ['bold']), t(' b')]);
  assert.equal(norg, 'a\n*~* b\n');
  assert.deepEqual(blocks(norg)[0].content.at(-2), { type: 'strong', children: [t('~')] });
});

test('words that would read as a block mark at a line start keep their escape', () => {
  for (const words of ['* a', '** a', '- a', '-- a', '~ a', '> a', '>> a', '$ a', '___', '---', '===', '@code', '.image x', '#tag']) {
    const norg = write([t(words)]);
    assert.ok(norg.startsWith('\\'), `${words}: ${JSON.stringify(norg)}`);
    assert.deepEqual(blocks(norg), [{ type: 'paragraph', content: [t(words)] }], `${words}: ${JSON.stringify(norg)}`);
  }
});

test('many lines that open with a marked sign write in linear time', () => {
  const n = 20000;
  const content = [];
  for (let i = 0; i < n; i++) content.push(t('~', ['bold']), t(` ${'='.repeat(50)}`), { type: 'hardBreak' });
  const norg = underBudget(400, () => write(content));
  assert.equal(norg.split('\n').filter((l) => l.startsWith('*~* ')).length, n);
});
