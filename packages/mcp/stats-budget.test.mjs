// SPDX-License-Identifier: Apache-2.0
// MCP stats with a budget gives the doc's and each section's percent of it, as portable-doc stats shows them
// with the same budget in portable-doc.json, and over: the paths check fails. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const words = (n) => Array.from({ length: n }, () => 'boat').join(' ');
const paragraph = (n) => ({ type: 'paragraph', content: [{ type: 'text', value: words(n) }] });
const heading = (text) => ({ type: 'heading', level: 2, content: [{ type: 'text', value: text }] });
// Long: 60 words, its heading's one included, at /blocks/0; Short: 30 words at /blocks/2.
const doc = { title: 'Guide', blocks: [heading('Long'), paragraph(59), heading('Short'), paragraph(29)] };

/** portable-doc stats --sections --json on `doc` with `budget` in a portable-doc.json beside it. */
async function cliStats(budget) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stats-budget-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ budget }));
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    assert.equal(await main(['stats', 'guide.json', '--sections', '--json'], io), 0);
  } finally {
    process.chdir(back);
  }
  return JSON.parse(stdout);
}

test('with sectionWords 50 and sections: true, a 60-word and a 30-word section give 120 and 60 percent, over names the first, as stats --sections shows', async () => {
  const budget = { sectionWords: 50 };
  const reply = await callTool({}, 'stats', { doc, sections: true, budget });
  assert.equal(reply.isError, undefined);
  const got = reply.structuredContent;
  assert.deepEqual(got.budget, { words: null, minutes: null });
  assert.deepEqual(got.sections.map((s) => [s.path, s.words, s.budget]), [
    ['/blocks/0', 60, { words: 120, minutes: null }],
    ['/blocks/2', 30, { words: 60, minutes: null }],
  ]);
  assert.deepEqual(got.over, ['/blocks/0']);
  const cli = await cliStats(budget);
  assert.deepEqual([cli.budget.words, cli.budget.minutes], [got.budget.words, got.budget.minutes]);
  assert.deepEqual(cli.budget.sections.map((s) => [s.path, s.words, s.minutes]), got.sections.map((s) => [s.path, s.budget.words, s.budget.minutes]));
  // The rest of the reply is today's.
  const { budget: _b, over: _o, sections, ...counts } = got;
  const plain = (await callTool({}, 'stats', { doc, sections: true })).structuredContent;
  assert.deepEqual({ ...counts, sections: sections.map(({ budget: _, ...s }) => s) }, plain);
});

test("a doc limit gives the doc's percents and '' in over; without sections no section rows, but over still names them", async () => {
  const got = (await callTool({}, 'stats', { doc, budget: { docWords: 60, docMinutes: 2, sectionWords: 50 } })).structuredContent;
  assert.deepEqual(got.budget, { words: 150, minutes: 50 });
  assert.equal(got.sections, undefined);
  assert.deepEqual(got.over, ['', '/blocks/0']);
  assert.deepEqual((await callTool({}, 'stats', { doc, budget: {} })).structuredContent.over, []);
});

test('budget { wordz: 1 }, a zero or a non-object is InvalidParams naming the keys', async () => {
  for (const budget of [{ wordz: 1 }, { docWords: 0 }, 'many']) {
    await assert.rejects(callTool({}, 'stats', { doc, budget }), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams);
      assert.match(e.message, /budget/);
      if (budget.wordz) assert.match(e.message, /wordz.*docWords, docMinutes, sectionWords, sectionMinutes/);
      return true;
    });
  }
});

test("parity.json pairs portable-doc.json's budget, which stats reads, with the stats tool's budget", () => {
  const row = JSON.parse(fs.readFileSync(new URL('./parity.json', import.meta.url), 'utf8')).commands.stats;
  assert.equal(row.config.budget, 'budget');
  assert.ok(Object.hasOwn(TOOLS.find((t) => t.name === row.tool).inputSchema.properties, row.config.budget));
});
