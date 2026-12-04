// SPDX-License-Identifier: Apache-2.0
// tasks --ics: the open checklist items with a due date as an iCalendar file (RFC 5545), deterministic
// across runs, escaped and folded, with --owner, --all, --base-url and -o.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-tasks-ics-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['tasks', ...args], io);
  return r;
}

const LONG = 'Order rope, buoys; and a chain\\anchor for the harbour crane, the north pier and the south slipway';
const checklist = (items, id) => ({ type: 'list', ...(id ? { id } : {}), ordered: false, task: true, items });
const folder = path.join(tmp, 'meetings');
fs.mkdirSync(path.join(folder, 'week'), { recursive: true });
const write = (name, doc) => {
  const file = path.join(folder, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  // A fixed file time: outside git, DTSTAMP is the newest doc's file time, never the clock.
  fs.utimesSync(file, new Date('2026-12-01T09:30:00Z'), new Date('2026-12-01T09:30:00Z'));
};
write('monday.json', {
  title: 'Monday',
  meta: { tags: ['ops', 'harbour, north'] },
  blocks: [
    { type: 'heading', level: 2, text: 'Actions' },
    checklist([
      { id: 'draft', checked: false, text: '@ana send the draft due:2026-12-10' },
      { checked: false, text: `${LONG} due:2026-12-11` },
      { checked: false, text: 'Book the room' },
      { checked: true, text: 'File the notes due:2026-11-20' },
    ]),
  ],
});
write('week/plan.json', { title: 'Plan', blocks: [checklist([{ checked: false, text: 'Paint the pier due:2026-12-12 @bo' }])] });

/** The calendar's lines, after a check of RFC 5545's shape: CRLF ends, 75 octets at most, folds start with a space. */
function lines(ics) {
  assert.ok(ics.endsWith('\r\n'), 'the calendar ends with CRLF');
  const raw = ics.slice(0, -2).split('\r\n');
  for (const l of raw) {
    assert.ok(Buffer.byteLength(l) <= 75, `a line over 75 octets: ${l}`);
    assert.ok(!/[\r\n]/.test(l), 'a bare CR or LF inside a line');
  }
  const out = [];
  for (const l of raw) if (l.startsWith(' ')) out[out.length - 1] += l.slice(1);
  else out.push(l);
  for (const l of out) assert.match(l, /^[A-Z][A-Z0-9-]*(;[A-Z-]+=[^:;]+)*:/, `not a content line: ${l}`);
  assert.equal(out[0], 'BEGIN:VCALENDAR');
  assert.equal(out.at(-1), 'END:VCALENDAR');
  assert.equal(out.filter((l) => l.startsWith('BEGIN:')).length, out.filter((l) => l.startsWith('END:')).length);
  return out;
}
const todos = (out) => out.filter((l) => l === 'BEGIN:VTODO').length;
const props = (out, name) => out.filter((l) => l.startsWith(`${name}:`) || l.startsWith(`${name};`));

test('--ics gives one VTODO per open item with a due date, escaped and folded, the same on each run', async () => {
  const r = await call([folder, '--ics']);
  assert.equal(r.status, 0, r.stderr);
  const out = lines(r.stdout);
  assert.equal(todos(out), 3);
  assert.deepEqual(props(out, 'SUMMARY'), [
    'SUMMARY:@ana send the draft due:2026-12-10',
    `SUMMARY:${LONG.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,')} due:2026-12-11`,
    'SUMMARY:Paint the pier due:2026-12-12 @bo',
  ]);
  assert.ok(r.stdout.includes('\r\n '), 'the long summary is folded');
  assert.deepEqual(props(out, 'DUE'), ['DUE;VALUE=DATE:20261210', 'DUE;VALUE=DATE:20261211', 'DUE;VALUE=DATE:20261212']);
  assert.deepEqual(props(out, 'DESCRIPTION'), ['DESCRIPTION:Monday\\nunder Actions', 'DESCRIPTION:Monday\\nunder Actions', 'DESCRIPTION:Plan']);
  assert.deepEqual(props(out, 'CATEGORIES'), ['CATEGORIES:ops,harbour\\, north', 'CATEGORIES:ops,harbour\\, north']);
  assert.deepEqual(props(out, 'X-OWNER'), ['X-OWNER:ana', 'X-OWNER:bo']);
  assert.deepEqual(props(out, 'DTSTAMP'), Array(3).fill('DTSTAMP:20261201T093000Z'));
  assert.deepEqual(props(out, 'URL'), []);
  const uids = props(out, 'UID');
  assert.equal(new Set(uids).size, 3);
  for (const uid of uids) assert.match(uid, /^UID:[0-9a-f]{32}@portable-doc$/);
  assert.equal((await call([folder, '--ics'])).stdout, r.stdout, 'a second run gives the same calendar');
});

test('--owner keeps one owner, --all adds the undated open items, --base-url adds each page', async () => {
  const ana = lines((await call([folder, '--ics', '--owner', 'ana'])).stdout);
  assert.equal(todos(ana), 1);
  assert.deepEqual(props(ana, 'X-OWNER'), ['X-OWNER:ana']);
  const all = lines((await call([folder, '--ics', '--all'])).stdout);
  assert.equal(todos(all), 4, 'the undated item joins; the done one stays out');
  assert.ok(props(all, 'SUMMARY').includes('SUMMARY:Book the room'));
  assert.equal(props(all, 'DUE').length, 3);
  const urls = lines((await call([folder, '--ics', '--base-url', 'https://example.org/docs'])).stdout);
  assert.deepEqual(props(urls, 'URL'), ['URL:https://example.org/docs/monday.html', 'URL:https://example.org/docs/monday.html', 'URL:https://example.org/docs/week/plan.html']);
});

test('a UID keeps to the item id when items move, -o writes the file, and wrong pairs are usage errors', async () => {
  const shift = path.join(tmp, 'shift');
  fs.mkdirSync(shift);
  const items = [{ id: 'draft', checked: false, text: 'Send the draft due:2026-12-10' }, { checked: false, text: 'Call the pilot due:2026-12-11' }];
  fs.writeFileSync(path.join(shift, 'a.json'), JSON.stringify({ blocks: [checklist(items)] }));
  const [draft, call1] = props(lines((await call([shift, '--ics'])).stdout), 'UID');
  fs.writeFileSync(path.join(shift, 'a.json'), JSON.stringify({ blocks: [checklist([{ checked: false, text: 'New first due:2026-12-09' }, ...items])] }));
  const moved = props(lines((await call([shift, '--ics'])).stdout), 'UID');
  assert.equal(moved[1], draft, 'the item with an id keeps its UID');
  assert.notEqual(moved[2], call1, 'an item with no id is keyed by its path, which moved');

  const out = path.join(tmp, 'cal', 'tasks.ics');
  const r = await call([folder, '--ics', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `${out}: 3 tasks\n`);
  assert.equal(fs.readFileSync(out, 'utf8'), (await call([folder, '--ics'])).stdout);

  for (const args of [['--ics', '--json'], ['--ics', '--markdown'], ['--ics', '--by', 'owner'], ['-o', out], ['--base-url', 'https://example.org'], ['--ics', '--base-url', 'ftp://x']]) {
    assert.equal((await call([folder, ...args])).status, 2, args.join(' '));
  }
});
