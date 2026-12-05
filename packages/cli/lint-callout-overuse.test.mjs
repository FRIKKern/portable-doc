// SPDX-License-Identifier: Apache-2.0
// lint's callout-overuse: a section of more than lint.maxCalloutsPerSection callouts (default 2) and a doc whose
// callouts hold more than lint.maxCalloutShare of its words (default 0.2); off until lint.calloutOveruse, not
// fixable, and the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const ON = { lint: { calloutOveruse: true } };
const text = (value) => ({ type: 'text', value });
const heading = (words) => ({ type: 'heading', level: 2, content: [text(words)] });
const para = (words) => ({ type: 'paragraph', content: [text(words)] });
const callout = (tone, words) => ({ type: 'callout', tone, text: words });
// Sixty words of plain prose, so a few short callouts stay well under a fifth of the doc.
const PROSE = para(Array.from({ length: 6 }, () => 'The harbour office posts the tide tables on the board by the gate.').join(' ').split(' ').slice(0, 60).join(' '));
const ours = (problems) => problems.filter((p) => p.rule === 'callout-overuse');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** The CLI's `lint --json` callout-overuse problems for the doc `blocks`, with `config` as its portable-doc.json, in a temp git root. */
async function cli(blocks, config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'callout-overuse-'));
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

// Two sections: Tides with three callouts, Boats with two, each beside plenty of prose.
const SECTIONS = [
  heading('Tides'), PROSE, callout('note', 'Tables change.'), callout('info', 'Ask the office.'), callout('warning', 'Never anchor here.'), PROSE,
  heading('Boats'), PROSE, callout('note', 'Moor at the pier.'), callout('danger', 'Mind the rocks.'), PROSE,
];

test('a section with three callouts is named at its heading; one with two is not; not fixable', async () => {
  const problems = await cli(SECTIONS, ON);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0']);
  assert.match(problems[0].message, /^the section "Tides" has 3 callouts \(2 info or note, 1 warning or danger\), more than 2; readers learn to skip the boxes.*keep the warning and danger callouts and turn info or note callouts into plain paragraphs$/);
  assert.equal(LINT_FIXABLE.has('callout-overuse'), false);
  const intro = ours(lint([callout('tip', 'One.'), callout('note', 'Two.'), callout('note', 'Three.'), PROSE, PROSE], String, { calloutOveruse: true }));
  assert.match(intro[0].message, /^the part before the first heading has 3 callouts/);
  assert.equal(intro[0].path, '/blocks/0');
});

test('a doc whose callout is about 30% of its words is named with the share; lint.maxCalloutShare 0.5 silences it', async () => {
  const blocks = [heading('Tides'), para('The harbour office posts the tide tables on the board by the gate each morning, and the pilots read them there before the boats go out.'), callout('note', 'The tables change with the season, so check them before you sail.')];
  const problems = await cli(blocks, ON);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/2']);
  assert.match(problems[0].message, /^the doc's callout holds 13 of its 40 words \(33%\), more than 20% \(1 info or note, 0 warning or danger\); readers learn to skip the boxes/);
  assert.deepEqual(await cli(blocks, { lint: { calloutOveruse: true, maxCalloutShare: 0.5 } }), []);
});

test('lint.maxCalloutsPerSection 4 silences the section case; bad values are named', async () => {
  assert.deepEqual(await cli(SECTIONS, { lint: { calloutOveruse: true, maxCalloutsPerSection: 4 } }), []);
  for (const [key, value, says] of [['maxCalloutsPerSection', 0, /"lint\.maxCalloutsPerSection" must be a whole number from 1 to 50/], ['maxCalloutsPerSection', 2.5, /"lint\.maxCalloutsPerSection" must be a whole number/], ['maxCalloutShare', 1, /"lint\.maxCalloutShare" must be a number from 0\.05 to 0\.9/], ['calloutOveruse', 'yes', /"lint\.calloutOveruse" must be true or false/]]) {
    const e = await callTool({}, 'lint', { doc: { blocks: [] }, config: { lint: { calloutOveruse: true, [key]: value } } }).then(() => null, (err) => err);
    assert.match(e?.message ?? '', says, `${key} ${value}`);
  }
});

test('a callout inside a callout counts as part of it', async () => {
  const nested = { type: 'callout', tone: 'note', text: 'Outer.', slots: { body: [callout('note', 'Inner one.'), callout('note', 'Inner two.')] } };
  assert.deepEqual(await cli([heading('Tides'), PROSE, PROSE, nested, callout('note', 'Second.')], ON), []);
});

test('off by default and with lint.calloutOveruse false; lint.severity off silences it', async () => {
  assert.deepEqual(await cli(SECTIONS), []);
  assert.deepEqual(await cli(SECTIONS, { lint: { calloutOveruse: false } }), []);
  assert.deepEqual(await cli(SECTIONS, { lint: { calloutOveruse: true, severity: { 'callout-overuse': 'off' } } }), []);
  assert.deepEqual(ours(lint(SECTIONS)), []);
  assert.deepEqual(await mcp(SECTIONS), []);
});

test('MCP lint gives the CLI\'s rows, both kinds and lint.maxCalloutsPerSection too', async () => {
  const blocks = [...SECTIONS, heading('Notes'), callout('note', 'One thing to remember about the harbour and the tides when you sail out early.'), callout('note', 'Another thing to remember about the boats and the pier.'), callout('note', 'A third.')];
  const config = { lint: { calloutOveruse: true, maxCalloutShare: 0.05 } };
  const fromCli = await cli(blocks, config);
  assert.deepEqual(fromCli.map((p) => p.path).sort(), ['/blocks/0', '/blocks/11', '/blocks/2']);
  assert.match(fromCli.find((p) => p.path === '/blocks/2').message, /^the doc's 8 callouts hold 50 of its 293 words \(17%\), more than 5% \(6 info or note, 2 warning or danger\)/);
  assert.deepEqual((await mcp(blocks, config)).map(row), fromCli.map(row));
  assert.deepEqual((await mcp(blocks, { lint: { calloutOveruse: true, maxCalloutsPerSection: 3, maxCalloutShare: 0.5 } })).map((p) => p.path), []);
});
