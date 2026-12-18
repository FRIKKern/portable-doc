import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { layoutHandlers } from './blocks-layout.js';
import { toPlainText } from './index.js';

// A long run of line ends inside a source, not at its end: /\n+$/ tried each one as a start.
const RUN = '\n'.repeat(60_000);
const SRC = `a${RUN}b\n\n\n`;
const CUT = `a${RUN}b`;

// The context as the handlers see it: no flavor, words as they are. toPlainText cuts code-tabs and
// diff output again with its own /\n+$/ (index.js), and toMarkdown's fence and sessionParts cut theirs
// (util.js, fence-types-import.js), so those blocks are read from their handlers here.
const plain = { md: false, options: {}, text: (s) => String(s ?? ''), bold: (t) => t };
const md = { ...plain, md: true, blocks: (list) => list.map((c) => c.lang).join(' ') };

test('a file tree holding a long run of blank lines is written in linear time', () => {
  assert.equal(underBudget(250, () => toPlainText([{ type: 'filetree', text: SRC }])), `${CUT}\n`);
});

test('code tabs holding a long run of blank lines are written in linear time', () => {
  const b = { type: 'code-tabs', tabs: [{ label: 'One', value: SRC }, { label: 'Two', value: 'x\n' }] };
  assert.equal(underBudget(250, () => layoutHandlers['code-tabs'](b, plain)), `One\n\n${CUT}\n\nTwo\n\nx`);
});

test('a diff holding a long run of blank lines is written in linear time', () => {
  const b = { type: 'diff', file: 'f.txt', diff: `+a${RUN}-b\n\n` };
  assert.equal(underBudget(250, () => layoutHandlers.diff(b, plain)), `f.txt · +1 −1\n\n+a${RUN}-b`);
});

test('a terminal of console code holding a long run of blank lines is read in linear time', () => {
  // No line is a command, so it is not a session: its children are written as blocks of their own.
  const b = { type: 'terminal', children: [{ type: 'code', lang: 'console', value: SRC }] };
  assert.equal(underBudget(250, () => layoutHandlers.terminal(b, md)), 'console');
});

test('the last line ends are cut as /\\n+$/ cut them, and no other', () => {
  for (const s of ['a', 'a\n', 'a\n\n\n', '\na\n\nb', 'a\r\n', 'a\n\r', 'a \n', '\n\nx\n\n']) {
    const want = s.replace(/\n+$/, '');
    const tab = layoutHandlers['code-tabs']({ tabs: [{ value: s }] }, plain);
    assert.equal(tab, s.trim() === '' ? '' : want, JSON.stringify(s));
  }
});
