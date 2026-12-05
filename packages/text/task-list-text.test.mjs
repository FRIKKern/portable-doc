// SPDX-License-Identifier: Apache-2.0
// task-board and task-list blocks write their stored snapshot readably in every text writer:
// each status a group in the board's column order, its tasks a checklist ticked when done, with
// the owner after the title. Only the snapshot is read; the block's query never is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';

const snapshot = [
  { title: 'Ship it', status: 'done', worker: 'cy' },
  { title: 'Write spec', status: 'open', worker: 'ann' },
  { title: 'Build it', status: 'in_progress', worker: 'bo', priority: 'p1' },
];
const board = { type: 'task-board', snapshot };
const list = { type: 'task-list', title: 'Launch', snapshot: [...snapshot.slice(0, 2).map((r) => ({ ...r, phase: 'Alpha' })), snapshot[2]] };
const chat = (blocks) => toChatMessages(blocks, { flavor: 'slack' }).join('\n');

/** Where each of `words` first shows in `out`, asserting each is there and each comes after the last. */
function inOrder(out, words) {
  let at = -1;
  for (const w of words) {
    const next = out.indexOf(w, at + 1);
    assert.ok(next > at, `${JSON.stringify(w)} after ${at} in:\n${out}`);
    at = next;
  }
}

test('a task-board writes a group per status in column order, done tasks checked, owners after titles', () => {
  const text = toPlainText([board]);
  inOrder(text, ['Open (1)', '- [ ] Write spec (ann)', 'In progress (1)', '- [ ] Build it (P1 · bo)', 'Done (1)', '- [x] Ship it (cy)']);
  inOrder(chat([board]), ['Open (1)', '- [ ] Write spec (ann)', 'In progress (1)', '- [ ] Build it', 'Done (1)', '- [x] Ship it (cy)']);
  inOrder(toMarkdown([board]), ['**Open** (1)', '- [ ] Write spec (ann)', '**In progress** (1)', '- [ ] Build it', '**Done** (1)', '- [x] Ship it (cy)']);
  inOrder(toEmailHtml([board]), ['<strong>Open</strong> (1)', '☐ Write spec (ann)', '<strong>In progress</strong> (1)', '☐ Build it', '<strong>Done</strong> (1)', '☑ Ship it (cy)']);
});

test('a task-list writes its title above the same status groups, each task with its phase and owner', () => {
  inOrder(toPlainText([list]), ['Launch', '1 in flight · 0 ready · 1 done · 33%', 'Open (1)', '- [ ] Write spec (Alpha · ann)', 'In progress (1)', '- [ ] Build it', 'Done (1)', '- [x] Ship it (Alpha · cy)']);
  inOrder(toMarkdown([list]), ['**Launch**', '**Open** (1)', '- [ ] Write spec (Alpha · ann)', '**Done** (1)', '- [x] Ship it (Alpha · cy)']);
  inOrder(chat([list]), ['Launch', 'Open (1)', '- [ ] Write spec', 'Done (1)', '- [x] Ship it']);
  inOrder(toEmailHtml([list]), ['<strong>Launch</strong>', '<strong>Open</strong> (1)', '☐ Write spec (Alpha · ann)', '<strong>Done</strong> (1)', '☑ Ship it (Alpha · cy)']);
});

test('a status with no column goes in Open and keeps its word', () => {
  inOrder(toPlainText([{ type: 'task-board', snapshot: [{ title: 'Odd', status: 'parked' }] }]), ['Open (1)', '- [ ] Odd (parked)']);
});

test('an empty snapshot writes "No tasks" in every writer, and the query is never read', () => {
  let asked = 0;
  const empty = (type) => Object.defineProperty({ type, snapshot: [] }, 'query', { enumerable: true, get: () => (asked++, { status: 'open' }) });
  for (const type of ['task-board', 'task-list']) {
    for (const write of [toPlainText, toMarkdown, toEmailHtml, chat]) assert.match(write([empty(type)]), /No tasks/, `${type} ${write.name}`);
  }
  for (const write of [toPlainText, toMarkdown, toEmailHtml, chat]) write([Object.defineProperty({ type: 'task-board', snapshot }, 'query', { get: () => (asked++, {}) })]);
  assert.equal(asked, 0);
});
