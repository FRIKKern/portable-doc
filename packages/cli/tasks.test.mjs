// SPDX-License-Identifier: Apache-2.0
// tasks <folder> lists the open checklist items across docs: heading and path, --all, --json, --markdown, --count and --check.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-tasks-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['tasks', ...args], io);
  return r;
}

const words = (value) => [{ type: 'text', value }];
const heading = (level, text) => ({ type: 'heading', level, text });
const checklist = (items) => ({ type: 'list', ordered: false, task: true, items });
const docs = path.join(tmp, 'notes');
fs.mkdirSync(docs);
const at = (name) => path.join(docs, name);
const write = (name, doc) => fs.writeFileSync(at(name), JSON.stringify(doc));

const notes = () => ({
  title: 'Standup',
  blocks: [
    heading(1, 'Standup'),
    heading(2, 'Actions'),
    checklist([
      { checked: false, content: words('Book the room'), children: [checklist([{ checked: true, text: 'Ask the team' }, { checked: false, text: 'Send the agenda' }])] },
      { checked: true, content: words('Write the notes') },
    ]),
    heading(2, 'Risks'),
    { type: 'callout', tone: 'info', content: words('Note'), slots: { body: [checklist([{ checked: false, text: 'Check the tide' }])] } },
  ],
});
write('standup.json', notes());
write('plan.json', { title: 'Plan', blocks: [heading(1, 'Plan'), { type: 'tabs', tabs: [{ label: 'One', blocks: [checklist([{ checked: false, text: 'Pack the boat' }])] }] }] });
write('empty.json', { title: 'Empty', blocks: [{ type: 'paragraph', text: 'Nothing to do.' }, { type: 'list', items: ['A plain item'] }] });

test('a folder of docs gives the open items grouped by file, with heading and block path', async () => {
  const r = await call([docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    `${at('plan.json')}\n` +
      '  [ ] Pack the boat  (under Plan)  /blocks/1/tabs/0/blocks/0/items/0\n' +
      `${at('standup.json')}\n` +
      '  [ ] Book the room  (under Actions)  /blocks/2/items/0\n' +
      '  [ ] Send the agenda  (under Actions)  /blocks/2/items/0/children/0/items/1\n' +
      '  [ ] Check the tide  (under Risks)  /blocks/4/slots/body/0/items/0\n',
  );
});

test('--all adds the done items as [x]', async () => {
  const r = await call([at('standup.json'), '--all']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim().split('  ')[0]), [
    '[ ] Book the room',
    '[x] Write the notes',
    '[x] Ask the team',
    '[ ] Send the agenda',
    '[ ] Check the tide',
  ]);
});

test('--json gives one row per item; --count and --markdown agree', async () => {
  const r = await call([docs, '--json', '--all']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows[0], { file: at('plan.json'), path: '/blocks/1/tabs/0/blocks/0', index: 0, checked: false, text: 'Pack the boat', under: 'Plan' });
  assert.deepEqual(rows.slice(1).map((x) => [x.path, x.index, x.checked, x.text, x.under]), [
    ['/blocks/2', 0, false, 'Book the room', 'Actions'],
    ['/blocks/2', 1, true, 'Write the notes', 'Actions'],
    ['/blocks/2/items/0/children/0', 0, true, 'Ask the team', 'Actions'],
    ['/blocks/2/items/0/children/0', 1, false, 'Send the agenda', 'Actions'],
    ['/blocks/4/slots/body/0', 0, false, 'Check the tide', 'Risks'],
  ]);
  assert.deepEqual(JSON.parse((await call([docs, '--json'])).stdout).map((x) => x.text), ['Pack the boat', 'Book the room', 'Send the agenda', 'Check the tide']);
  assert.equal((await call([docs, '--count'])).stdout, `${at('plan.json')}  1 open  0 done\n${at('standup.json')}  3 open  2 done\n`);
  const md = await call([at('plan.json'), '--markdown']);
  assert.equal(md.stdout, `- [ ] Pack the boat (${at('plan.json')}, under Plan)\n`);
  assert.equal((await call([docs, '--json', '--markdown'])).status, 2);
});

test('--check exits 1 while an item is open, then 0 once all are checked', async () => {
  assert.equal((await call([docs, '--check'])).status, 1);
  const done = (list) => list.items.forEach((item) => {
    item.checked = true;
    for (const child of item.children ?? []) done(child);
  });
  const standup = notes();
  done(standup.blocks[2]);
  done(standup.blocks[4].slots.body[0]);
  write('standup.json', standup);
  write('plan.json', { title: 'Plan', blocks: [checklist([{ checked: true, text: 'Pack the boat' }])] });
  const r = await call([docs, '--check']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  write('standup.json', notes());
});

test('a doc with no checklist prints nothing; no file and stdin are usage errors', async () => {
  const r = await call([at('empty.json'), '--all']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal((await call([at('empty.json'), '--check'])).status, 0);
  assert.equal((await call([])).status, 2);
  assert.equal((await call(['-'])).status, 2);
});
