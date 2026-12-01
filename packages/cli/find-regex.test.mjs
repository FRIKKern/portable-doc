import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const harbour = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour notes' },
    { type: 'callout', title: 'Open', slots: { body: [{ type: 'paragraph', text: 'TODO: fix the fuel dock hours.' }] } },
  ],
};
const visits = { blocks: [{ type: 'paragraph', text: 'For a berth, call 555-0100 before noon.' }] };

test('find --regex lists the innermost block whose text matches the pattern', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'find-regex-'));
  fs.writeFileSync(path.join(dir, 'harbour.json'), JSON.stringify(harbour));
  fs.writeFileSync(path.join(dir, 'visits.json'), JSON.stringify(visits));

  const todo = await call(['find', '--regex', 'TODO|FIXME', dir]);
  assert.equal(todo.status, 0, todo.stderr);
  assert.equal(todo.stdout, `${path.join(dir, 'harbour.json')}  /blocks/1/slots/body/0  paragraph  TODO: fix the fuel dock hours.  (under Harbour notes)\n`);

  const phone = await call(['find', '--json', '--regex', '\\d{3}-\\d{4}', dir]);
  assert.equal(phone.status, 0, phone.stderr);
  const rows = JSON.parse(phone.stdout);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].file, rows[0].path, rows[0].type], [path.join(dir, 'visits.json'), '/blocks/0', 'paragraph']);
  assert.match(rows[0].snippet, /555-0100/);

  const lower = await call(['find', '--regex', 'todo', '--type', 'heading', dir]);
  assert.equal(lower.status, 1);
  assert.equal(lower.stdout, '');

  fs.rmSync(dir, { recursive: true });
});

test('find --regex refuses a pattern that does not compile or that matches empty text', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'find-regex-'));
  fs.writeFileSync(path.join(dir, 'visits.json'), JSON.stringify(visits));
  let engine;
  try {
    new RegExp('(', 'iu');
  } catch (error) {
    engine = error.message;
  }

  const bad = await call(['find', '--regex', '(', dir]);
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, '');
  assert.ok(bad.stderr.includes(engine), bad.stderr);

  const empty = await call(['find', '--regex', 'x*', dir]);
  assert.equal(empty.status, 2);
  assert.equal(empty.stdout, '');
  assert.match(empty.stderr, /matches empty text/);

  fs.rmSync(dir, { recursive: true });
});
