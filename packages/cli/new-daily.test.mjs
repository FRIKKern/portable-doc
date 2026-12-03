// SPDX-License-Identifier: Apache-2.0
// portable-doc new --daily writes <journal>/YYYY-MM-DD.json from the daily template, linking the latest earlier
// note and carrying its open checklist items under Tasks; a note that exists is left as it is and its path
// printed; --no-carry copies nothing. Synthetic notes in a temporary folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';
import { tasks } from './commands/tasks.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value) => [{ type: 'text', value }];
const YESTERDAY = {
  title: '2026-12-02',
  blocks: [
    { type: 'heading', level: 1, content: text('2026-12-02') },
    { type: 'heading', level: 2, content: text('Tasks') },
    { type: 'list', ordered: false, task: true, items: [{ checked: false, content: text('Send the release notes') }, { checked: true, content: text('Book the room') }] },
  ],
};

/** A git-rooted temporary folder holding `files` (name → JSON value), as the working folder. */
async function inFolder(files, body) {
  const home = process.cwd();
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-daily-')));
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    for (const [name, value] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
    }
    process.chdir(dir);
    await body(dir);
  } finally {
    process.chdir(home);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const hrefs = (doc) => JSON.stringify(doc).match(/"href":"[^"]*"/g) ?? [];
const headingAt = (doc, words) => doc.blocks.findIndex((b) => b.type === 'heading' && b.content?.[0]?.value === words);

test('new --daily --date 2026-12-03 links 2026-12-02.json and carries its open item under Tasks, not its done one', async () => {
  await inFolder({ 'journal/2026-12-02.json': YESTERDAY }, async () => {
    const r = await call(['new', '--daily', '--dir', 'journal', '--date', '2026-12-03']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${path.join('journal', '2026-12-03.json')}\n`);
    const doc = read('journal/2026-12-03.json');
    assert.equal(validate(doc).ok, true);
    assert.equal(doc.title, '2026-12-03');
    assert.deepEqual(hrefs(doc), ['"href":"./2026-12-02.json"', '"href":"./2026-12-02.json"']);
    assert.ok(headingAt(doc, 'Notes') > 0, 'the built-in template has a Notes heading');
    const items = tasks(doc.blocks);
    assert.deepEqual(items.map((t) => [t.text, t.checked, t.under]), [
      ['Send the release notes', false, 'Tasks'],
      ['Write today\'s first task.', false, 'Tasks'],
    ]);
    const carried = doc.blocks[headingAt(doc, 'Tasks') + 1];
    assert.match(JSON.stringify(carried), /Carried from /);
  });
});

test('new --daily again for the same day leaves the note as it is and prints its path', async () => {
  await inFolder({ 'journal/2026-12-02.json': YESTERDAY }, async () => {
    assert.equal((await call(['new', '--daily', '--dir', 'journal', '--date', '2026-12-03'])).status, 0);
    const first = fs.readFileSync('journal/2026-12-03.json', 'utf8');
    fs.writeFileSync('journal/2026-12-02.json', JSON.stringify({ ...YESTERDAY, title: 'Changed' }));
    const again = await call(['new', '--daily', '--dir', 'journal', '--date', '2026-12-03', '--title', 'Other']);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(again.stdout, `${path.join('journal', '2026-12-03.json')}\n`);
    assert.equal(fs.readFileSync('journal/2026-12-03.json', 'utf8'), first);
    assert.match((await call(['new', '--daily', '--dir', 'journal', '--date', '2026-12-03', '--force'])).stderr, /never overwrites/);
  });
});

test('new --daily --no-carry links the previous note and copies none of its items', async () => {
  await inFolder({ 'journal/2026-12-02.json': YESTERDAY }, async () => {
    const r = await call(['new', '--daily', '--dir', 'journal', '--date', '2026-12-03', '--no-carry']);
    assert.equal(r.status, 0, r.stderr);
    const doc = read('journal/2026-12-03.json');
    assert.deepEqual(hrefs(doc), ['"href":"./2026-12-02.json"']);
    assert.deepEqual(tasks(doc.blocks).map((t) => t.text), ['Write today\'s first task.']);
  });
});

test('new --daily takes the folder from portable-doc.json\'s journal, daily.json from its templates and a --title format; the latest earlier note wins', async () => {
  const daily = { title: '{{title}}', blocks: [{ type: 'heading', level: 1, content: text('{{title}}') }, { type: 'paragraph', content: text('Stand-up for {{date}}.') }] };
  const files = { 'portable-doc.json': { journal: 'log', templates: 'templates' }, 'templates/daily.json': daily, 'log/2026-11-30.json': YESTERDAY, 'log/2026-12-01.json': YESTERDAY, 'log/2026-12-09.json': YESTERDAY, 'log/notes.json': YESTERDAY };
  await inFolder(files, async () => {
    const r = await call(['new', '--daily', '--date', '2026-12-03', '--title', '{{weekday}} {{date}}']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${path.join('log', '2026-12-03.json')}\n`);
    const doc = read('log/2026-12-03.json');
    assert.equal(doc.title, 'Thursday 2026-12-03');
    assert.equal(doc.blocks[1].content.at(-1).marks[0].href, './2026-12-01.json');
    assert.match(JSON.stringify(doc), /Stand-up for 2026-12-03\./);
    assert.ok(headingAt(doc, 'Tasks') > 0, 'a template with no Tasks heading gets one for the carried items');
    assert.deepEqual(tasks(doc.blocks).map((t) => t.text), ['Send the release notes']);
  });
});

test('new --daily refuses a bad --date, other modes, and --date, --dir or --no-carry without it', async () => {
  await inFolder({}, async () => {
    for (const [args, want] of [
      [['--daily', '--date', '2026-02-30'], /--date takes a day as YYYY-MM-DD/],
      [['--daily', '--template', 'meeting'], /--daily takes only/],
      [['--daily', 'today.json'], /--daily takes only/],
      [['--no-carry'], /--no-carry is for --daily/],
      [['--dir', 'journal'], /--dir is for --daily/],
    ]) {
      const r = await call(['new', ...args]);
      assert.equal(r.status, 2, args.join(' '));
      assert.match(r.stderr, want);
    }
    assert.equal(fs.existsSync('journal'), false);
  });
});
