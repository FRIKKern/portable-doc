// SPDX-License-Identifier: Apache-2.0
// tasks --ics writes the open checklist items with a due date as an iCalendar file: one VTODO each,
// escaped and folded, the same bytes on a second run, --owner and --base-url, held to RFC 5545 lines.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { fold, icsEscape } from './tasks-ics.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-tasks-ics-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['tasks', ...args], io);
  return r;
}

const LONG = '@ana send the agenda to the whole harbour team before the meeting, with the tide tables for Tromsø attached due:2026-12-11';
const docs = path.join(tmp, 'docs');
fs.mkdirSync(docs);
const doc = {
  title: 'Standup',
  meta: { tags: ['ops', 'q4, close'] },
  blocks: [
    { type: 'heading', level: 1, text: 'Standup' },
    { type: 'heading', level: 2, text: 'Actions' },
    {
      type: 'list',
      task: true,
      items: [
        { id: 'room', checked: false, text: 'Book the room; bring a laptop, a charger and the \\ adapter due:2026-12-10' },
        { checked: false, text: LONG },
        { checked: false, text: 'Order the cake due:2026-12-12 @bo' },
        { checked: true, text: 'Write the notes due:2026-12-01' },
        { checked: false, text: 'Find a date for the party' },
      ],
    },
  ],
};
const file = path.join(docs, 'standup.json');
fs.writeFileSync(file, JSON.stringify(doc));
// Outside git, DTSTAMP is the doc's file time; pin it.
const when = new Date('2026-11-20T15:00:00Z');
fs.utimesSync(file, when, when);

/** The content lines of an iCalendar text after RFC 5545 line checks: CRLF ends, at most 75 octets, folds unfolded. */
function contentLines(text) {
  assert.ok(text.endsWith('\r\n'), 'ends in CRLF');
  const raw = text.slice(0, -2).split('\r\n');
  for (const line of raw) {
    assert.ok(!/[\r\n]/.test(line), `a bare CR or LF in ${JSON.stringify(line)}`);
    assert.ok(Buffer.byteLength(line) <= 75, `over 75 octets: ${JSON.stringify(line)}`);
  }
  const out = [];
  for (const line of raw) if (line.startsWith(' ')) out[out.length - 1] += line.slice(1);
  else out.push(line);
  // name *(";" param) ":" value; names are letters, digits and -.
  for (const line of out) assert.match(line, /^[A-Za-z0-9-]+(?:;[A-Za-z0-9-]+=[^;:]*)*:/, `not a content line: ${JSON.stringify(line)}`);
  const open = [];
  for (const line of out) {
    if (line.startsWith('BEGIN:')) open.push(line.slice(6));
    if (line.startsWith('END:')) assert.equal(open.pop(), line.slice(4), 'BEGIN and END pair up');
  }
  assert.deepEqual(open, []);
  return out;
}

/** Each VTODO's properties, as { NAME: value } (a name with parameters keyed as written before the colon). */
function todos(text) {
  const out = [];
  let at = null;
  for (const line of contentLines(text)) {
    if (line === 'BEGIN:VTODO') at = {};
    else if (line === 'END:VTODO') out.push(at), (at = null);
    else if (at) at[line.slice(0, line.indexOf(':'))] = line.slice(line.indexOf(':') + 1);
  }
  return out;
}

