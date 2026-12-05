// SPDX-License-Identifier: Apache-2.0
// id-style: with portable-doc.json's lint.idStyle, a block id in another form is named; lint --fix renames it to
// kebab or snake (-2 on a clash) and moves the links to it, in the doc and, over a folder, in the other docs; a
// regular expression flags without fixing; an unanchored or nested-quantifier pattern is a config error; off
// without lint.idStyle; MCP lint with that config agrees with the CLI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixIdStyle, idStyleWrong } from './lint-id-style.js';

const text = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const guide = () => ({
  blocks: [
    { type: 'heading', level: 2, id: 'Setup_Steps', content: [text('Setup steps')] },
    { ...para('Then check the tide tables.'), id: 'setupSteps' },
    para('Read ', link('#Setup_Steps', 'the setup'), ' and ', link('#setupSteps', 'the tide check'), '.'),
  ],
});
const other = () => ({ blocks: [para('Start with ', link('./guide.json#Setup_Steps', 'the guide setup'), ', then ', link('guide.json#setupSteps', 'the guide tide check'), '.')] });
const kebab = { lint: { idStyle: 'kebab' } };

/** The CLI's reply to `args`, run in a temp git root holding guide.json, other.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'id-style-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(guide()));
  fs.writeFileSync(path.join(dir, 'other.json'), JSON.stringify(other()));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '', dir };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}
const read = (r, name) => JSON.parse(fs.readFileSync(path.join(r.dir, name), 'utf8'));

test('under kebab, Setup_Steps and setupSteps are named with setup-steps and setup-steps-2', async () => {
  const r = await cli(kebab, ['lint', 'guide.json', '--json', '--only', 'id-style']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [
    { rule: 'id-style', path: '/blocks/0', message: 'the id "Setup_Steps" is not kebab-case (lint.idStyle); make it "setup-steps"' },
    { rule: 'id-style', path: '/blocks/1', message: 'the id "setupSteps" is not kebab-case (lint.idStyle); make it "setup-steps-2"' },
  ]);
});

test('lint --fix over the folder renames both ids and moves every link to them, in the doc and in the other doc', async () => {
  const r = await cli(kebab, ['lint', '.', '--fix', '--write', '--only', 'id-style']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stderr, /guide\.json: fixed id-style at \/blocks\/0: Setup_Steps -> setup-steps\n/);
  assert.match(r.stderr, /other\.json: fixed id-style at \/blocks: a link to guide\.json#setupSteps -> #setup-steps-2\n/);
  const fixed = read(r, 'guide.json');
  assert.deepEqual(fixed.blocks.slice(0, 2).map((b) => b.id), ['setup-steps', 'setup-steps-2']);
  assert.deepEqual(fixed.blocks[2].content.filter((c) => c.type === 'link').map((l) => l.href), ['#setup-steps', '#setup-steps-2']);
  assert.deepEqual(read(r, 'other.json').blocks[0].content.filter((c) => c.type === 'link').map((l) => l.href), ['./guide.json#setup-steps', 'guide.json#setup-steps-2']);
  // Nothing is left for a second run.
  assert.deepEqual(lint(fixed.blocks, String, { idStyle: 'kebab' }).filter((p) => p.rule === 'id-style'), []);
});

test('under snake the fix gives setup_steps and setup_steps_2, the doc\'s links moved with them', () => {
  const blocks = guide().blocks;
  const { fixes, links } = fixIdStyle(blocks, 'snake');
  assert.deepEqual(fixes.map((f) => f.message), ['Setup_Steps -> setup_steps', 'setupSteps -> setup_steps_2']);
  assert.equal(links, 2);
  assert.deepEqual(blocks[2].content.filter((c) => c.type === 'link').map((l) => l.href), ['#setup_steps', '#setup_steps_2']);
  assert.deepEqual(lint(blocks, String, { idStyle: 'snake' }).filter((p) => p.rule === 'id-style'), []);
});

test('a regular expression flags an id that does not match it and --fix leaves it, and an unsafe one is a config error', async () => {
  const pattern = { lint: { idStyle: '^[a-z][a-z0-9-]*$' } };
  const r = await cli(pattern, ['lint', 'guide.json', '--fix', '--write', '--only', 'id-style']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /guide\.json: id-style at \/blocks\/0: the id "Setup_Steps" is not the pattern \^\[a-z\]\[a-z0-9-\]\*\$ \(lint\.idStyle\); rename it, and the links to it\n/);
  assert.deepEqual(read(r, 'guide.json'), guide());
  for (const [style, why] of [['^(a+)+$', /repeats a group that repeats/], ['[a-z]+', /must start with \^ and end with \$/], [`^${'a'.repeat(200)}$`, /more than 200/], ['^([a-z]$', /is not a regular expression/]]) {
    const bad = await cli({ lint: { idStyle: style } }, ['lint', 'guide.json']);
    assert.equal(bad.status, 2, style);
    assert.match(bad.stderr, /"lint\.idStyle" /, style);
    assert.match(bad.stderr, why, style);
  }
  assert.equal(idStyleWrong('^[a-z](?:-?[a-z0-9])*$'), null);
});

test('without lint.idStyle the rule is off', async () => {
  const off = await cli(null, ['lint', 'guide.json', '--json', '--only', 'id-style']);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(JSON.parse(off.stdout), []);
  assert.deepEqual(lint(guide().blocks).filter((p) => p.rule === 'id-style'), []);
});

test('MCP lint with lint.idStyle in its config gives what the CLI gives, and fix renames the same ids', async () => {
  const { problems } = (await callTool({}, 'lint', { doc: guide(), config: kebab, only: ['id-style'] })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), JSON.parse((await cli(kebab, ['lint', 'guide.json', '--json', '--only', 'id-style'])).stdout));
  const reply = (await callTool({}, 'lint', { doc: guide(), config: kebab, only: ['id-style'], fix: true })).structuredContent;
  assert.deepEqual(reply.fixed, [
    { rule: 'id-style', path: '/blocks/0', before: 'Setup_Steps', after: 'setup-steps' },
    { rule: 'id-style', path: '/blocks/1', before: 'setupSteps', after: 'setup-steps-2' },
  ]);
  assert.deepEqual(reply.problems, []);
});
