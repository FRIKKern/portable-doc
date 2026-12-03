// SPDX-License-Identifier: Apache-2.0
// MCP tasks on a list of { name, doc } gives the rows portable-doc tasks --json prints for a folder
// holding the same docs under those names, each with its doc's name for file, by the same item walk.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const heading = (level, text) => ({ type: 'heading', level, text });
const checklist = (id, items) => ({ id, type: 'list', ordered: false, task: true, items });
const open = (text) => ({ checked: false, text });
const done = (text) => ({ checked: true, text });

const monday = {
  title: 'Monday',
  blocks: [heading(1, 'Monday'), heading(2, 'Actions'), checklist('m-actions', [open('@ada send the draft due:2026-12-01'), done('Book the room'), open('Order coffee @bo')])],
};
const tuesday = {
  title: 'Tuesday',
  blocks: [
    { id: 'plan', type: 'section', blocks: [heading(2, 'Plan'), checklist('t-plan', [done('Fuel up'), { checked: false, text: 'Pack the boat', children: [checklist('t-sub', [open('Rope')])] }])] },
    { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Note' }], slots: { body: [checklist('t-note', [open('Check the tide')])] } },
  ],
};
const archive = [heading(2, 'Old'), checklist('a-old', [done('Paint the hull')])];
const plain = { title: 'Plain', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'No list here.' }] }] };

// Given out of name order: the reply follows the names, as a folder's files are sorted.
const docs = [
  { name: 'notes/tuesday.json', doc: tuesday },
  { name: 'archive.json', doc: archive },
  { name: 'notes/monday.json', doc: monday },
  { name: 'plain.json', doc: plain },
];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-tasks-sets-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const folder = path.join(tmp, 'notes-set');
for (const d of docs) {
  fs.mkdirSync(path.dirname(path.join(folder, d.name)), { recursive: true });
  fs.writeFileSync(path.join(folder, d.name), JSON.stringify(d.doc));
}

/** tasks --json on the folder, each row's file made relative to it and named name, as the tool names it. */
async function cli(flags = []) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['tasks', folder, '--json'].concat(flags), io), 0);
  return JSON.parse(out).map(({ file, ...r }) => ({ name: path.relative(folder, file).split(path.sep).join('/'), ...r }));
}
async function call(args) {
  const reply = await callTool({}, 'tasks', args);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  return reply.structuredContent;
}
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('docs gives the open items of every doc with its name, path and index, as tasks --json gives for the folder', async () => {
  const { items } = await call({ docs });
  assert.deepEqual(items, await cli());
  assert.deepEqual(
    items.map((r) => [r.name, r.path, r.index, r.text, r.under]),
    [
      ['notes/monday.json', '/blocks/2', 0, '@ada send the draft due:2026-12-01', 'Actions'],
      ['notes/monday.json', '/blocks/2', 2, 'Order coffee @bo', 'Actions'],
      ['notes/tuesday.json', '/blocks/0/blocks/1', 1, 'Pack the boat', 'Plan'],
      ['notes/tuesday.json', '/blocks/0/blocks/1/items/1/children/0', 0, 'Rope', 'Plan'],
      ['notes/tuesday.json', '/blocks/1/slots/body/0', 0, 'Check the tide', 'Plan'],
    ],
  );
  assert.deepEqual([items[0].owner, items[0].due, items[1].owner, items[1].due], ['ada', '2026-12-01', 'bo', undefined]);
  assert.ok(items.every((r) => r.checked === false));
});

test('all: true adds the done items of every doc, as tasks --all --json', async () => {
  const { items } = await call({ docs, all: true });
  assert.deepEqual(items, await cli(['--all']));
  assert.deepEqual(
    items.filter((r) => r.checked).map((r) => [r.name, r.text]),
    [
      ['archive.json', 'Paint the hull'],
      ['notes/monday.json', 'Book the room'],
      ['notes/tuesday.json', 'Fuel up'],
    ],
  );
  assert.deepEqual((await call({ docs: [{ name: 'plain.json', doc: plain }], all: true })).items, []);
});

test('doc and docs together, neither, a bad entry, a name twice or over 200 docs is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'tasks', { doc: monday, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'tasks', {}), invalid(/tasks needs doc, or docs/));
  await assert.rejects(callTool({}, 'tasks', { docs: [] }), invalid(/docs must be an array of 1 to 200/));
  await assert.rejects(callTool({}, 'tasks', { docs: [monday] }), invalid(/docs\[0\] takes no key "title"/));
  await assert.rejects(callTool({}, 'tasks', { docs: [{ name: '../up.json', doc: monday }] }), invalid(/docs\[0\]\.name must be a relative file name/));
  await assert.rejects(callTool({}, 'tasks', { docs: [{ name: 'a.json', doc: monday }, { name: 'a.json', doc: tuesday }] }), invalid(/docs\[1\]\.name "a\.json" is already the name/));
  await assert.rejects(callTool({}, 'tasks', { docs: [{ name: 'a.json', doc: 'not a doc' }] }), invalid(/docs\[0\]\.doc/));
  await assert.rejects(callTool({}, 'tasks', { docs, all: 'yes' }), invalid(/all must be true or false/));
  const many = Array.from({ length: 201 }, (_, i) => ({ name: `n${i}.json`, doc: plain }));
  await assert.rejects(callTool({}, 'tasks', { docs: many }), invalid(/docs must be an array of 1 to 200/));
});
