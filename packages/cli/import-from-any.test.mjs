// SPDX-License-Identifier: Apache-2.0
// import --from <format> with one file: any file row of the table (import-formats.js) reads the file
// whatever its ending, by that row's reader alone, so a file that is not that format fails as the
// reader says; folder rows take folders; an unknown id is a usage error listing the ids.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fromDocBook } from '@portable-doc/text';
import { usage } from './commands/import.js';
import { INPUT_FORMATS } from './import-formats.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-from-any-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (name, text) => {
  const file = path.join(tmp, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const imported = (args) => {
  const r = run(['import', ...args]);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const FILE_IDS = INPUT_FORMATS.filter((row) => !row.folder).map((row) => row.id);

const ADOC = '= Harbour Guide\n\n== Tides\n\nTides turn *twice* a day.\n\n* Fuel\n* Dock\n';
const NOTE = '# Notes\n\nThe fox **jumps**.\n\n- one\n- two\n';

test('an AsciiDoc page saved as page.txt imports with --from asciidoc to the doc a .adoc gives', () => {
  const want = imported([put('page.adoc', ADOC)]);
  const txt = put('page.txt', ADOC);
  assert.deepEqual(imported([txt, '--from', 'asciidoc']), want);
  assert.notDeepEqual(imported([txt]), want, 'without --from, a .txt is a plain text note');
});

test('a Markdown file named notes.text imports with --from markdown as notes.md does', () => {
  assert.deepEqual(imported([put('notes.text', NOTE), '--from', 'markdown']), imported([put('notes.md', NOTE)]));
});

test('--from docbook on a Markdown file fails with the reader\'s message and exit 2', () => {
  const failure = fromDocBook(NOTE).failure;
  assert.ok(failure, 'DocBook\'s reader refuses a Markdown note');
  const r = run(['import', put('docbook/notes.md', NOTE), '--from', 'docbook']);
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes(failure.message), r.stderr);
});

test('--from nosuch is a usage error listing every id', () => {
  const r = run(['import', put('nosuch/notes.md', NOTE), '--from', 'nosuch']);
  assert.equal(r.status, 2);
  for (const { id } of INPUT_FORMATS) assert.ok(r.stderr.includes(id), `${id} in: ${r.stderr}`);
});

test('each folder --from id reaches the output folder check, an unknown id fails first', () => {
  const folder = path.join(tmp, 'empty');
  fs.mkdirSync(folder);
  for (const { id, folder: isFolder } of INPUT_FORMATS) {
    if (!isFolder) continue;
    const r = run(['import', folder, '--from', id]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /needs -o naming a folder/, id);
  }
  const unknown = run(['import', folder, '--from', 'nosuch']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /--from takes .*not "nosuch"/);
});

test('a file id with a folder, and a folder id with a file, are usage errors; --from github-wiki on a folder still works', () => {
  const wiki = path.join(tmp, 'wiki');
  put('wiki/Home.md', 'Read [[alpha]].\n');
  put('wiki/Alpha.md', 'See [[Home]].\n');
  assert.equal(run(['import', wiki, '-o', path.join(tmp, 'wiki-md'), '--from', 'markdown']).status, 2);
  assert.equal(run(['import', path.join(wiki, 'Home.md'), '--from', 'github-wiki']).status, 2);
  const out = path.join(tmp, 'wiki-out');
  const r = run(['import', wiki, '-o', out, '--from', 'github-wiki']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(out, 'Home.json')) && fs.existsSync(path.join(out, 'Alpha.json')));
});

test('the usage lists every file row id under --from <format>', () => {
  const part = usage.slice(usage.indexOf('  --from <format>'), usage.indexOf('  --from <folder-format>'));
  const listed = part.slice(part.indexOf('the formats:') + 'the formats:'.length).split(/[\s,]+/).filter(Boolean);
  assert.deepEqual(listed, FILE_IDS);
});

test('--from notion reads CSV even when the folder looks like a wiki', () => {
  const folder = path.join(tmp, 'mixed');
  put('mixed/Home.md', NOTE);
  put('mixed/_Sidebar.md', NOTE);
  put('mixed/Tasks.csv', 'Name,Status\nWrite,Done\n');
  const out = path.join(tmp, 'mixed-out');
  const r = run(['import', folder, '--from', 'notion', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(out, 'Tasks.json')));
});

test('the usage lists every folder row under --from <folder-format>', () => {
  const part = usage.slice(usage.indexOf('  --from <folder-format>'), usage.indexOf('  --from github-wiki'));
  const listed = part.slice(part.indexOf(':') + 1).split(/[\s,]+/).filter(Boolean);
  assert.deepEqual(listed, INPUT_FORMATS.filter((row) => row.folder).map((row) => row.id));
});
