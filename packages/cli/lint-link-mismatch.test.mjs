// SPDX-License-Identifier: Apache-2.0
// lint's link-target-mismatch: with portable-doc.json lint.linkTargetMismatch true, an internal link whose words
// name another heading of the doc it goes to than the one it reaches is named, both headings with it; a
// ./doc.json#name link is read against that doc when the folder (or MCP lint's docs) holds it; vague words are
// link-vague's; off by default.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { folded, linkMismatchProblems } from './lint-link-mismatch.js';
import { links } from './link-list.js';

const text = (value) => ({ type: 'text', value });
const heading = (words, id) => ({ type: 'heading', level: 2, content: [text(words)], ...(id ? { id } : {}) });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });
const index = {
  blocks: [
    heading('Installation', 'installation'),
    para('Set the port first: see ', link('#configuration', 'Installation'), '.'),
    para('Then read ', link('#configuration', 'Configuration'), ', ', link('#configuration', 'the "Configuration" section'), ' and ', link('#installation', 'click here'), '.'),
    para('The guide: ', link('./guide.json#setup', 'see chapter Troubleshooting'), ' and ', link('./guide.json#setup', 'Setup'), '.'),
    heading('Configuration', 'configuration'),
  ],
};
const guide = { blocks: [heading('Setup', 'setup'), para('Install it.'), heading('Troubleshooting', 'troubleshooting'), para('Restart it.')] };
const on = { lint: { linkTargetMismatch: true } };
const only = ['--only', 'link-target-mismatch'];
const mismatches = (blocks, options = {}) => lint(blocks, String, { linkTargetMismatch: true, ...options }).filter((p) => p.rule === 'link-target-mismatch');

/** The CLI's reply to `args`, run in a temp git root holding index.json and guide.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-target-mismatch-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'index.json'), JSON.stringify(index));
  fs.writeFileSync(path.join(dir, 'docs', 'guide.json'), JSON.stringify(guide));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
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

test('"see Installation" linking #configuration is named with both headings; "Configuration" and "the Configuration section" are not', () => {
  assert.deepEqual(mismatches(index.blocks).map((p) => [p.path, p.message]), [
    ['/blocks/1', 'the link reads "Installation", the heading "Installation" at /blocks/0, but goes to #configuration, the heading "Configuration"; point it at #installation or give it words naming "Configuration"'],
  ]);
});

test('"click here" is left to link-vague, and words naming no heading are fine', () => {
  const blocks = [heading('Installation'), para(link('#configuration', 'click here'), ' or ', link('#configuration', 'the port settings')), heading('Configuration')];
  assert.deepEqual(mismatches(blocks), []);
  assert.deepEqual(lint(blocks, String, { linkTargetMismatch: true }).filter((p) => p.rule === 'link-vague').map((p) => p.path), ['/blocks/1']);
});

test('the compare leaves out case, quotes, see, the, section and chapter, and a heading named by its id is the one reached', () => {
  assert.equal(folded('See the “Installation” Section'), 'installation');
  assert.equal(folded("chapter 'Getting started'"), 'getting started');
  const blocks = [heading('Installation'), heading('Port settings', 'ports'), para(link('#ports', 'ports'), link('#ports', 'see the "Installation" chapter'))];
  assert.deepEqual(mismatches(blocks).map((p) => p.path), ['/blocks/2']);
});

test('linting the folder reads ./guide.json#setup against guide.json: "see chapter Troubleshooting" is named, "Setup" is not', async () => {
  const r = await cli(on, ['lint', 'docs', '--json', ...only]);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout).flatMap((d) => d.problems.map((p) => [path.basename(d.file), p.path, p.message]));
  assert.deepEqual(rows, [
    ['index.json', '/blocks/1', 'the link reads "Installation", the heading "Installation" at /blocks/0, but goes to #configuration, the heading "Configuration"; point it at #installation or give it words naming "Configuration"'],
    ['index.json', '/blocks/3', 'the link reads "see chapter Troubleshooting", the heading "Troubleshooting" at /blocks/2, but goes to ./guide.json#setup, the heading "Setup"; point it at ./guide.json#troubleshooting or give it words naming "Setup"'],
  ]);
  const alone = await cli(on, ['lint', 'docs/index.json', '--json', ...only]);
  assert.deepEqual(JSON.parse(alone.stdout).map((p) => p.path), ['/blocks/1'], 'one doc linted alone has no guide.json to read');
});

test('off by default, and a value that is not true or false is a usage error', async () => {
  const off = await cli(null, ['lint', 'docs', '--json', ...only]);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(JSON.parse(off.stdout).flatMap((d) => d.problems), []);
  assert.deepEqual(lint(index.blocks).filter((p) => p.rule === 'link-target-mismatch'), []);
  const bad = await cli({ lint: { linkTargetMismatch: 'yes' } }, ['lint', 'docs']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint\.linkTargetMismatch" must be true or false/);
});

test('MCP lint with a list reads ./guide.json#setup against the guide sent, as lint on the folder does', async () => {
  const docs = [{ name: 'index.json', doc: index }, { name: 'guide.json', doc: guide }];
  const reply = (await callTool({}, 'lint', { docs, config: on, only: ['link-target-mismatch'] })).structuredContent;
  const folder = JSON.parse((await cli(on, ['lint', 'docs', '--json', ...only])).stdout);
  assert.deepEqual(
    reply.docs.map((d) => [d.name, d.problems.map((p) => [p.path, p.message])]),
    folder.map((d) => [path.basename(d.file), d.problems.map((p) => [p.path, p.message])]),
  );
  const one = (await callTool({}, 'lint', { doc: index, config: on, only: ['link-target-mismatch'] })).structuredContent;
  assert.deepEqual(one.problems.map((p) => p.path), ['/blocks/1'], 'one doc sent alone has no guide to read');
  assert.deepEqual((await callTool({}, 'lint', { docs, only: ['link-target-mismatch'] })).structuredContent.docs.flatMap((d) => d.problems), []);
});

test('20,000 links over 20,000 headings are matched in linear time', () => {
  const blocks = [];
  for (let i = 0; i < 20000; i++) blocks.push(heading(`Part ${i}`), para(link(`#part-${(i + 1) % 20000}`, `Part ${i}`)));
  assert.equal(underBudget(1500, () => linkMismatchProblems(blocks, links(blocks), { on: true })).length, 20000);
});
