// SPDX-License-Identifier: Apache-2.0
// MCP stats takes a budget (portable-doc.json's keys) and gives the doc's and each section's use of
// it in percents, as portable-doc stats shows them, and the paths over it, as check finds them, so
// an agent asked to shorten a doc trims the right section. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const words = (n) => Array.from({ length: n }, () => 'boat').join(' ');
const paragraph = (n) => ({ type: 'paragraph', content: [{ type: 'text', value: words(n) }] });
const heading = (text) => ({ type: 'heading', level: 2, content: [{ type: 'text', value: text }] });
// Two sections: Long of 60 words (heading included) at /blocks/0, Short of 30 at /blocks/2.
const doc = { title: 'Guide', blocks: [heading('Long'), paragraph(59), heading('Short'), paragraph(29)] };

/** portable-doc stats --sections --json on `doc`, from a temp git root whose portable-doc.json sets `budget`. */
async function cliStats(budget) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stats-budget-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ budget }));
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    assert.equal(await main(['stats', '--sections', '--json', 'guide.json'], io), 0);
  } finally {
    process.chdir(back);
  }
  return JSON.parse(out);
}

test('with sectionWords 50 and sections: true, a 60-word and a 30-word section give 120 and 60 percent, and over names the first, as stats --sections counts', async () => {
  const budget = { sectionWords: 50 };
  const reply = (await callTool({}, 'stats', { doc, sections: true, budget })).structuredContent;
  assert.deepEqual(reply.budget, { words: null, minutes: null, over: ['/blocks/0'] });
  assert.deepEqual(
    reply.sections.map((s) => [s.path, s.words, s.budget]),
    [
      ['/blocks/0', 60, { words: 120, minutes: null }],
      ['/blocks/2', 30, { words: 60, minutes: null }],
    ],
  );
  const cli = await cliStats(budget);
  assert.deepEqual([reply.budget.words, reply.budget.minutes], [cli.budget.words, cli.budget.minutes]);
  assert.deepEqual(reply.sections.map((s) => ({ path: s.path, ...s.budget })), cli.budget.sections.map((s) => ({ path: s.path, words: s.words, minutes: s.minutes })));
  // over is what check fails on the same budget.
  const checked = (await callTool({}, 'check', { doc, budget })).structuredContent;
  assert.deepEqual(reply.budget.over, checked.problems.filter((p) => p.check === 'budget').map((p) => p.path));
});

test('a doc over docWords is "" in over, first; without sections the reply has no sections but over still names them; no budget, no budget key', async () => {
  const reply = (await callTool({}, 'stats', { doc, budget: { docWords: 80, sectionWords: 50 } })).structuredContent;
  assert.deepEqual(reply.budget, { words: 112, minutes: null, over: ['', '/blocks/0'] });
  assert.equal(reply.sections, undefined);
  const plain = (await callTool({}, 'stats', { doc, sections: true })).structuredContent;
  assert.equal(plain.budget, undefined);
  assert.ok(plain.sections.every((s) => !Object.hasOwn(s, 'budget')));
});

test('budget { wordz: 1 } is InvalidParams naming the budget keys, and so is a limit that is not a whole number from 1', async () => {
  await assert.rejects(callTool({}, 'stats', { doc, budget: { wordz: 1 } }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, /wordz/);
    assert.match(e.message, /docWords, docMinutes, sectionWords, sectionMinutes/);
    return true;
  });
  await assert.rejects(callTool({}, 'stats', { doc, budget: { sectionWords: 0 } }), (e) => e.code === ErrorCode.InvalidParams && /sectionWords/.test(e.message));
  await assert.rejects(callTool({}, 'stats', { doc, budget: 50 }), (e) => e.code === ErrorCode.InvalidParams && /budget/.test(e.message));
});
