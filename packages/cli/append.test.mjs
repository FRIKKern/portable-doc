// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-append-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args, stdin = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => stdin, stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Synthetic: a meeting doc with ids, an Actions section between two others.
const DOC = {
  title: 'Standup',
  blocks: [
    { type: 'heading', level: 1, id: 'standup', text: 'Standup' },
    { type: 'heading', level: 2, id: 'actions', text: 'Actions' },
    { type: 'paragraph', id: 'old', text: 'Book the room.' },
    { type: 'heading', level: 2, id: 'notes', text: 'Notes' },
    { type: 'paragraph', id: 'p', text: 'All well.' },
  ],
};
let n = 0;
const docFile = (doc = DOC) => {
  const file = path.join(tmp, `doc-${n++}.json`);
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
  return file;
};
const LIST = '- Check the moorings\n- Paint the hull\n';

test('a Markdown list from stdin under ## Actions goes at the end of that section, with an id, and validates', async () => {
  const file = docFile();
  const r = await call(['append', file, '--under', 'Actions'], LIST);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.blocks.map((b) => b.id), ['standup', 'actions', 'old', 'list-1', 'notes', 'p']);
  assert.equal(out.blocks[3].type, 'list');
  assert.equal(out.title, 'Standup');
  assert.equal(validate(out).ok, true);
  assert.match(r.stderr, /new block id "?list-1"?/);
});

test('--position start puts the blocks first in the section, just after its heading; #anchor and id name it too', async () => {
  for (const key of ['#actions', 'actions']) {
    const r = await call(['append', docFile(), '--under', key, '--position', 'start'], LIST);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).blocks.map((b) => b.id), ['standup', 'actions', 'list-1', 'old', 'notes', 'p']);
  }
});

test('with no --under the blocks go at the end of the doc', async () => {
  const r = await call(['append', docFile(), '--json'], 'One more line.\n');
  assert.equal(r.status, 0, r.stderr);
  const { ok, doc, added, notices } = JSON.parse(r.stdout);
  assert.equal(ok, true);
  assert.deepEqual(added, [{ path: '/blocks/5', type: 'paragraph', id: 'paragraph-1' }]);
  assert.deepEqual(notices, []);
  assert.equal(doc.blocks.at(-1).id, 'paragraph-1');
});

test('an HTML snippet with a table appends as a table, from a file by its ending or by --format html', async () => {
  const html = path.join(tmp, 'report.html');
  fs.writeFileSync(html, '<table><tr><th>Boat</th><th>Berth</th></tr><tr><td>Tern</td><td>4</td></tr></table>');
  const copy = path.join(tmp, 'report.txt');
  fs.copyFileSync(html, copy);
  for (const args of [['--from', html], ['--from', copy, '--format', 'html']]) {
    const r = await call(['append', docFile(), ...args, '--under', 'notes']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.blocks.at(-1).type, 'table');
    assert.equal(validate(out).ok, true);
  }
});

test('a new id the doc already has gets -2; a doc without ids gets none', async () => {
  const r = await call(['append', docFile(), '--json'], '## Notes {#notes}\n\nMore.\n');
  assert.equal(r.status, 0, r.stderr);
  const { doc } = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks.slice(5).map((b) => b.id), ['notes-2', 'paragraph-1']);
  assert.match(r.stderr, /"?notes"? renamed "?notes-2"?/);
  const bare = docFile({ blocks: [{ type: 'heading', level: 2, text: 'Actions' }] });
  const plain = JSON.parse((await call(['append', bare, '--under', 'Actions'], LIST)).stdout);
  assert.equal(Object.hasOwn(plain.blocks[1], 'id'), false);
});

test('an unknown heading exits 2 naming the closest, and writes nothing', async () => {
  const file = docFile();
  const before = fs.readFileSync(file, 'utf8');
  const r = await call(['append', file, '--under', 'Actons', '--write'], LIST);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no heading "?Actons"?; did you mean "?#?actions"?\?/i);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('without --write the file is unchanged; --write rewrites it; -o writes elsewhere', async () => {
  const file = docFile();
  const before = fs.readFileSync(file, 'utf8');
  assert.equal((await call(['append', file], LIST)).status, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  const to = path.join(tmp, 'out.json');
  assert.equal((await call(['append', file, '-o', to], LIST)).status, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.equal(JSON.parse(fs.readFileSync(to, 'utf8')).blocks.length, 6);
  const w = await call(['append', file, '--write'], LIST);
  assert.equal(w.status, 0, w.stderr);
  assert.match(w.stderr, /appended 1 block/);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).blocks.at(-1).type, 'list');
});

test('image addresses are kept as written, and bad flags are usage errors', async () => {
  const r = await call(['append', docFile()], '![Chart](https://example.com/chart.png)\n');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /https:\/\/example\.com\/chart\.png/);
  for (const args of [['--format', 'docx'], ['--position', 'middle'], ['--write', '-o', 'x.json']]) assert.equal((await call(['append', docFile(), ...args], LIST)).status, 2, args.join(' '));
  assert.equal((await call(['append', '-'], LIST)).status, 2);
});
