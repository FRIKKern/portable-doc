// SPDX-License-Identifier: Apache-2.0
// The approvals tool: read-only approval status, what portable-doc approve --status --json lists for the same
// docs written to a folder, from the same function. It has no way to approve. Synthetic docs in a temp folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { approved } from '../cli/approval.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-approvals-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const p = (id, text) => ({ id, type: 'paragraph', content: [{ type: 'text', value: text }] });
const LEAVE = { title: 'Leave policy', blocks: [p('days', 'Staff take 25 days of leave a year.')] };
const SIGNED = approved(LEAVE, { by: 'Ana Example', date: '2026-11-20' });
const EDITED = { ...SIGNED, blocks: [p('days', 'Staff take 30 days of leave a year.')] };
const DOCS = [
  { name: 'leave.json', doc: SIGNED },
  { name: 'travel.json', doc: EDITED },
  { name: 'notes.json', doc: { title: 'Notes', blocks: [p('n', 'Draft.')] } },
];
const invalid = (e) => e.code === ErrorCode.InvalidParams;

const reply = async (docs) => {
  const r = await callTool({}, 'approvals', { docs });
  assert.equal(r.isError, undefined, r.content?.[0]?.text);
  return r.structuredContent.docs;
};

test('approved with by and date; one changed word is stale; no approval is unapproved', async () => {
  assert.deepEqual(await reply(DOCS), [
    { name: 'leave.json', status: 'approved', by: 'Ana Example', date: '2026-11-20' },
    { name: 'notes.json', status: 'unapproved' },
    { name: 'travel.json', status: 'stale', by: 'Ana Example', date: '2026-11-20', changed: 'approved by Ana Example on 2026-11-20, and the content changed since' },
  ]);
  // A new key order is the same content: still approved.
  const [row] = await reply([{ name: 'leave.json', doc: { blocks: SIGNED.blocks, meta: SIGNED.meta, title: SIGNED.title } }]);
  assert.equal(row.status, 'approved');
});

test('the tool has no way to approve: one argument, read-only, and the doc it is given stays as it was', async () => {
  const tool = TOOLS.find((t) => t.name === 'approvals');
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['docs']);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.match(tool.description, /cannot approve/);
  const doc = structuredClone(LEAVE);
  for (const extra of [{ by: 'Ana Example' }, { action: 'approve' }, { approve: true }]) {
    await assert.rejects(callTool({}, 'approvals', { docs: [{ name: 'leave.json', doc }], ...extra }), invalid);
  }
  await assert.rejects(callTool({}, 'approvals', { docs: [{ name: 'leave.json', doc, by: 'Ana Example' }] }), invalid);
  const [row] = await reply([{ name: 'leave.json', doc }]);
  assert.equal(row.status, 'unapproved');
  assert.deepEqual(doc, LEAVE);
  await assert.rejects(callTool({}, 'approvals', { docs: [] }), invalid);
  await assert.rejects(callTool({}, 'approvals', { docs: [{ name: '../leave.json', doc }] }), invalid);
});

test('statuses equal approve --status --json on a folder of the same docs', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'f-'));
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['approve', '--status', dir, '--json'], io), 0);
  const cli = JSON.parse(out)
    .map(({ file, state, ...rest }) => ({ name: path.relative(dir, path.resolve(file)), status: state, ...rest }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  const tool = (await reply(DOCS)).map(({ changed, ...row }) => row);
  assert.deepEqual(tool, cli);
});
