// SPDX-License-Identifier: Apache-2.0
// emphasis-overuse: with lint.maxShare set, a paragraph of 12 words or more with more than that share of
// its words bold, and more than three paragraphs in a row opening in bold ("Note:" labels aside). Italic,
// headings and table cells are left alone; off with no lint.maxShare; MCP lint gives what the CLI does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const SHARE = { lint: { maxShare: 0.34 } };
const ours = (problems) => problems.filter((p) => p.rule === 'emphasis-overuse');
const where = (problems) => ours(problems).map((p) => p.path);
const words = (n, from = 0) => Array.from({ length: n }, (_, i) => `tide${from + i}`).join(' ');
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const strong = (value) => ({ type: 'strong', children: [text(value)] });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
// A paragraph of `total` words, the first `bold` of them in a strong node.
const share = (bold, total) => para(strong(words(bold)), ` ${words(total - bold, bold)}.`);
const opener = (lead, rest = ' check the tides before you sail.') => para(strong(lead), rest);

/** The CLI's `lint --json` problems for the doc `blocks` at site/doc.json, with `config` as portable-doc.json beside it. */
async function cli(blocks, config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'emphasis-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'site'));
  fs.writeFileSync(path.join(root, 'site', 'doc.json'), JSON.stringify({ blocks }));
  if (config) fs.writeFileSync(path.join(root, 'site', 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(path.join(root, 'site'));
  try {
    r.status = await main(['lint', 'doc.json', '--json'], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return JSON.parse(r.stdout);
}

test('a 20-word paragraph with 10 bold words is flagged with its share; one with 3 is not, nor 6 of 11 words', async () => {
  const blocks = [share(10, 20), share(3, 20), share(6, 11)];
  const problems = ours(await cli(blocks, SHARE));
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0']);
  assert.match(problems[0].message, /^10 of the paragraph's 20 words are bold \(50%\), more than 34%; .*keep bold for the words a reader must not miss$/);
  // A bold mark counts as a strong node does; italic does not count.
  const marked = para(text(`${words(10)} `, ['bold']), text(words(10, 10), [{ type: 'em' }]));
  assert.deepEqual(where(lint([marked], String, { maxShare: 0.34 })), ['/blocks/0']);
  const italic = para(text(`${words(10)} `, ['italic']), words(10, 10));
  assert.deepEqual(where(lint([italic], String, { maxShare: 0.34 })), []);
  assert.deepEqual(where(lint([share(10, 20)], String, { maxShare: 0.5 })), [], 'a share of exactly maxShare passes');
});

test('four paragraphs in a row opening in bold are named once at the first; three, or four "Note:" labels, are not', async () => {
  const four = [opener('Tides'), opener('Weather'), opener('Fuel'), opener('Crew')];
  const problems = ours(await cli([{ type: 'heading', level: 2, content: [text('Before you sail')] }, ...four], SHARE));
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/1']);
  assert.match(problems[0].message, /^4 paragraphs in a row open in bold, to \/blocks\/4, so the bold no longer marks what matters/);
  assert.deepEqual(where(lint(four.slice(0, 3), String, { maxShare: 0.34 })), []);
  const labels = [opener('Note:'), opener('Tip', ': check the tides.'), opener('Warning:'), opener('Note', ' : keep watch.')];
  assert.deepEqual(where(lint(labels, String, { maxShare: 0.34 })), []);
  // A heading or a plain paragraph between them breaks the run.
  const broken = [...four.slice(0, 2), para('Then the rest.'), ...four.slice(2), { type: 'heading', level: 2, content: [strong('Crew')] }, opener('Bosun')];
  assert.deepEqual(where(lint(broken, String, { maxShare: 0.34 })), []);
});

test('a table cell, a heading and a callout title in bold are exempt', () => {
  const blocks = [
    { type: 'table', head: ['Port', 'Notes'], rows: [['Bergen', [strong(words(15))]]] },
    { type: 'heading', level: 2, content: [strong(words(14))] },
    { type: 'callout', tone: 'note', title: words(14), content: [para('Check the tides before you sail out of the harbour at dawn today.')] },
  ];
  assert.deepEqual(where(lint(blocks, String, { maxShare: 0.34 })), []);
});

test('off by default: no lint.maxShare, no emphasis-overuse; lint.severity off leaves it out too', async () => {
  const blocks = [share(20, 20), opener('Tides'), opener('Weather'), opener('Fuel'), opener('Crew')];
  assert.deepEqual(ours(await cli(blocks)), []);
  assert.deepEqual(ours(lint(blocks)), []);
  assert.deepEqual(ours(await cli(blocks, { lint: { maxShare: 0.34, severity: { 'emphasis-overuse': 'off' } } })), []);
});

test('MCP lint gives what the CLI does with the same config, and refuses a lint.maxShare out of 0.1 to 0.9', async () => {
  const blocks = [share(10, 20), para('Then the rest.'), opener('Tides'), opener('Weather'), opener('Fuel'), opener('Crew')];
  const fromCli = ours(await cli(blocks, SHARE));
  assert.deepEqual(fromCli.map((p) => p.path), ['/blocks/0', '/blocks/2']);
  const mcp = async (config) => ours((await callTool({}, 'lint', { doc: { blocks }, ...(config ? { config } : {}) })).structuredContent.problems);
  assert.deepEqual((await mcp(SHARE)).map(({ rule, path, message }) => ({ rule, path, message })), fromCli.map(({ rule, path, message }) => ({ rule, path, message })));
  assert.deepEqual(await mcp(), []);
  for (const maxShare of [0.05, 0.95, 'half']) {
    const e = await callTool({}, 'lint', { doc: { blocks: [] }, config: { lint: { maxShare } } }).then(() => null, (error) => error);
    assert.ok(e, JSON.stringify(maxShare));
    assert.match(e.message, /"lint\.maxShare" must be a number from 0\.1 to 0\.9/);
  }
});