test('three open items with due dates give three VTODOs; the checked one and the undated one stay out', async () => {
  const r = await call([docs, '--ics']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:/);
  const all = todos(r.stdout);
  assert.equal(all.length, 3);
  assert.deepEqual(all.map((t) => t['DUE;VALUE=DATE']), ['20261210', '20261211', '20261212']);
  for (const t of all) {
    assert.equal(t.DTSTAMP, '20261120T000000Z');
    assert.equal(t.DESCRIPTION, 'Standup\\, under Actions');
    assert.equal(t.CATEGORIES, 'ops,q4\\, close');
    assert.equal(t.URL, undefined);
    assert.match(t.UID, /^[0-9a-f]{32}@portable-doc$/);
  }
  assert.equal(new Set(all.map((t) => t.UID)).size, 3);
  assert.equal(all[0].SUMMARY, 'Book the room\\; bring a laptop\\, a charger and the \\\\ adapter due:2026-12-10');
  assert.equal(all[1].SUMMARY, icsEscape(LONG));
  assert.equal(all[1]['X-OWNER'], 'ana');
  assert.equal(all[2]['X-OWNER'], 'bo');
  assert.equal(all[0]['X-OWNER'], undefined);
  // The long summary folds, and no fold splits the two octets of ø.
  assert.ok(r.stdout.includes('\r\n '), 'a long line is folded');
  assert.ok(r.stdout.includes('ø'));
});

test('two runs write the same file: stable UIDs and DTSTAMP, never the clock', async () => {
  const out = path.join(tmp, 'tasks.ics');
  const first = await call([docs, '--ics', '-o', out]);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stderr, /: 3 to-dos\n$/);
  const bytes = fs.readFileSync(out);
  const second = await call(['--ics', `${docs}${path.sep}`, '--output', out]);
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(fs.readFileSync(out), bytes);
  assert.equal((await call([docs, '--ics'])).stdout, bytes.toString('utf8'));
});

test('an item keeps its UID when items before it move, by its id', async () => {
  const before = todos((await call([file, '--ics'])).stdout)[0].UID;
  const moved = path.join(tmp, 'moved');
  fs.mkdirSync(moved);
  const copy = path.join(moved, 'standup.json');
  fs.writeFileSync(copy, JSON.stringify(doc));
  const shifted = { ...doc, blocks: [{ type: 'paragraph', text: 'New first block.' }, ...doc.blocks] };
  const a = todos((await call([copy, '--ics'])).stdout)[0].UID;
  fs.writeFileSync(copy, JSON.stringify(shifted));
  assert.equal(todos((await call([copy, '--ics'])).stdout)[0].UID, a, 'same doc path and item id, same UID');
  assert.notEqual(a, before, 'another doc path, another UID');
});

test('--owner keeps one owner, --all adds the open undated items with no DUE', async () => {
  const ana = todos((await call([docs, '--ics', '--owner', '@Ana'])).stdout);
  assert.deepEqual(ana.map((t) => t['X-OWNER']), ['ana']);
  const all = todos((await call([docs, '--ics', '--all'])).stdout);
  assert.equal(all.length, 4);
  assert.equal(all[3].SUMMARY, 'Find a date for the party');
  assert.equal(all[3]['DUE;VALUE=DATE'], undefined);
});

test('--base-url gives each item its page address; a bad one, and -o or --json misused, are usage errors', async () => {
  const withUrl = todos((await call([docs, '--ics', '--base-url', 'https://example.org/notes'])).stdout);
  assert.deepEqual([...new Set(withUrl.map((t) => t.URL))], ['https://example.org/notes/standup.html']);
  for (const [args, said] of [
    [[docs, '--ics', '--base-url', 'ftp://example.org/'], /--base-url must be an http or https address/],
    [[docs, '-o', path.join(tmp, 'x.ics')], /-o goes with --ics/],
    [[docs, '--base-url', 'https://example.org/'], /--base-url goes with --ics/],
    [[docs, '--ics', '--json'], /--ics and --json do not go together/],
  ]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, said);
  }
  assert.ok(!fs.existsSync(path.join(tmp, 'x.ics')));
});

test('fold keeps lines at 75 octets and never splits a character; escape covers the four TEXT specials', () => {
  const line = `SUMMARY:${'ø'.repeat(80)}`;
  const parts = fold(line).split('\r\n');
  for (const p of parts) assert.ok(Buffer.byteLength(p) <= 75);
  assert.equal(parts.map((p, i) => (i ? p.slice(1) : p)).join(''), line);
  assert.equal(icsEscape('a\\b;c,d\ne'), 'a\\\\b\\;c\\,d\\ne');
});
