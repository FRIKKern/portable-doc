import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toChatMessages } from './index.js';

// Long white-space runs in Slack and Discord messages are read once, not once per character of the run.
// Before, three patterns in chat.js scanned to the end of a run from each of its characters:
// a mark's /^(\s*)([\s\S]*?)(\s*)$/ on a run inside its words, a heading's /\s*\n\s*/g on a run with no
// line break, and a code block's /\n+$/ on a run of line breaks that is not its end.
// 50,000 characters took seconds there. Each run below hits one of them and writes a short, exact message.

const RUN = 50_000;
const write = (blocks, flavor) => JSON.stringify(toChatMessages(blocks, { flavor }));

test("chat: trim's white space is exactly \\s's, so a mark's spaces are cut the same", () => {
  const differ = [];
  for (let c = 0; c <= 0xffff; c++) {
    const ch = String.fromCharCode(c);
    if (/\s/.test(ch) !== (ch.trim() === '')) differ.push(c.toString(16));
  }
  assert.equal(differ.join(' '), '');
});

test('chat: a heading with a long line-break run inside its words and a long space run after them is read in linear time', () => {
  const heading = [{ type: 'heading', level: 2, content: [{ type: 'text', value: `a${'\n'.repeat(RUN)}b${' '.repeat(RUN)}` }] }];
  assert.equal(underBudget(50, () => write(heading, 'slack')), '["*a b*"]');
  assert.equal(underBudget(50, () => write(heading, 'discord')), '["**a b**"]');
});

test('chat: a mark wraps the words, the white space round them stays outside it', () => {
  const text = (value, marks) => ({ type: 'text', value, marks });
  const para = (value) => [{ type: 'paragraph', content: [text('x'), text(value, ['bold']), text('z')] }];
  assert.equal(write(para(' \t y  w\u00a0'), 'slack'), '["x \\t *y  w*\u00a0z"]');
  assert.equal(write(para('y'), 'discord'), '["x**y**z"]');
  assert.equal(write(para(' \n '), 'slack'), '["x \\n z"]');
});

test('chat: a code block of a long line-break run with a space after it is read in linear time', () => {
  const code = [{ type: 'code', code: `${'\n'.repeat(RUN)} ` }];
  assert.equal(underBudget(50, () => write(code, 'slack')), '[]');
  assert.equal(underBudget(50, () => write(code, 'discord')), '[]');
  // Its closing line breaks still go, and only those.
  assert.equal(write([{ type: 'code', code: `a\n\nb${'\n'.repeat(RUN)}` }], 'discord'), '["```\\na\\n\\nb\\n```"]');
});
