// SPDX-License-Identifier: Apache-2.0
// The tasks and tree MCP tools give the rows portable-doc tasks --json and tree --json print, and check-item ticks a listed item.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const words = (value) => [{ type: 'text', value }];
const heading = (level, text) => ({ type: 'heading', level, text });
const checklist = (items, id) => ({ ...(id ? { id } : {}), type: 'list', ordered: false, task: true, items });
const doc = {
  title: 'Harbour guide',
  blocks: [
    heading(1, 'Harbour guide'),
    { id: 'setup', type: 'section', blocks: [heading(2, 'Setup'), checklist([{ checked: true, text: 'Pack the sails' }, { checked: false, text: 'Fill the tank' }], 'gear')] },
    heading(2, 'Mooring'),
    {
      type: 'callout',
      tone: 'info',
      content: words('Note'),
      slots: { body: [checklist([{ checked: false, content: words('Tie up'), children: [checklist([{ checked: false, text: 'Bow line' }, { checked: true, text: 'Stern line' }])] }])] },
    },
  ],
};

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-tasks-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const file = path.join(tmp, 'guide.json');
fs.writeFileSync(file, JSON.stringify(doc));

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const status = await main([...args, file, '--json'], io);
  assert.equal(status, 0, args.join(' '));
  return JSON.parse(stdout);
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('tree and tasks are listed, local, read-only and idempotent, and take doc', () => {
  for (const name of ['tree', 'tasks']) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
    assert.deepEqual(tool.inputSchema.required, ['doc']);
  }
  assert.deepEqual(Object.keys(TOOLS.find((t) => t.name === 'tree').inputSchema.properties), ['doc', 'at', 'depth']);
  assert.deepEqual(Object.keys(TOOLS.find((t) => t.name === 'tasks').inputSchema.properties), ['doc', 'all']);
});

test('tasks gives the open items in a section, a callout body and a nested list, as tasks --json does', async () => {
  const { items } = (await callTool({}, 'tasks', { doc })).structuredContent;
  assert.deepEqual(
    items.map((r) => [r.path, r.index, r.checked, r.text, r.under, r.id]),
    [
      ['/blocks/1/blocks/1', 1, false, 'Fill the tank', 'Setup', 'gear'],
      ['/blocks/3/slots/body/0', 0, false, 'Tie up', 'Mooring', null],
      ['/blocks/3/slots/body/0/items/0/children/0', 0, false, 'Bow line', 'Mooring', null],
    ],
  );
  const rows = (await cli(['tasks'])).map(({ file: _, ...r }) => r);
  assert.deepEqual(items.map(({ id: _, ...r }) => r), rows);
  const all = (await callTool({}, 'tasks', { doc: doc.blocks, all: true })).structuredContent.items;
  assert.deepEqual(all.map(({ id: _, ...r }) => r), (await cli(['tasks', '--all'])).map(({ file: _, ...r }) => r));
  assert.equal(all.length, 5);
});

test('check-item at a listed id and index ticks it, and tasks no longer lists it', async () => {
  const [first] = (await callTool({}, 'tasks', { doc })).structuredContent.items;
  const reply = await callTool({}, 'apply_ops', { doc, ops: [{ op: 'check-item', id: first.id, item: first.index, checked: true }] });
  assert.equal(reply.isError, undefined);
  const edited = reply.structuredContent.doc;
  assert.equal(edited.blocks[1].blocks[1].items[1].checked, true);
  const left = (await callTool({}, 'tasks', { doc: edited })).structuredContent.items;
  assert.deepEqual(left.map((r) => r.text), ['Tie up', 'Bow line']);
});

test('a doc with no checklist gives items: [], and a bad all or doc is InvalidParams', async () => {
  assert.deepEqual((await callTool({}, 'tasks', { doc: [heading(1, 'Empty')] })).structuredContent, { items: [] });
  await assert.rejects(callTool({}, 'tasks', { doc, all: 'yes' }), invalid(/all must be true or false/));
  await assert.rejects(callTool({}, 'tasks', { doc: 'a doc' }), invalid(/doc must be an object with a blocks array/));
});

test('tree gives every block with its path, as tree --json does', async () => {
  const { blocks } = (await callTool({}, 'tree', { doc })).structuredContent;
  assert.deepEqual(blocks, await cli(['tree']));
  assert.deepEqual(blocks.slice(0, 4).map((r) => [r.type, r.path, r.id, r.depth]), [
    ['heading', '/blocks/0', null, 1],
    ['section', '/blocks/1', 'setup', 1],
    ['heading', '/blocks/1/blocks/0', null, 2],
    ['list', '/blocks/1/blocks/1', 'gear', 2],
  ]);
  assert.ok(blocks.some((r) => r.path === '/blocks/3/slots/body/0/items/0/children/0'));
  const top = (await callTool({}, 'tree', { doc, depth: 1 })).structuredContent.blocks;
  assert.deepEqual(top, await cli(['tree', '--depth', '1']));
  assert.deepEqual(top.map((r) => r.path), ['/blocks/0', '/blocks/1', '/blocks/2', '/blocks/3']);
});

test('tree at a section id gives only that section, and at #setup the branch tree --at gives', async () => {
  const section = (await callTool({}, 'tree', { doc, at: 'setup' })).structuredContent.blocks;
  assert.deepEqual(section, await cli(['tree', '--at', 'setup']));
  assert.deepEqual(section.map((r) => r.path), ['/blocks/1', '/blocks/1/blocks/0', '/blocks/1/blocks/1']);
  const anchor = (await callTool({}, 'tree', { doc, at: '#setup' })).structuredContent.blocks;
  assert.deepEqual(anchor, await cli(['tree', '--at', '#setup']));
  assert.ok(anchor.every((r) => r.path.startsWith('/blocks/1')), 'only the setup section');
  assert.ok(anchor.some((r) => r.path === '/blocks/1/blocks/0' && r.ancestor === false));
});

test('tree with an at that names no block, or a bad depth, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'tree', { doc, at: '#nowhere' }), invalid(/no heading with anchor "#nowhere"/));
  await assert.rejects(callTool({}, 'tree', { doc, at: '/blocks/9' }), invalid(/no block at "\/blocks\/9"; the nearest is "\/blocks"/));
  await assert.rejects(callTool({}, 'tree', { doc, depth: 0 }), invalid(/depth must be a whole number from 1/));
});
