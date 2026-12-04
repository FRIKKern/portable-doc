// SPDX-License-Identifier: Apache-2.0
// tasks --ics: one VTODO per open item with a due date, RFC 5545 lines (escaped, folded at 75 octets,
// CRLF), the same bytes on every run, --owner, --all, --base-url and -o.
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

const LONG = 'Write the harbour plan; ask about cranes, ropes and the C:\\docs share before the vote — ærlig talt, før fristen';
const checklist = (items) => ({ type: 'list', ordered: false, task: true, items });
const folder = path.join(tmp, 'notes');
fs.mkdirSync(folder);
fs.writeFileSync(
  path.join(folder, 'monday.json'),
  JSON.stringify({
    title: 'Monday',
    meta: { tags: ['harbour', 'ops, west'] },
    blocks: [
      { type: 'heading', level: 2, text: 'Actions' },
      checklist([
        { id: 'draft', checked: false, text: '@ana send the draft due:2026-12-10' },
        { checked: false, text: `${LONG} due:2026-12-11` },
        { checked: false, text: 'Book the room due:2026-12-12' },
        { checked: true, text: 'File the notes due:2026-12-01' },
        { checked: false, text: 'Someday tidy the shed' },
      ]),
    ],
  }),
);
// Not in git, so the stamp is the newest doc's file time.
fs.utimesSync(path.join(folder, 'monday.json'), new Date('2026-11-20T10:00:00Z'), new Date('2026-11-20T10:00:00Z'));

/** The calendar's content lines, unfolded, after checking it line by line as RFC 5545 asks. */
function contentLines(text) {
  assert.ok(text.endsWith('\r\n'), 'ends with CRLF');
  const raw = text.slice(0, -2).split('\r\n');
  for (const line of raw) {
    assert.ok(!/[\r\n]/.test(line), `a bare CR or LF in ${JSON.stringify(line)}`);
    assert.ok(Buffer.byteLength(line) <= 75, `over 75 octets: ${JSON.stringify(line)}`);
  }
  const lines = text.slice(0, -2).replace(/\r\n[ \t]/g, '').split('\r\n');
  for (const line of lines) assert.match(line, /^[A-Z][A-Z0-9-]*(?:;[A-Z-]+=[^:;]+)*:/, `not a content line: ${line}`);
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.equal(lines.at(-1), 'END:VCALENDAR');
  assert.ok(lines.includes('VERSION:2.0') && lines.some((l) => l.startsWith('PRODID:')));
  const open = lines.filter((l) => l === 'BEGIN:VTODO').length;
  assert.equal(lines.filter((l) => l === 'END:VTODO').length, open);
  return lines;
}

/** Each VTODO as a map of its property lines (name with params, value). */
const todos = (lines) =>
  lines
    .join('\n')
    .split('BEGIN:VTODO\n')
    .slice(1)
    .map((block) => new Map(block.split('\nEND:VTODO')[0].split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1)])));

test('--ics gives one VTODO per open item with a due date, escaped, folded and the same on every run', async () => {
  const first = await call([folder, '--ics']);
  assert.equal(first.status, 0, first.stderr);
  const lines = contentLines(first.stdout);
  const list = todos(lines);
  assert.deepEqual(list.map((t) => t.get('DUE;VALUE=DATE')), ['20261210', '20261211', '20261212']);
  assert.equal(list[0].get('SUMMARY'), '@ana send the draft due:2026-12-10');
  assert.equal(list[0].get('X-OWNER'), 'ana');
  assert.ok(!list[1].has('X-OWNER') && !list[0].has('URL'));
  assert.equal(list[1].get('SUMMARY'), `${LONG.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,')} due:2026-12-11`);
  assert.ok(first.stdout.includes('\r\n '), 'the long summary is folded');
  assert.equal(list[2].get('DESCRIPTION'), 'Monday\\, under Actions');
  assert.equal(list[2].get('CATEGORIES'), 'harbour,ops\\, west');
  for (const t of list) assert.equal(t.get('DTSTAMP'), '20261120T000000Z');
  const uids = list.map((t) => t.get('UID'));
  assert.equal(new Set(uids).size, 3);
  const second = await call([folder, '--ics']);
  assert.equal(second.stdout, first.stdout, 'two runs give the same bytes');
});

test('--owner keeps one owner, --all adds open items with no due date, --base-url adds each page address', async () => {
  const ana = todos(contentLines((await call([folder, '--ics', '--owner', '@Ana'])).stdout));
  assert.deepEqual(ana.map((t) => t.get('SUMMARY')), ['@ana send the draft due:2026-12-10']);
  const all = todos(contentLines((await call([folder, '--ics', '--all'])).stdout));
  assert.equal(all.length, 4);
  assert.equal(all[3].get('SUMMARY'), 'Someday tidy the shed');
  assert.ok(!all[3].has('DUE;VALUE=DATE'));
  const linked = todos(contentLines((await call([folder, '--ics', '--base-url', 'https://example.org/docs'])).stdout));
  for (const t of linked) assert.equal(t.get('URL'), 'https://example.org/docs/monday.html');
});

test('-o writes the file and names how many tasks; --ics refuses list formats; -o needs --ics', async () => {
  const out = path.join(tmp, 'tasks.ics');
  const r = await call([folder, '--ics', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /3 tasks/);
  assert.equal(fs.readFileSync(out, 'utf8'), (await call([folder, '--ics'])).stdout);
  for (const args of [['--ics', '--json'], ['--ics', '--markdown'], ['-o', out], ['--ics', '--base-url', 'ftp://example.org/']]) {
    const bad = await call([folder, ...args]);
    assert.equal(bad.status, 2, args.join(' '));
  }
});
