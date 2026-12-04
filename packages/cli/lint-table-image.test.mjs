// SPDX-License-Identifier: Apache-2.0
// table-wide: a table of more than lint.maxColumns columns or with a cell of more than lint.maxCellWords
// words; image-heavy: a local image file in the doc's folder over lint.maxKB, never one outside it, and
// in MCP lint a data: image by its decoded size. portable-doc.json limits and severities apply to each.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const KB = 1024;
const RULES = ['table-wide', 'image-heavy'];
const ours = (problems) => problems.filter((p) => RULES.includes(p.rule)).map((p) => [p.rule, p.path]);
const row = (n, cell = (c) => `c${c}`) => Array.from({ length: n }, (_, c) => cell(c));
const table = (columns, cell) => ({ type: 'table', head: row(columns, (c) => `Head ${c}`), rows: [row(columns, cell)] });
const words = (n) => Array.from({ length: n }, (_, i) => `tide${i}`).join(' ');
const image = (src) => ({ type: 'image', src, alt: 'Boats in the harbour' });

/** The CLI's `lint --json` problems (ours only) for the doc `blocks` at site/doc.json, with `files` (path to bytes) beside it in a temp git root. */
async function cli(blocks, { config, files = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'table-image-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'site', 'img'), { recursive: true });
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(root, name), Buffer.alloc(bytes));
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

test('a table of 8 columns and one with a 61-word cell give table-wide; 7 columns and 60 words do not', async () => {
  const blocks = [table(8), table(7), table(3, (c) => (c === 1 ? words(61) : 'short')), table(3, () => words(60))];
  const problems = await cli(blocks);
  assert.deepEqual(ours(problems), [['table-wide', '/blocks/0'], ['table-wide', '/blocks/2']]);
  assert.match(problems.find((p) => p.path === '/blocks/0').message, /^the table has 8 columns, more than 7; .*split it .*list/);
  assert.match(problems.find((p) => p.path === '/blocks/2').message, /^a cell of the table has more than 60 words \(61\); .*list/);
  // A bare-array table and a row of { cells } count the same.
  assert.deepEqual(ours(lint([{ type: 'table', rows: [{ cells: row(8) }] }])), [['table-wide', '/blocks/0']]);
});

test('lint.maxColumns 10 and lint.maxCellWords 100 in portable-doc.json silence them; lint.severity off silences table-wide', async () => {
  const blocks = [table(8), table(3, () => words(61))];
  assert.deepEqual(ours(await cli(blocks, { config: { lint: { maxColumns: 10, maxCellWords: 100 } } })), []);
  assert.deepEqual(ours(await cli(blocks, { config: { lint: { maxColumns: 10 } } })), [['table-wide', '/blocks/1']]);
  assert.deepEqual(ours(await cli(blocks, { config: { lint: { severity: { 'table-wide': 'off' } } } })), []);
  assert.deepEqual(ours(lint(blocks, String, { maxColumns: 10, maxCellWords: 100 })), []);
});

test('a 600 KB local PNG gives image-heavy and a 400 KB one does not; a ../outside.png path is not read', async () => {
  const blocks = [image('img/big.png'), image('img/small.png'), image('../outside.png'), image('https://example.com/huge.png'), image('img/none.png')];
  const files = { 'site/img/big.png': 600 * KB, 'site/img/small.png': 400 * KB, 'outside.png': 600 * KB };
  const problems = await cli(blocks, { files });
  assert.deepEqual(ours(problems), [['image-heavy', '/blocks/0']]);
  assert.match(problems.find((p) => p.rule === 'image-heavy').message, /^the image img\/big\.png is 600 KB, more than 500 KB, .*shrink it/);
  assert.deepEqual(ours(await cli(blocks, { files, config: { lint: { maxKB: 1000 } } })), []);
  assert.deepEqual(ours(await cli(blocks, { files, config: { lint: { severity: { 'image-heavy': 'off' } } } })), []);
});

test('the CLI does not weigh a data: image; MCP lint does, by its decoded size, with config limits and severities', async () => {
  const data = (bytes) => `data:image/png;base64,${Buffer.alloc(bytes).toString('base64')}`;
  const blocks = [image(data(600 * KB)), image(data(400 * KB)), table(8)];
  assert.deepEqual(ours(await cli(blocks)), [['table-wide', '/blocks/2']]);
  const mcp = async (args) => ours((await callTool({}, 'lint', { doc: { blocks }, ...args })).structuredContent.problems);
  assert.deepEqual(await mcp({}), [['table-wide', '/blocks/2'], ['image-heavy', '/blocks/0']]);
  assert.deepEqual(await mcp({ config: { lint: { maxKB: 700, maxColumns: 10 } } }), []);
  assert.deepEqual(await mcp({ config: { lint: { severity: { 'image-heavy': 'off', 'table-wide': 'off' } } } }), []);
});

test('portable-doc.json refuses a limit out of its range', async () => {
  for (const lint of [{ maxColumns: 2 }, { maxColumns: 31 }, { maxCellWords: 9 }, { maxKB: 49 }, { maxKB: 20001 }, { maxKB: 1.5 }]) {
    const r = await callTool({}, 'lint', { doc: { blocks: [] }, config: { lint } }).then(() => null, (e) => e);
    assert.ok(r, JSON.stringify(lint));
    assert.match(r.message, new RegExp(`"lint\\.${Object.keys(lint)[0]}" must be a whole number from \\d+ to \\d+`));
  }
});
