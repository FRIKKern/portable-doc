// SPDX-License-Identifier: Apache-2.0
// The tasks and tree tools give what portable-doc tasks --json and tree --json print for the same doc.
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

const words = (value) => [{ type: 'text', value }];
const heading = (level, text, id) => ({ ...(id ? { id } : {}), type: 'heading', level, text });
const checklist = (items, id) => ({ ...(id ? { id } : {}), type: 'list', ordered: false, task: true, items });

const doc = {
  title: 'Guide',
  blocks: [
    heading(1, 'Guide', 'guide'),
    { id: 'setup', type: 'section', blocks: [heading(2, 'Setup'), checklist([{ checked: false, text: 'Pack the boat' }, { checked: true, text: 'Fuel up' }], 'pack')] },
    heading(2, 'Actions'),
    checklist([{ checked: false, content: words('Book the room'), children: [checklist([{ checked: false, text: 'Send the agenda' }])] }], 'actions'),
    { type: 'callout', tone: 'info', content: words('Note'), slots: { body: [checklist([{ checked: false, text: 'Check the tide' }])] } },
  ],
};
const file = path.join(tmp, 'guide.json');
fs.writeFileSync(file, JSON.stringify(doc));

/** What the CLI prints as JSON for `args`. */
async function cli(args) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(args, io), 0, args.join(' '));
  return JSON.parse(out);
}
const withoutFile = (rows) => rows.map(({ file: _, ...r }) => r);
const call = async (name, args) => {
  const reply = await callTool({}, name, args);
  assert.equal(reply.isError, undefined, JSON.stringify(reply.structuredContent));
  return reply.structuredContent;
};
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('tasks and tree are listed, local, read-only and idempotent; tree takes doc, tasks doc or docs', () => {
  for (const name of ['tasks', 'tree']) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
    assert.deepEqual(tool.inputSchema.required, name === 'tasks' ? [] : ['doc']);
  }
  assert.ok(Object.hasOwn(TOOLS.find((t) => t.name === 'tasks').inputSchema.properties, 'docs'));
});

test('tasks gives the open items in a section, a nested list and a callout body, as portable-doc tasks --json', async () => {
  const { items } = await call('tasks', { doc });
  assert.deepEqual(items, [
    { path: '/blocks/1/blocks/1', index: 0, checked: false, text: 'Pack the boat', under: 'Setup' },
    { path: '/blocks/3', index: 0, checked: false, text: 'Book the room', under: 'Actions' },
    { path: '/blocks/3/items/0/children/0', index: 0, checked: false, text: 'Send the agenda', under: 'Actions' },
    { path: '/blocks/4/slots/body/0', index: 0, checked: false, text: 'Check the tide', under: 'Actions' },
  ]);
  assert.deepEqual(items, withoutFile(await cli(['tasks', file, '--json'])));
  const all = (await call('tasks', { doc, all: true })).items;
  assert.deepEqual(all, withoutFile(await cli(['tasks', file, '--all', '--json'])));
  assert.deepEqual(all[1], { path: '/blocks/1/blocks/1', index: 1, checked: true, text: 'Fuel up', under: 'Setup' });
  assert.deepEqual((await call('tasks', { doc: doc.blocks })).items, items);
  assert.deepEqual((await call('tasks', { doc: { blocks: [heading(1, 'None')] } })).items, []);
  await assert.rejects(callTool({}, 'tasks', { doc, all: 'yes' }), invalid(/all must be true or false/));
  await assert.rejects(callTool({}, 'tasks', { doc: 'a doc' }), invalid(/doc must be an object with a blocks array/));
});

test("check-item takes an item's index, and the id of the list at its path", async () => {
  const [item] = (await call('tasks', { doc })).items;
  const { block } = await call('get', { doc, key: item.path });
  const edited = await call('apply_ops', { doc, ops: [{ op: 'check-item', id: block.id, item: item.index, checked: true }] });
  assert.equal(edited.doc.blocks[1].blocks[1].items[0].checked, true);
  assert.deepEqual((await call('tasks', { doc: edited.doc })).items.map((r) => r.text), ['Book the room', 'Send the agenda', 'Check the tide']);
});

test('tree gives every block with its path, as portable-doc tree --json, with at and depth as --at and --depth', async () => {
  const { blocks } = await call('tree', { doc });
  assert.deepEqual(blocks, await cli(['tree', file, '--json']));
  assert.deepEqual(blocks.slice(0, 3).map((r) => [r.type, r.id, r.path, r.depth]), [
    ['heading', 'guide', '/blocks/0', 1],
    ['section', 'setup', '/blocks/1', 1],
    ['heading', null, '/blocks/1/blocks/0', 2],
  ]);
  assert.ok(blocks.some((r) => r.path === '/blocks/4/slots/body/0'));
  assert.deepEqual((await call('tree', { doc, depth: 1 })).blocks, await cli(['tree', file, '--depth', '1', '--json']));
  const setup = (await call('tree', { doc, at: 'setup' })).blocks;
  assert.deepEqual(setup, await cli(['tree', file, '--at', 'setup', '--json']));
  assert.deepEqual(setup.map((r) => [r.path, r.ancestor]), [['/blocks/1', false], ['/blocks/1/blocks/0', false], ['/blocks/1/blocks/1', false]]);
  assert.deepEqual((await call('tree', { doc, at: '#actions' })).blocks, await cli(['tree', file, '--at', '#actions', '--json']));
  assert.deepEqual((await call('tree', { doc, at: '/blocks/1/blocks/1', depth: 1 })).blocks, await cli(['tree', file, '--at', '/blocks/1/blocks/1', '--depth', '1', '--json']));
  await assert.rejects(callTool({}, 'tree', { doc, at: 'nope' }), invalid(/no block with id "nope"/));
  await assert.rejects(callTool({}, 'tree', { doc, at: '/blocks/9' }), invalid(/no block at "\/blocks\/9"; the nearest is "\/blocks"/));
  await assert.rejects(callTool({}, 'tree', { doc, depth: 0 }), invalid(/depth must be a whole number from 1/));
});
