// SPDX-License-Identifier: Apache-2.0
// The tasks and tree tools give the rows portable-doc tasks --json and tree --json print for the same doc.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-tasks-tree-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const words = (value) => [{ type: 'text', value }];
const heading = (level, text) => ({ type: 'heading', level, text });
const checklist = (id, items) => ({ type: 'list', id, ordered: false, task: true, items });

// A checklist with a nested one in its first item, a section holding Setup, and a checklist in a callout body.
const doc = {
  title: 'Trip',
  blocks: [
    heading(1, 'Trip'),
    heading(2, 'Actions'),
    checklist('actions', [
      { checked: false, content: words('Book the room'), children: [checklist('inner', [{ checked: true, text: 'Ask the team' }, { checked: false, text: 'Send the agenda' }])] },
      { checked: true, content: words('Write the notes') },
    ]),
    { type: 'section', blocks: [heading(2, 'Setup'), { type: 'paragraph', content: words('Pack first.') }] },
    { type: 'callout', tone: 'info', content: words('Note'), slots: { body: [{ type: 'list', ordered: false, task: true, items: [{ checked: false, text: 'Check the tide' }] }] } },
  ],
};
const file = path.join(tmp, 'trip.json');
fs.writeFileSync(file, JSON.stringify(doc));

const call = async (name, args) => (await callTool({}, name, { doc, ...args })).structuredContent;
const cliRows = async (args) => {
  const r = await cli(args);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const withoutFile = (rows) => rows.map(({ file: _file, ...row }) => row);
const withoutId = (rows) => rows.map(({ id: _id, ...row }) => row);

test('tasks and tree are listed after graph', () => {
  const at = TOOLS.findIndex((t) => t.name === 'graph');
  assert.deepEqual([TOOLS[at + 1]?.name, TOOLS[at + 2]?.name], ['tasks', 'tree']);
});

test('tasks gives the open items in a nested list and a callout body with paths, indexes and headings, as tasks --json', async () => {
  const { items } = await call('tasks', {});
  assert.deepEqual(items, [
    { path: '/blocks/2', index: 0, checked: false, text: 'Book the room', under: 'Actions', id: 'actions' },
    { path: '/blocks/2/items/0/children/0', index: 1, checked: false, text: 'Send the agenda', under: 'Actions', id: 'inner' },
    { path: '/blocks/4/slots/body/0', index: 0, checked: false, text: 'Check the tide', under: 'Setup', id: null },
  ]);
  assert.deepEqual(withoutId(items), withoutFile(await cliRows(['tasks', file, '--json'])));
});

test('tasks all: true adds the done items, as tasks --all --json', async () => {
  const { items } = await call('tasks', { all: true });
  assert.equal(items.length, 5);
  assert.deepEqual(withoutId(items), withoutFile(await cliRows(['tasks', file, '--all', '--json'])));
});

test("check-item with a row's id and index ticks that item", async () => {
  const [row] = (await call('tasks', {})).items;
  const reply = await callTool({}, 'apply_ops', { doc, ops: [{ op: 'check-item', id: row.id, item: row.index, checked: true }] });
  assert.ok(!reply.isError, JSON.stringify(reply.structuredContent));
  const { items } = await callTool({}, 'tasks', { doc: reply.structuredContent.doc }).then((r) => r.structuredContent);
  assert.deepEqual(items.map((r) => r.text), ['Send the agenda', 'Check the tide']);
});

test('tasks of a doc with no checklist is items []; all that is not a boolean is InvalidParams', async () => {
  assert.deepEqual((await callTool({}, 'tasks', { doc: [{ type: 'paragraph', text: 'none' }] })).structuredContent, { items: [] });
  await assert.rejects(callTool({}, 'tasks', { doc, all: 'yes' }), invalid(/all must be true or false/));
});

test('tree gives every block with its path, as tree --json', async () => {
  const { blocks } = await call('tree', {});
  assert.deepEqual(blocks, await cliRows(['tree', file, '--json']));
  assert.ok(blocks.some((r) => r.path === '/blocks/4/slots/body/0' && r.type === 'list' && r.depth === 2));
});

test('tree at #setup gives that branch only, as tree --at #setup --json', async () => {
  const { blocks } = await call('tree', { at: '#setup' });
  assert.deepEqual(blocks, await cliRows(['tree', file, '--at', '#setup', '--json']));
  assert.deepEqual(blocks.map((r) => [r.path, r.ancestor]), [['/blocks/3', true], ['/blocks/3/blocks/0', false]]);
});

test('tree depth 1 gives the top blocks, as tree --depth 1 --json', async () => {
  const { blocks } = await call('tree', { depth: 1 });
  assert.deepEqual(blocks, await cliRows(['tree', file, '--depth', '1', '--json']));
  assert.deepEqual(blocks.map((r) => r.path), ['/blocks/0', '/blocks/1', '/blocks/2', '/blocks/3', '/blocks/4']);
});

test('tree at a key that finds no block, or depth 0, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'tree', { doc, at: '#setpu' }), invalid(/no heading with anchor "#setpu"; the nearest is "#setup"/));
  await assert.rejects(callTool({}, 'tree', { doc, at: '/blocks/9' }), invalid(/no block at "\/blocks\/9"/));
  await assert.rejects(callTool({}, 'tree', { doc, depth: 0 }), invalid(/depth must be a whole number from 1/));
});
