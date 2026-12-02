import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Launch' },
    {
      type: 'section',
      id: 'setup-section',
      blocks: [
        { type: 'heading', level: 2, text: 'Setup' },
        { type: 'list', id: 'gear', task: true, items: [{ content: text('Check the charts'), checked: false }] },
        {
          type: 'callout',
          tone: 'info',
          content: text('Before you start'),
          slots: { body: [{ type: 'list', id: 'prep', task: true, items: [{ content: text('Charge the radio'), checked: true }, { content: text('Fill the tank'), checked: false }] }] },
        },
      ],
    },
    { type: 'heading', level: 2, text: 'Crew' },
    {
      type: 'list',
      id: 'crew',
      items: [{ content: text('Deck'), children: [{ type: 'list', id: 'deck', task: true, items: [{ content: text('Coil the lines'), checked: false }, { content: text('Stow the fenders'), checked: true }] }] }],
    },
  ],
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-tasks-tree-'));
const file = path.join(dir, 'launch.json');
fs.writeFileSync(file, JSON.stringify(doc));

async function cli(args) {
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const status = await main(args, io);
  assert.equal(status, 0, stderr);
  return JSON.parse(stdout);
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('tasks and tree are listed, local, read-only and idempotent, and take doc', () => {
  for (const name of ['tasks', 'tree']) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
    assert.deepEqual(tool.inputSchema.required, ['doc']);
  }
});

test('tasks gives the open items with path, index and heading, as portable-doc tasks --json does', async () => {
  const reply = await callTool({}, 'tasks', { doc });
  assert.equal(reply.isError, undefined);
  const want = [
    { path: '/blocks/1/blocks/1', index: 0, checked: false, text: 'Check the charts', under: 'Setup' },
    { path: '/blocks/1/blocks/2/slots/body/0', index: 1, checked: false, text: 'Fill the tank', under: 'Setup' },
    { path: '/blocks/3/items/0/children/0', index: 0, checked: false, text: 'Coil the lines', under: 'Crew' },
  ];
  assert.deepEqual(reply.structuredContent, { items: want });
  const rows = (await cli(['tasks', file, '--json'])).map(({ file: _, ...r }) => r);
  assert.deepEqual(rows, want);
  const all = (await callTool({}, 'tasks', { doc: doc.blocks, all: true })).structuredContent.items;
  assert.deepEqual(all, (await cli(['tasks', file, '--json', '--all'])).map(({ file: _, ...r }) => r));
  assert.equal(all.length, 5);
  await assert.rejects(callTool({}, 'tasks', { doc, all: 'yes' }), invalid(/all must be true or false/));
  await assert.rejects(callTool({}, 'tasks', { doc: 'a doc' }), invalid(/doc must be an object with a blocks array/));
  assert.deepEqual((await callTool({}, 'tasks', { doc: { blocks: [doc.blocks[0]] } })).structuredContent, { items: [] });
});

test('check-item at the list a tasks row names, by the id get gives at its path, with its index, checks that item', async () => {
  const [row] = (await callTool({}, 'tasks', { doc })).structuredContent.items;
  const { block } = (await callTool({}, 'get', { doc, key: row.path })).structuredContent;
  assert.equal(block.id, 'gear');
  const reply = await callTool({}, 'apply_ops', { doc, ops: [{ op: 'check-item', id: block.id, item: row.index, checked: true }] });
  assert.equal(reply.isError, undefined, JSON.stringify(reply.structuredContent));
  const after = (await callTool({}, 'tasks', { doc: reply.structuredContent.doc })).structuredContent.items;
  assert.deepEqual(after.map((r) => r.text), ['Fill the tank', 'Coil the lines']);
  const ticked = (await callTool({}, 'tasks', { doc: reply.structuredContent.doc, all: true })).structuredContent.items.find((r) => r.path === row.path);
  assert.deepEqual(ticked, { ...row, checked: true });
});

test('tree gives every block with its path, as portable-doc tree --json does', async () => {
  const reply = await callTool({}, 'tree', { doc });
  assert.equal(reply.isError, undefined);
  const { blocks } = reply.structuredContent;
  assert.deepEqual(blocks, await cli(['tree', file, '--json']));
  assert.ok(blocks.some((r) => r.path === '/blocks/3/items/0/children/0' && r.id === 'deck' && r.depth === 2));
  assert.deepEqual((await callTool({}, 'tree', { doc, depth: 1 })).structuredContent.blocks, await cli(['tree', file, '--json', '--depth', '1']));
  assert.ok((await callTool({}, 'tree', { doc, depth: 1 })).structuredContent.blocks.every((r) => r.depth === 1));
});

test('tree at a section gives only that section and what it holds; at #setup as tree --at does', async () => {
  const section = (await callTool({}, 'tree', { doc, at: 'setup-section' })).structuredContent.blocks;
  assert.deepEqual(section, await cli(['tree', file, '--json', '--at', 'setup-section']));
  assert.ok(section.length > 1);
  assert.ok(section.every((r) => r.path === '/blocks/1' || r.path.startsWith('/blocks/1/')));
  const anchored = (await callTool({}, 'tree', { doc, at: '#setup' })).structuredContent.blocks;
  assert.deepEqual(anchored, await cli(['tree', file, '--json', '--at', '#setup']));
  assert.deepEqual(anchored.filter((r) => !r.ancestor).map((r) => r.path), ['/blocks/1/blocks/0']);
  await assert.rejects(callTool({}, 'tree', { doc, at: '/blocks/9' }), invalid(/no block at "\/blocks\/9"; the nearest is "\/blocks"/));
  await assert.rejects(callTool({}, 'tree', { doc, depth: 0 }), invalid(/depth must be a whole number from 1/));
});
