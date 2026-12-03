// SPDX-License-Identifier: Apache-2.0
// import-formats.js is the one table of input formats: every importer on main has a row; import,
// convert and MCP import take every row they should and the playground every browser-safe one; a .xml
// file goes to Confluence, DocBook or the feed import by its root; a row added here is on all four.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as text from '@portable-doc/text';
import { FORMATS as MCP_FORMATS } from '../mcp/tools/import.js';
import { fileTypeOf } from '../../scripts/playground/file-types.js';
import { importText } from './commands/import.js';
import { usage as convertUsage } from './commands/convert.js';
import { INPUT_FORMATS, inputFormatOf } from './import-formats.js';
import { main } from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-import-formats-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const CONFLUENCE = '<p>Hi</p><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Note.</p></ac:rich-text-body></ac:structured-macro>';
const DOCBOOK = '<?xml version="1.0"?>\n<article xmlns="http://docbook.org/ns/docbook" version="5.0"><title>Guide</title><para>Hi.</para></article>';
const FEED = '<?xml version="1.0"?>\n<rss version="2.0"><channel><title>Log</title></channel></rss>';
const fromText = INPUT_FORMATS.filter((row) => !row.cli);
const named = (row) => [row.read, ...(row.uses ?? [])];
const io = (out) => ({ stdout: (t) => out.push(t), stderr: (t) => out.push(t), readStdin: async () => '', stdinIsTTY: false });

test('every importer @portable-doc/text exports has a row that reads it or names it', () => {
  for (const [name, fn] of Object.entries(text)) {
    if (!/^(?:from|read)[A-Z]/.test(name) || typeof fn !== 'function') continue;
    assert.ok(INPUT_FORMATS.some((row) => named(row).includes(fn) || named(row).includes(name)), `${name} has no row`);
  }
});

test('every importer in packages/cli has a row: its module as the row\'s cli, or its reader in uses', () => {
  for (const file of fs.readdirSync(here).filter((f) => /-import\.js$/.test(f))) {
    const source = fs.readFileSync(path.join(here, file), 'utf8');
    const runs = [...source.matchAll(/export (?:async )?function (run[A-Z]\w*)/g)];
    if (runs.length) assert.ok(INPUT_FORMATS.some((row) => row.cli === file), `${file} has no row`);
    else for (const [, name] of source.matchAll(/export (?:async )?function (read[A-Z]\w*)/g)) assert.ok(INPUT_FORMATS.some((row) => row.uses?.includes(name)), `${name} in ${file} has no row`);
  }
  for (const row of INPUT_FORMATS.filter((r) => r.cli)) assert.ok(fs.existsSync(path.join(here, row.cli)), row.cli);
});

test('each row has its own id, and its first ending names a file of it alone', () => {
  assert.equal(new Set(INPUT_FORMATS.map((row) => row.id)).size, INPUT_FORMATS.length);
  for (const row of INPUT_FORMATS.filter((r) => r.ends.length)) assert.deepEqual(INPUT_FORMATS.filter((r) => r.ends.includes(row.ends[0])), [row], row.id);
  for (const row of INPUT_FORMATS.filter((r) => r.browser)) assert.ok(!row.cli && !row.folder, row.id);
});

test('import reads every row: one read from text by its ending, one Node imports by its module', () => {
  for (const row of fromText) for (const end of row.ends.filter((e) => INPUT_FORMATS.filter((r) => r.ends.includes(e)).length === 1)) assert.equal(inputFormatOf(`a.${end.toUpperCase()}`, '', fromText), row, end);
  const command = fs.readFileSync(path.join(here, 'commands', 'import.js'), 'utf8');
  for (const row of INPUT_FORMATS.filter((r) => r.cli)) assert.ok(command.includes(`from '../${row.cli}'`), `import does not run ${row.cli}`);
});

test('convert takes every row but a folder, MCP import every row read from text, the playground every browser-safe one', () => {
  const from = /\[--from ([\w|-]+)\]/.exec(convertUsage)[1].split('|');
  for (const row of INPUT_FORMATS) assert.equal(from.includes(row.from ?? row.id), !row.folder, row.id);
  assert.deepEqual(Object.keys(MCP_FORMATS), fromText.map((row) => row.id));
  for (const row of fromText) assert.equal(MCP_FORMATS[row.id].ext, row.ends[0]);
  for (const row of INPUT_FORMATS.filter((r) => !r.folder)) {
    for (const end of row.ends) {
      const type = fileTypeOf(`a.${end}`);
      assert.ok(type, `.${end}`);
      if (row.browser) assert.equal(typeof type.read, 'function', `.${end}`);
      else if (INPUT_FORMATS.filter((r) => r.ends.includes(end)).length === 1) assert.ok(type.cli, `.${end}`);
    }
  }
});

test('a .xml file goes to Confluence, DocBook or the feed import by its root, else Markdown', () => {
  assert.equal(inputFormatOf('page.xml', CONFLUENCE).id, 'confluence');
  assert.equal(inputFormatOf('guide.XML', DOCBOOK).id, 'docbook');
  assert.equal(inputFormatOf('log.xml', FEED).id, 'feed');
  assert.equal(inputFormatOf('notes.xml', '# Notes'), undefined);
  assert.equal(importText('guide.xml', DOCBOOK).doc.title, 'Guide');
  assert.equal(importText('notes.xml', '# Notes').doc.blocks[0].type, 'heading');
});

test('convert a .txt note writes the doc import writes', async () => {
  const note = path.join(tmp, 'note.txt');
  fs.writeFileSync(note, 'Notes\n=====\n\nSome words.\n');
  const out = [];
  assert.equal(await main(['convert', note, path.join(tmp, 'note.json')], io(out)), 0, out.join(''));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'note.json'), 'utf8')), importText(note, fs.readFileSync(note, 'utf8')).doc);
});

test('a row added to the table is read by import, convert, MCP import and the playground with no other edit', async () => {
  const dummy = { id: 'dummy', name: 'Dummy note', ends: ['dummy'], browser: true, read: (t) => ({ doc: { blocks: [{ type: 'paragraph', text: t.trim() }] }, notices: [] }) };
  INPUT_FORMATS.push(dummy);
  try {
    const file = path.join(tmp, 'a.dummy');
    fs.writeFileSync(file, 'hello\n');
    const want = { blocks: [{ type: 'paragraph', text: 'hello' }] };
    const out = [];
    assert.equal(await main(['import', file, '-o', path.join(tmp, 'a.json')], io(out)), 0, out.join(''));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'a.json'), 'utf8')), want);
    // A fresh copy of each surface module, made with the row in the table.
    const convert = await import('./commands/convert.js?dummy');
    assert.equal(await convert.run([file, path.join(tmp, 'b.json')], io(out)), 0, out.join(''));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'b.json'), 'utf8')), want);
    const mcp = await import('../mcp/tools/import.js?dummy');
    assert.deepEqual(mcp.handler({ text: 'hello\n', format: 'dummy' }).structuredContent.doc, want);
    const playground = await import('../../scripts/playground/file-types.js?dummy');
    assert.ok(playground.ACCEPT.split(',').includes('.dummy'));
    assert.deepEqual(JSON.parse(playground.fileTypeOf('a.dummy').read('hello\n', 'a.dummy').text), want);
  } finally {
    INPUT_FORMATS.splice(INPUT_FORMATS.indexOf(dummy), 1);
  }
});
