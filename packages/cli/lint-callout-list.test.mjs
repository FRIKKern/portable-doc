// SPDX-License-Identifier: Apache-2.0
// callout-empty: a callout or expandable whose body has no words (a title or tone alone does not count);
// list-single-item: a bullet or numbered list of one item with nothing under it, checklists and lists in a
// table, a step or a list item left alone. lint --fix makes the list a paragraph, marks and id kept;
// portable-doc.json severities silence each; MCP lint gives what the CLI gives.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixSingleItemLists } from './lint-callout-list.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (value) => ({ type: 'paragraph', content: [text(value)] });
const fuel = () => [text('Fuel at the '), text('north dock', ['strong'])];
const doc = () => ({
  blocks: [
    { type: 'callout', tone: 'warning', title: 'Before you sail' },
    { type: 'expandable', summary: 'Tide tables', blocks: [] },
    { type: 'list', id: 'fuel', items: [fuel()] },
    { type: 'list', task: true, items: [{ checked: false, text: 'Pack the boat' }] },
    { type: 'table', head: ['Berth', 'Notes'], rows: [['A1', { blocks: [{ type: 'list', items: ['Fuel'] }] }]] },
    { type: 'steps', steps: [{ title: 'Moor', blocks: [{ type: 'list', ordered: true, items: ['Throw the line'] }] }] },
    { type: 'callout', tone: 'info', title: 'Fuel', slots: { body: [para('The dock opens at six.')] } },
  ],
});
const ours = (problems) => problems.filter((p) => p.rule === 'callout-empty' || p.rule === 'list-single-item');

/** The CLI's reply to `args`, run in a temp git root holding doc.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'callout-list-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true });
  }
  return r;
}

test('a callout with only a title, an expandable with an empty body and a one-item bullet list are flagged; a checklist, a list in a table cell or a step and a callout with words are not', async () => {
  const r = await cli(null, ['lint', 'doc.json', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const problems = JSON.parse(r.stdout);
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), [['callout-empty', '/blocks/0'], ['callout-empty', '/blocks/1'], ['list-single-item', '/blocks/2']]);
  assert.equal(problems[0].message, 'the callout "Before you sail" has no words in its body, so readers see a box that says nothing; write what it tells them or remove it');
  assert.equal(problems[1].message, 'the expandable "Tide tables" opens on nothing; write what it holds or remove it');
  assert.equal(problems[2].message, 'the bullet list has one item, which reads better as a paragraph; make it one or add items');
  assert.deepEqual(ours(lint(doc().blocks)), problems);
});

test('lint --fix makes the one-item list a paragraph with its marks and id, and leaves the callouts to the writer', async () => {
  const r = await cli(null, ['lint', 'doc.json', '--fix']);
  assert.match(r.stderr, /doc\.json: fixed list-single-item at \/blocks\/2: bullet list -> paragraph\n/);
  assert.match(r.stderr, /callout-empty at \/blocks\/0/);
  const fixed = JSON.parse(r.stdout).blocks;
  assert.deepEqual(fixed[2], { type: 'paragraph', id: 'fuel', content: fuel() });
  assert.deepEqual(fixed.slice(0, 2), doc().blocks.slice(0, 2));
  assert.deepEqual(fixed.slice(3), doc().blocks.slice(3));
});

test('severities off in portable-doc.json silence each rule', async () => {
  const callouts = JSON.parse((await cli({ lint: { severity: { 'callout-empty': 'off' } } }, ['lint', 'doc.json', '--json'])).stdout);
  assert.deepEqual(callouts.map((p) => p.rule), ['list-single-item']);
  const lists = JSON.parse((await cli({ lint: { severity: { 'list-single-item': 'off' } } }, ['lint', 'doc.json', '--json'])).stdout);
  assert.deepEqual(lists.map((p) => p.rule), ['callout-empty', 'callout-empty']);
  const both = await cli({ lint: { severity: { 'callout-empty': 'off', 'list-single-item': 'off' } } }, ['lint', 'doc.json', '--json']);
  assert.equal(both.status, 0, both.stderr);
});

test('MCP lint gives what the CLI gives, and fix makes the list a paragraph', async () => {
  const { problems } = (await callTool({}, 'lint', { doc: doc() })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), JSON.parse((await cli(null, ['lint', 'doc.json', '--json'])).stdout));
  const reply = (await callTool({}, 'lint', { doc: doc(), fix: true })).structuredContent;
  assert.deepEqual(reply.fixed, [{ rule: 'list-single-item', path: '/blocks/2', before: 'bullet list', after: 'paragraph' }]);
  assert.deepEqual(reply.doc.blocks[2], { type: 'paragraph', id: 'fuel', content: fuel() });
  assert.deepEqual(reply.problems.map((p) => p.rule), ['callout-empty', 'callout-empty']);
});

test('what counts as a body and as a single item', () => {
  const blocks = [
    { type: 'callout', tone: 'info', content: [text('Mind the gap.')] },
    { type: 'callout', tone: 'info', text: 'Mind the gap.' },
    { type: 'callout', tone: 'info', slots: { body: [{ type: 'paragraph', content: [] }] } },
    { type: 'callout', tone: 'info', slots: { body: [{ type: 'image', src: 'gap.png', alt: 'The gap' }] } },
    { type: 'expandable', summary: 'More', children: [para('Tides turn twice a day.')] },
    { type: 'numbered_list', items: ['Cast off'] },
    { type: 'list', items: [{ content: [text('Cast off')], children: [{ type: 'list', items: ['Slowly'] }] }] },
    { type: 'list', items: [{ checked: true, text: 'Cast off' }] },
    { type: 'list', items: ['Cast off', 'Head out'] },
    // An empty paragraph under the item is empty-paragraph's to remove, not something nested: flagged now, so --fix settles in one run.
    { type: 'list', items: [{ content: [text('Moor')], children: [{ type: 'paragraph', content: [] }] }] },
  ];
  assert.deepEqual(ours(lint(blocks)).map((p) => [p.rule, p.path]), [
    ['callout-empty', '/blocks/2'],
    ['list-single-item', '/blocks/5'],
    ['list-single-item', '/blocks/9'],
  ]);
  assert.match(ours(lint(blocks))[1].message, /^the numbered list has one item/);
  assert.deepEqual(fixSingleItemLists(blocks), [
    { rule: 'list-single-item', path: '/blocks/5', message: 'numbered list -> paragraph' },
    { rule: 'list-single-item', path: '/blocks/9', message: 'bullet list -> paragraph' },
  ]);
  assert.deepEqual(blocks[5], { type: 'paragraph', content: [text('Cast off')] });
  assert.deepEqual(blocks[9], { type: 'paragraph', content: [text('Moor')] });
  assert.deepEqual(fixSingleItemLists(blocks), []);
});
