// SPDX-License-Identifier: Apache-2.0
// approve records who approved a doc's exact text: meta.approval { by, date, hash }; a changed word makes it
// stale in approve --status and in check's approval check for docs approvals.required takes, a new layout does
// not; an approver approvals.approvers lacks is refused; a doc outside the required globs is not checked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { contentHash } from './approval.js';
import { main } from './index.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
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

const POLICY = { title: 'Leave policy', blocks: [{ type: 'heading', level: 1, text: 'Leave policy' }, { type: 'paragraph', text: 'Staff get 25 days of leave a year.' }] };
const NOTE = { title: 'Team notes', blocks: [{ type: 'heading', level: 1, text: 'Team notes' }, { type: 'paragraph', text: 'Lunch is at noon.' }] };

function repo(config) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'approvals-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'policies'));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  fs.writeFileSync(path.join(dir, 'policies', 'policy.json'), JSON.stringify(POLICY, null, 2));
  fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify(NOTE, null, 2));
  return dir;
}
const readJson = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const approvalLines = (out) => out.split('\n').filter((l) => / approval /.test(l) || l.startsWith('approval:'));

test('approve --by Ana records by, date and a hash of the content, and --status shows it approved', async () => {
  const dir = repo(null);
  const r = await call(dir, ['approve', 'policies/policy.json', '--by', 'Ana', '--date', '2026-12-05', '--note', 'HR-12']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /policies\/policy\.json: approved by Ana on 2026-12-05/);
  const doc = readJson(dir, 'policies/policy.json');
  assert.deepEqual(doc.meta.approval, { by: 'Ana', date: '2026-12-05', hash: contentHash(POLICY), note: 'HR-12' });
  assert.match(doc.meta.approval.hash, /^[0-9a-f]{64}$/);
  assert.deepEqual(doc.blocks, POLICY.blocks);
  const s = await call(dir, ['approve', '--status', '.', '--json']);
  assert.equal(s.status, 0, s.stderr);
  assert.deepEqual(JSON.parse(s.stdout), [
    { file: 'notes.json', state: 'unapproved' },
    { file: 'policies/policy.json', state: 'approved', by: 'Ana', date: '2026-12-05' },
  ]);
});

test('editing a word makes the approval stale in --status and in check for a required glob', async () => {
  const dir = repo({ approvals: { required: ['policies/**'] } });
  assert.equal((await call(dir, ['approve', 'policies/policy.json', '--by', 'Ana', '--date', '2026-12-05'])).status, 0);
  const clean = await call(dir, ['check', '.']);
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.deepEqual(approvalLines(clean.stdout), ['approval: 0 problems']);
  const doc = readJson(dir, 'policies/policy.json');
  doc.blocks[1].text = 'Staff get 20 days of leave a year.';
  fs.writeFileSync(path.join(dir, 'policies', 'policy.json'), JSON.stringify(doc, null, 2));
  const s = await call(dir, ['approve', '--status', 'policies']);
  assert.equal(s.stdout, 'policies/policy.json: stale (Ana, 2026-12-05)\n');
  const r = await call(dir, ['check', '.']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /policies\/policy\.json: approval approval-stale at \/meta\/approval: approved by Ana on 2026-12-05, and the content changed since/);
  assert.equal((await call(dir, ['check', '.', '--skip', 'approval'])).status, 0);
});

test('re-indenting and reordering keys keeps the approval', async () => {
  const dir = repo({ approvals: { required: ['policies/**'] } });
  await call(dir, ['approve', 'policies/policy.json', '--by', 'Ana', '--date', '2026-12-05']);
  const { meta, ...rest } = readJson(dir, 'policies/policy.json');
  fs.writeFileSync(path.join(dir, 'policies', 'policy.json'), JSON.stringify({ blocks: rest.blocks, meta, title: rest.title }, null, '\t'));
  assert.equal((await call(dir, ['approve', '--status', 'policies'])).stdout, 'policies/policy.json: approved (Ana, 2026-12-05)\n');
  const r = await call(dir, ['check', '.']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('an approver approvals.approvers lacks is refused and the doc is left as it was', async () => {
  const dir = repo({ approvals: { required: ['policies/**'], approvers: ['Ana', 'Ben'] } });
  const before = fs.readFileSync(path.join(dir, 'policies', 'policy.json'), 'utf8');
  const r = await call(dir, ['approve', 'policies/policy.json', '--by', 'Mallory']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /"?Mallory"? is not in portable-doc\.json's approvals\.approvers: Ana, Ben/);
  assert.equal(fs.readFileSync(path.join(dir, 'policies', 'policy.json'), 'utf8'), before);
  assert.equal((await call(dir, ['approve', 'policies/policy.json', '--by', 'Ben', '--date', '2026-12-05'])).status, 0);
});

test('check names an unapproved doc in a required area, and never a doc outside the globs', async () => {
  const dir = repo({ approvals: { required: ['policies/**'] } });
  const r = await call(dir, ['check', '.', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout).filter((p) => p.check === 'approval');
  assert.deepEqual(rows.map((p) => [p.file, p.rule]), [['policies/policy.json', 'unapproved']]);
  // With no approvals in portable-doc.json the check does not run, and --only approval says why.
  const none = repo(null);
  assert.deepEqual(approvalLines((await call(none, ['check', '.'])).stdout), []);
  const only = await call(none, ['check', '.', '--only', 'approval']);
  assert.equal(only.status, 2);
  assert.match(only.stderr, /portable-doc\.json sets no approvals/);
});

test('approve refuses a bad date, a folder, a missing --by and a bad approvals key', async () => {
  const dir = repo(null);
  for (const args of [['policies/policy.json', '--by', 'Ana', '--date', '2026-13-40'], ['policies', '--by', 'Ana'], ['policies/policy.json'], ['--status', '--by', 'Ana']]) {
    assert.equal((await call(dir, ['approve', ...args])).status, 2, args.join(' '));
  }
  const bad = repo({ approvals: { required: 'policies/**' } });
  const r = await call(bad, ['check', '.']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /"approvals\.required" must be a list of doc globs/);
});
