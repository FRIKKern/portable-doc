// A task board or task list shared as text keeps its tasks: each text writer writes the snapshot
// stored in the doc as checklists, grouped by status in the board's column order (a list by its
// phases), each task checked when done, with its owner and due date after its title. Only the
// snapshot is read: the block's query is never touched.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';

// A board's to-do, doing and done columns: open, in progress and done on the status ladder.
const board = () => ({
  type: 'task-board',
  query: { status: 'any' },
  snapshot: [
    { title: 'Ship the release', status: 'done', worker: 'Cy' },
    { title: 'Write the spec', status: 'open', worker: 'Ada', due: '2026-12-10' },
    { title: 'Build the page', status: 'in_progress', worker: 'Bo', due: '2026-12-12' },
  ],
});

/** The block behind a Proxy that fails on any read of its query. */
const noQuery = (block) => new Proxy(block, { get: (t, k) => (k === 'query' ? assert.fail('the query was read') : t[k]) });

const order = (out, words) => {
  const at = words.map((w) => out.indexOf(w));
  assert.ok(at.every((i) => i >= 0), `${words.filter((_, i) => at[i] < 0).join(', ')} missing from:\n${out}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at, `not in order ${words.join(', ')}:\n${out}`);
};

test('plain text writes a board as three groups in column order, done tasks checked, with owners and due dates', () => {
  const out = toPlainText([noQuery(board())]);
  order(out, ['Open (1)', '- [ ] Write the spec (Ada · due 2026-12-10)', 'In progress (1)', '- [ ] Build the page (Bo · due 2026-12-12)', 'Done (1)', '- [x] Ship the release (Cy)']);
});

test('Markdown writes the groups bold over task-list items', () => {
  const out = toMarkdown([noQuery(board())]);
  order(out, ['**Open** (1)', '- [ ] Write the spec (Ada · due 2026-12-10)', '**In progress** (1)', '- [ ] Build the page', '**Done** (1)', '- [x] Ship the release (Cy)']);
});

test('chat messages use [x] and [ ]', () => {
  const slack = toChatMessages([noQuery(board())], { flavor: 'slack' }).join('\n');
  order(slack, ['Open (1)', '- [ ] Write the spec (Ada · due 2026-12-10)', 'Done (1)', '- [x] Ship the release (Cy)']);
  // Discord escapes the brackets, which it shows as written.
  const discord = toChatMessages([noQuery(board())], { flavor: 'discord' }).join('\n').replace(/\\([[\]\-])/g, '$1');
  order(discord, ['Open (1)', '- [ ] Write the spec', 'Done (1)', '- [x] Ship the release']);
});

test('email writes the groups as checklists, ☑ for done and ☐ for the rest', () => {
  const out = toEmailHtml([noQuery(board())]);
  order(out, ['<strong>Open</strong> (1)', '&#9744; Write the spec (Ada · due 2026-12-10)', '<strong>In progress</strong> (1)', '<strong>Done</strong> (1)', '&#9745; Ship the release (Cy)']);
  assert.ok(!out.includes('<h'), 'a group name is no heading');
});

test('a task list keeps its title and phases, each task a checklist item', () => {
  const list = { type: 'task-list', title: 'Launch', query: {}, snapshot: [{ title: 'Plan', status: 'closed', phase: 'One', worker: 'Ada' }, { title: 'Go <live>', status: 'ready', phase: 'Two', due: '2027-01-04' }] };
  order(toPlainText([noQuery(list)]), ['Launch', 'One · 1/1', '- [x] Plan (done · Ada)', 'Two · 0/1', '- [ ] Go <live> (ready · due 2027-01-04)']);
  order(toEmailHtml([noQuery(list)]), ['<strong>Launch</strong>', '<strong>One</strong> · 1/1', '&#9745; Plan', '&#9744; Go &lt;live&gt; (ready · due 2027-01-04)']);
});

test('an empty snapshot writes "No tasks" in every format', () => {
  for (const type of ['task-board', 'task-list']) {
    const blocks = [noQuery({ type, query: {}, snapshot: [] })];
    for (const out of [toPlainText(blocks), toMarkdown(blocks), toEmailHtml(blocks), toChatMessages(blocks, { flavor: 'slack' }).join('\n')]) assert.match(out, /No tasks/, `${type}: ${out}`);
  }
});
