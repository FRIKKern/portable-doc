// SPDX-License-Identifier: Apache-2.0
// tasks reads @owner and due: from checklist items: --owner, --overdue, --by owner, --today,
// owner and due in --json and --markdown, --check --overdue, and the MCP tasks rows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-tasks-owners-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['tasks', ...args], io);
  return r;
}

const checklist = (items) => ({ type: 'list', ordered: false, task: true, items });
const doc = {
  title: 'Monday',
  blocks: [
    { type: 'heading', level: 1, text: 'Monday' },
    { type: 'heading', level: 2, text: 'Actions' },
    checklist([
      { checked: false, text: '@ada send the draft due:2026-12-01' },
      { checked: false, text: '@bo review' },
      { checked: false, text: 'Book the room due:tomorrow' },
      { checked: false, text: 'Ask the harbour @Ada' },
      { checked: true, text: '@bo file the notes due:2026-11-20' },
    ]),
  ],
};
const folder = path.join(tmp, 'meetings');
fs.mkdirSync(folder);
const file = path.join(folder, 'monday.json');
fs.writeFileSync(file, JSON.stringify(doc));
const TODAY = ['--today', '2026-12-03'];

test('--json rows carry owner and due when the item names them; the words stay as written', async () => {
  const r = await call([folder, '--json', '--all', ...TODAY]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map(({ text, owner, due }) => [text, owner, due]), [
    ['@ada send the draft due:2026-12-01', 'ada', '2026-12-01'],
    ['@bo review', 'bo', undefined],
    ['Book the room due:tomorrow', undefined, '2026-12-04'],
    ['Ask the harbour @Ada', 'Ada', undefined],
    ['@bo file the notes due:2026-11-20', 'bo', '2026-11-20'],
  ]);
  const unowned = JSON.parse(r.stdout)[2];
  assert.ok(!Object.hasOwn(unowned, 'owner'));
});

test('--overdue lists only the open items due before --today, marked (overdue)', async () => {
  const r = await call([folder, '--overdue', ...TODAY]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${file}\n  [ ] @ada send the draft due:2026-12-01  (under Actions)  (overdue)  /blocks/2/items/0\n`);
  assert.equal((await call([folder, '--overdue', '--today', '2026-11-30'])).stdout, '');
});

test('--by owner groups by owner, the unowned last; --owner filters, @ and case optional', async () => {
  const r = await call([folder, '--by', 'owner', ...TODAY]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    '@ada\n' +
      `  [ ] @ada send the draft due:2026-12-01  (under Actions)  (overdue)  ${file}  /blocks/2/items/0\n` +
      '@Ada\n' +
      `  [ ] Ask the harbour @Ada  (under Actions)  ${file}  /blocks/2/items/3\n` +
      '@bo\n' +
      `  [ ] @bo review  (under Actions)  ${file}  /blocks/2/items/1\n` +
      '(no owner)\n' +
      `  [ ] Book the room due:tomorrow  (under Actions)  ${file}  /blocks/2/items/2\n`,
  );
  const ada = JSON.parse((await call([folder, '--owner', 'ada', '--json', ...TODAY])).stdout);
  assert.deepEqual(ada.map((x) => x.index), [0, 3]);
  assert.deepEqual(JSON.parse((await call([folder, '--owner', '@BO', '--json', '--all', ...TODAY])).stdout).map((x) => x.index), [1, 4]);
});

test('--markdown names owner and due; usage errors for a bad --by, --today or --owner', async () => {
  const r = await call([folder, '--owner', 'ada', '--markdown', ...TODAY]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    `- [ ] @ada send the draft due:2026-12-01 (${file}, under Actions, owner @ada, due 2026-12-01, overdue)\n` +
      `- [ ] Ask the harbour @Ada (${file}, under Actions, owner @Ada)\n`,
  );
  assert.equal((await call([folder, '--by', 'file'])).status, 2);
  assert.equal((await call([folder, '--today', '2026-02-30'])).status, 2);
  assert.equal((await call([folder, '--owner', 'a b'])).status, 2);
  assert.equal((await call([folder, '--by', 'owner', '--count'])).status, 2);
});

test('--check exits 1 on any open item; --check --overdue only on an overdue one', async () => {
  assert.equal((await call([folder, '--check', ...TODAY])).status, 1);
  assert.equal((await call([folder, '--check', '--overdue', ...TODAY])).status, 1);
  assert.equal((await call([folder, '--check', '--overdue', '--today', '2026-11-30'])).status, 0);
});

test('MCP tasks rows carry owner and due', async () => {
  const reply = await callTool({}, 'tasks', { doc });
  const { items } = reply.structuredContent;
  assert.deepEqual(items[0], { path: '/blocks/2', index: 0, checked: false, text: '@ada send the draft due:2026-12-01', under: 'Actions', owner: 'ada', due: '2026-12-01' });
  assert.deepEqual(items[1], { path: '/blocks/2', index: 1, checked: false, text: '@bo review', under: 'Actions', owner: 'bo' });
  assert.equal(items.length, 4);
});
