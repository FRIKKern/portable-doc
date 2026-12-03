// SPDX-License-Identifier: Apache-2.0
// MCP stats takes a budget, as portable-doc.json's budget keys, and gives the doc's and each
// section's use of it in the percents portable-doc stats shows, and the paths check fails. Synthetic docs.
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
// A 60-word section (its one-word heading included) at /blocks/0 and a 30-word one at /blocks/2.
const doc = { title: 'Guide', blocks: [heading('Setup'), paragraph(59), heading('Notes'), paragraph(29)] };

/** portable-doc stats --sections --json on `doc`, run in a temp git root whose portable-doc.json sets `budget`. */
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

test('budget sectionWords 50 with sections: true gives 120 and 60 percent and names the section over it, as stats --sections does', async () => {
  const budget = { sectionWords: 50 };
  const reply = await callTool({}, 'stats', { doc, sections: true, budget });
  assert.equal(reply.isError, undefined);
  const got = reply.structuredContent;
  assert.deepEqual(got.sections.map((s) => [s.path, s.words, s.budget]), [
    ['/blocks/0', 60, { words: 120, minutes: null }],
    ['/blocks/2', 30, { words: 60, minutes: null }],
  ]);
  assert.deepEqual(got.budget, { words: null, minutes: null });
  assert.deepEqual(got.over, ['/blocks/0']);
  // The same percents the CLI prints for the same budget in portable-doc.json.
  const cli = await cliStats(budget);
  assert.deepEqual(got.sections.map((s) => [s.path, s.budget.words]), cli.budget.sections.map((s) => [s.path, s.words]));
  // check fails the same section, and only that one.
  const checked = (await callTool({}, 'check', { doc, budget })).structuredContent;
  assert.deepEqual(checked.problems.filter((p) => p.check === 'budget').map((p) => p.path), got.over);
});

test("the doc's own limits give its percents, '' in over when the whole doc is over; no budget, no budget keys", async () => {
  const got = (await callTool({}, 'stats', { doc, budget: { docWords: 80, docMinutes: 1 } })).structuredContent;
  assert.deepEqual(got.budget, { words: 112, minutes: 100 });
  assert.deepEqual(got.over, ['']);
  assert.equal(got.sections, undefined);
  const plain = (await callTool({}, 'stats', { doc, sections: true })).structuredContent;
  assert.equal(plain.budget, undefined);
  assert.equal(plain.over, undefined);
  assert.ok(plain.sections.every((s) => !Object.hasOwn(s, 'budget')));
});

test('a budget with an unknown key or a wrong limit is InvalidParams naming the keys', async () => {
  for (const [budget, said] of [
    [{ wordz: 1 }, /unknown key "budget\.wordz"; the budget keys: docWords, docMinutes, sectionWords, sectionMinutes/],
    [{ docWords: 0 }, /budget\.docWords" must be a whole number from 1/],
    ['50', /"budget" must be an object/],
  ]) {
    await assert.rejects(callTool({}, 'stats', { doc, budget }), (e) => e.code === ErrorCode.InvalidParams && said.test(e.message));
  }
});
