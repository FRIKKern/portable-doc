// SPDX-License-Identifier: Apache-2.0
// MCP tasks on a list of { name, doc } gives the checklist items across the docs, each row with its doc's name,
// as portable-doc tasks --json prints them for the same docs as files. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const words = (value) => [{ type: 'text', value }];
const heading = (level, text) => ({ type: 'heading', level, text });
const checklist = (items) => ({ type: 'list', ordered: false, task: true, items });
const docs = [
  { name: 'standup.json', doc: { title: 'Standup', blocks: [heading(2, 'Actions'), checklist([{ checked: false, text: 'Book the room' }, { checked: true, text: 'Send the agenda' }])] } },
  {
    name: 'harbour/moorings.json',
    doc: [
      heading(1, 'Moorings'),
      { type: 'section', blocks: [heading(2, 'Before winter'), checklist([{ checked: false, content: words('Lift the boat'), children: [checklist([{ checked: false, text: 'Drain the tank' }])] }])] },
    ],
  },
  { name: 'retro.json', doc: { title: 'Retro', blocks: [{ type: 'callout', tone: 'info', content: words('Note'), slots: { body: [checklist([{ checked: true, text: 'Thank the crew' }, { checked: false, text: 'Fix the gate' }])] } }] } },
];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-tasks-sets-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const files = docs.map((d) => {
  const file = path.join(tmp, d.name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(d.doc));
  return file;
});

/** The rows portable-doc tasks --json prints for the files, each file as the name it was written under. */
async function cli(extra = []) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['tasks', ...files, '--json', ...extra], io), 0);
  return JSON.parse(out).map(({ file, ...r }) => ({ name: docs[files.indexOf(path.resolve(tmp, file))]?.name ?? file, ...r }));
}
const call = async (args) => {
  const reply = await callTool({}, 'tasks', args);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  return reply.structuredContent.items;
};
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('three docs give their open items with names, paths and indexes, as portable-doc tasks --json on the same files', async () => {
  const items = await call({ docs });
  assert.deepEqual(items, [
    { name: 'standup.json', path: '/blocks/1', index: 0, checked: false, text: 'Book the room', under: 'Actions' },
    { name: 'harbour/moorings.json', path: '/blocks/1/blocks/1', index: 0, checked: false, text: 'Lift the boat', under: 'Before winter' },
    { name: 'harbour/moorings.json', path: '/blocks/1/blocks/1/items/0/children/0', index: 0, checked: false, text: 'Drain the tank', under: 'Before winter' },
    { name: 'retro.json', path: '/blocks/0/slots/body/0', index: 1, checked: false, text: 'Fix the gate', under: null },
  ]);
  assert.deepEqual(items, await cli());
});

test('all: true adds the done items, as tasks --all --json', async () => {
  const items = await call({ docs, all: true });
  assert.deepEqual(items.filter((r) => r.checked).map((r) => [r.name, r.text]), [['standup.json', 'Send the agenda'], ['retro.json', 'Thank the crew']]);
  assert.deepEqual(items, await cli(['--all']));
  assert.deepEqual(await call({ docs: [{ name: 'empty.json', doc: { blocks: [heading(1, 'None')] } }] }), []);
});

test('doc and docs together, neither, or a bad entry is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'tasks', { doc: docs[0].doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'tasks', {}), invalid(/needs doc, or docs/));
  await assert.rejects(callTool({}, 'tasks', { docs: [] }), invalid(/1 to 200/));
  await assert.rejects(callTool({}, 'tasks', { docs: [docs[0], docs[0]] }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'tasks', { docs: [{ name: '../up.json', doc: docs[0].doc }] }), invalid(/relative file name/));
  await assert.rejects(callTool({}, 'tasks', { docs: [{ name: 'a.json', doc: 'a doc' }] }), invalid(/docs\[0\]\.doc/));
  await assert.rejects(callTool({}, 'tasks', { docs, all: 'yes' }), invalid(/all must be true or false/));
});
