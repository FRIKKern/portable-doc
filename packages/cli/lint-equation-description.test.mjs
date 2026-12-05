// SPDX-License-Identifier: Apache-2.0
// lint's equation-description: a display equation with no caption or alt and no paragraph beside it saying
// what it is; inline maths left alone; off until lint.equationDescription, not fixable, and the same rows
// from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const ON = { lint: { equationDescription: true } };
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', value: text }] });
const eq = (extra = {}) => ({ type: 'equation', tex: 'E = mc^2', display: true, ...extra });
const ours = (problems) => problems.filter((p) => p.rule === 'equation-description');
const row = ({ rule, path, message }) => ({ rule, path, message });
const UNRELATED = [para('The lab opens at nine.'), eq(), para('Bring your own lunch.')];

/** The CLI's `lint --json` problems for the doc `blocks`, with `config` as its portable-doc.json, in a temp git root. */
async function cli(blocks, config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'equation-description-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify({ blocks }));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', '--json'], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return ours(JSON.parse(r.stdout));
}

const mcp = async (blocks, config) => ours((await callTool({}, 'lint', { doc: { blocks }, ...(config ? { config } : {}) })).structuredContent.problems);

test('an equation between two unrelated paragraphs is named; not fixable', async () => {
  const problems = await cli(UNRELATED, ON);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/1']);
  assert.match(problems[0].message, /^the display equation has no words saying what it is/);
  assert.equal(LINT_FIXABLE.has('equation-description'), false);
  assert.deepEqual(ours(lint([eq()], String, { equationDescription: true })).map((p) => p.path), ['/blocks/0']);
});

test('a paragraph before ending in a colon, or the sentence touching it naming it, explains it', async () => {
  const explained = [
    [para('The energy is given by:'), eq()],
    [para('Mass and energy are linked. This equation says how'), eq()],
    [eq(), para('where E is the energy and m the mass. The lab opens at nine.')],
    [eq(), para('The formula above holds at rest.')],
  ];
  for (const blocks of explained) assert.deepEqual(await cli(blocks, ON), [], JSON.stringify(blocks));
  // Only the sentence touching it counts: "equation" earlier in the paragraph before, or later in the one after, does not.
  const far = [para('The equation is old. The lab opens at nine.'), eq(), para('Bring lunch. The formula is famous.')];
  assert.deepEqual((await cli(far, ON)).map((p) => p.path), ['/blocks/1']);
  // A colon ending the paragraph after introduces what follows it, not this one.
  assert.deepEqual((await cli([para('The lab opens at nine.'), eq(), para('Bring these:')], ON)).map((p) => p.path), ['/blocks/1']);
});

test('a caption or alt, on the equation or on a figure holding it, is description enough', async () => {
  const blocks = [eq({ caption: 'Mass-energy equivalence' }), para('The lab opens at nine.'), eq({ alt: 'E equals m c squared' }), para('Bring lunch.'), { type: 'figure', caption: 'Mass-energy equivalence', child: eq() }, para('Bring tea.'), { type: 'figure', child: eq() }];
  assert.deepEqual((await cli(blocks, ON)).map((p) => p.path), ['/blocks/6/child']);
  assert.deepEqual(await cli([para('The energy is given by:'), { type: 'figure', child: eq() }], ON), []);
});

test('inline maths is left alone: an equation without display true, and math nodes in a paragraph', async () => {
  const blocks = [para('The lab opens at nine.'), { type: 'equation', tex: 'E = mc^2' }, eq({ display: false }), { type: 'paragraph', content: [{ type: 'text', value: 'So ' }, { type: 'math', value: 'E = mc^2' }, { type: 'text', value: ' holds.' }] }];
  assert.deepEqual(await cli(blocks, ON), []);
});

test('off by default and with lint.equationDescription false; lint.severity off silences it; a wrong value is refused', async () => {
  assert.deepEqual(await cli(UNRELATED), []);
  assert.deepEqual(await cli(UNRELATED, { lint: { equationDescription: false } }), []);
  assert.deepEqual(await cli(UNRELATED, { lint: { equationDescription: true, severity: { 'equation-description': 'off' } } }), []);
  assert.deepEqual(ours(lint(UNRELATED)), []);
  assert.deepEqual(await mcp(UNRELATED), []);
  const e = await callTool({}, 'lint', { doc: { blocks: [] }, config: { lint: { equationDescription: 'yes' } } }).then(() => null, (err) => err);
  assert.match(e?.message ?? '', /"lint\.equationDescription" must be true or false/);
});

test('MCP lint gives the CLI\'s rows', async () => {
  const blocks = [...UNRELATED, { type: 'expandable', summary: 'The proof', children: [eq()] }, para('The formula is given by:'), eq()];
  const fromCli = await cli(blocks, ON);
  assert.deepEqual(fromCli.map((p) => p.path), ['/blocks/1', '/blocks/3/children/0']);
  assert.deepEqual((await mcp(blocks, ON)).map(row), fromCli.map(row));
});
