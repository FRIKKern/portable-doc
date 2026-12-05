// SPDX-License-Identifier: Apache-2.0
// The approvals tool lists each doc sent as approved, stale or unapproved, with who approved it and
// when, as portable-doc approve --status lists a folder holding the same docs, from the same
// approvalState; it reads only and has no way to approve. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';
import { CHANGED } from './tools/approvals.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-approvals-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (id, text) => ({ id, type: 'paragraph', content: [{ type: 'text', value: text }] });
const doc = (title, ...texts) => ({ title, blocks: [{ id: 'top', type: 'heading', level: 1, text: title }, ...texts.map((t, i) => para(`p${i}`, t))] });
const dir = path.join(tmp, 'docs');
fs.mkdirSync(path.join(dir, 'policies'), { recursive: true });
const at = (name) => path.join(dir, name);
const write = (name, d) => fs.writeFileSync(at(name), JSON.stringify(d, null, 2));
const load = (name) => JSON.parse(fs.readFileSync(at(name), 'utf8'));

async function cli(args) {
  let stdout = '';
  const io = { stdout: (x) => void (stdout += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(args, io), 0, `portable-doc ${args.join(' ')}`);
  return stdout;
}

write('policies/leave.json', doc('Leave', 'Ask your lead two weeks before.', 'Leave is booked in the team calendar.'));
write('policies/travel.json', doc('Travel', 'Book trains when the trip is under six hours.'));
write('runbook.json', doc('Runbook', 'Page the person on call.'));
await cli(['approve', at('policies/leave.json'), '--by', 'Ana', '--date', '2026-11-30']);
await cli(['approve', at('policies/travel.json'), '--by', 'Ben', '--date', '2026-12-01', '--note', 'ticket 12']);
// One word of travel changes after its approval.
const travel = load('policies/travel.json');
travel.blocks[1].content[0].value = 'Book trains when the trip is under five hours.';
write('policies/travel.json', travel);

const NAMES = ['policies/leave.json', 'policies/travel.json', 'runbook.json'];
const sent = () => NAMES.map((name) => ({ name, doc: load(name) }));
const approvals = async (docs = sent()) => (await callTool({}, 'approvals', { docs })).structuredContent.docs;

test('an approved doc is approved with by and date, an edited one stale, and one never approved unapproved', async () => {
  assert.deepEqual(await approvals(), [
    { name: 'policies/leave.json', status: 'approved', by: 'Ana', date: '2026-11-30' },
    { name: 'policies/travel.json', status: 'stale', by: 'Ben', date: '2026-12-01', changed: CHANGED },
    { name: 'runbook.json', status: 'unapproved' },
  ]);
});

test('a blocks array, and a new layout or key order, keep the status the hash gives', async () => {
  const leave = load('policies/leave.json');
  const reordered = Object.fromEntries(Object.entries(leave).reverse());
  const rows = await approvals([{ name: 'a.json', doc: reordered }, { name: 'b.json', doc: leave.blocks }]);
  assert.deepEqual(rows.map((r) => r.status), ['approved', 'unapproved']);
});

test('the statuses, approvers and dates are what approve --status --json lists for a folder of the same docs', async () => {
  const listed = JSON.parse(await cli(['approve', '--status', dir, '--json']));
  const byName = Object.fromEntries(listed.map((r) => [path.relative(dir, path.resolve(r.file)).split(path.sep).join('/'), r]));
  assert.deepEqual(Object.keys(byName).sort(), NAMES);
  for (const row of await approvals()) {
    const { state, by, date } = byName[row.name];
    assert.deepEqual({ status: row.status, by: row.by, date: row.date }, { status: state, by, date }, row.name);
  }
});

test('the tool has no way to approve: it takes only docs, says it cannot approve, and changes nothing sent or on disk', async () => {
  const tool = TOOLS.find((t) => t.name === 'approvals');
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['docs']);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.match(tool.description, /cannot approve/);
  const before = NAMES.map((name) => fs.readFileSync(at(name), 'utf8'));
  const docs = sent();
  const copy = JSON.stringify(docs);
  await approvals(docs);
  assert.equal(JSON.stringify(docs), copy);
  assert.deepEqual(NAMES.map((name) => fs.readFileSync(at(name), 'utf8')), before);
  for (const extra of [{ by: 'Ana' }, { approve: true }, { action: 'approve' }]) {
    await assert.rejects(callTool({}, 'approvals', { docs, ...extra }), (error) => error.code === ErrorCode.InvalidParams);
  }
});

test('a name used twice, a name outside the folder and a key beside name and doc are InvalidParams', async () => {
  const [one] = sent();
  for (const [docs, message] of [
    [[one, one], /already the name of an earlier doc/],
    [[{ ...one, name: '../leave.json' }], /must be a relative file name/],
    [[{ ...one, by: 'Ana' }], /takes no key "by"/],
  ]) {
    await assert.rejects(callTool({}, 'approvals', { docs }), (error) => error.code === ErrorCode.InvalidParams && message.test(error.message));
  }
});
