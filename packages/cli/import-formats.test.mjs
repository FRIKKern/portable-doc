// SPDX-License-Identifier: Apache-2.0
// Import's one table of input formats (import-formats.js): every importer on main has a row, each of
// the four surfaces that read the table (import, convert, MCP import and the playground) takes every
// row it should, a .xml file goes to a feed, Confluence or DocBook by its root, and a row added to the
// table (a format file) shows up in all four with no other edit.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import * as text from '@portable-doc/text';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileTypeOf, fileTypes } from '../../scripts/playground/file-types.js';
import { FORMATS, formatsOf } from '../mcp/tools/import.js';
import { fromFormats, usage as convertUsage } from './commands/convert.js';
import { importText } from './commands/import.js';
import { formatFiles } from './import-format-files.js';
import { INPUT_FORMATS, TEXT_READS, formatOf } from './import-formats.js';

const here = (file) => new URL(file, import.meta.url);
const FILES = INPUT_FORMATS.filter((row) => !row.folder);
// A text each row with a root rule takes under its own ending (these, else the row's own `sample`); every other row takes any text there.
const ROOTED = { confluence: '<p>Hi</p><ac:structured-macro ac:name="info"/>', zim: 'Content-Type: text/x-zim-wiki\n\n====== Hi ======\n' };
const XML = {
  feed: '<?xml version="1.0"?>\n<rss version="2.0"><channel><title>News</title></channel></rss>\n',
  confluence: ROOTED.confluence,
  docbook: '<article xmlns="http://docbook.org/ns/docbook" version="5.0"><title>Guide</title><para>Run it.</para></article>\n',
};

test('every importer @portable-doc/text exports is read by a row of the table', () => {
  // The rows are the format files (import-format-files.js), and the Markdown and HTML rows read through import-kit.js.
  const source = [...formatFiles(), here('./import-kit.js')].map((file) => fs.readFileSync(file, 'utf8')).join('\n').replace(/^import [^\n]*\n/gm, '');
  // fromMarkdown and fromHtml are the blocks-only forms of readMarkdown and readHtml, which the table reads by.
  const same = { fromMarkdown: 'readMarkdown', fromHtml: 'readHtml' };
  const importers = Object.keys(text).filter((name) => /^(?:from|read)[A-Z]/.test(name) && typeof text[name] === 'function');
  assert.ok(importers.length > 10, importers.join(', '));
  for (const name of importers) assert.match(source, new RegExp(`\\b${same[name] ?? name}\\b`), `${name}: no row reads by it`);
});

test('every importer in packages/cli that runs a file or folder has a row naming its module and functions', async () => {
  const files = fs.readdirSync(here('.')).filter((file) => file.endsWith('-import.js'));
  let runs = 0;
  for (const file of files) {
    for (const [, run] of fs.readFileSync(here(`./${file}`), 'utf8').matchAll(/^export (?:async )?function (run[A-Z]\w*)/gm)) {
      runs += 1;
      assert.ok(INPUT_FORMATS.some((row) => row.module === file && row.run === run), `${file}: ${run} has no row`);
    }
  }
  assert.ok(runs >= 10, `found ${runs} importers`);
  for (const row of INPUT_FORMATS.filter((r) => r.module)) {
    const loaded = await import(`./${row.module}`);
    assert.equal(typeof loaded[row.is], 'function', `${row.id}: ${row.is}`);
    assert.equal(typeof loaded[row.run], 'function', `${row.id}: ${row.run}`);
    if (!row.folder) assert.ok(loaded[row.is](`x.${row.ends[0]}`), `${row.id}: import takes x.${row.ends[0]}`);
  }
});

test('the rows are whole: one id each, a file row has its own first ending (or a root rule; a row with one may share it), a folder row none, and each reads or runs', () => {
  assert.equal(new Set(INPUT_FORMATS.map((row) => row.id)).size, INPUT_FORMATS.length);
  for (const row of INPUT_FORMATS) {
    if (row.folder) assert.deepEqual(row.ends, [], row.id);
    else if (!row.root) assert.ok(FILES.every((other) => other === row || other.root || !other.ends.includes(row.ends[0])), `${row.id}: .${row.ends[0]} is another row's too`);
    if (row.browser) assert.equal(typeof row.read, 'function', row.id);
    assert.ok(row.read || row.module || row.id === 'notion', `${row.id}: neither reads nor runs`);
  }
  assert.deepEqual(TEXT_READS, INPUT_FORMATS.filter((row) => row.read));
});

test('import reads every text row by its endings, convert takes every file row, MCP import every text row', () => {
  for (const row of TEXT_READS) {
    for (const end of row.ends) {
      if (end === 'xml') continue;
      assert.equal(formatOf(`doc.${end}`, ROOTED[row.id] ?? row.sample ?? '', TEXT_READS), row, `import: .${end}`);
    }
  }
  const from = fromFormats();
  const named = /--from ([a-z0-9|-]+)\]/.exec(convertUsage)?.[1].split('|');
  for (const row of FILES) {
    assert.deepEqual(from[row.from ?? row.id], row.ends.map((end) => `.${end}`), `convert: ${row.id}`);
    assert.ok(named.includes(row.from ?? row.id), `convert --help: ${row.id}`);
  }
  assert.deepEqual(Object.keys(FORMATS), TEXT_READS.map((row) => row.id));
  for (const row of TEXT_READS) assert.equal(formatOf(`doc.${FORMATS[row.id].ext}`, ROOTED[row.id] ?? row.sample ?? '', TEXT_READS), row, `MCP: ${row.id}`);
});

test('the playground reads every browser-safe row by each of its endings and names the command for the others', () => {
  for (const row of FILES) {
    for (const end of row.ends) {
      const type = fileTypeOf(`file.${end}`);
      assert.ok(type, `playground: .${end}`);
      if (row.browser) assert.equal(typeof type.read, 'function', `playground: .${end} (${row.id})`);
      else if (!FILES.some((other) => other.browser && other.ends.includes(end))) assert.ok(type.cli, `playground: .${end} names the command`);
    }
  }
});

test('a .xml file goes to the feed, Confluence or DocBook import by its root, else to Markdown', () => {
  for (const [id, xml] of Object.entries(XML)) assert.equal(formatOf('page.xml', xml)?.id, id);
  assert.equal(formatOf('page.xml', '# Notes\n'), undefined);
  assert.equal(formatOf('page.dbk', '# Notes\n')?.id, 'docbook');
  assert.equal(importText('page.xml', XML.docbook).doc.title, 'Guide');
  assert.ok(importText('page.xml', XML.confluence).doc.blocks.length > 0);
  // Read from text alone (MCP, diff), a feed is no text row: Markdown, as before.
  assert.equal(formatOf('page.xml', XML.feed, TEXT_READS), undefined);
  assert.ok(importText('page.dbk', '# Notes\n').failure);
});

test('a .txt is a Zim page only when it opens with its Content-Type line; any other .txt stays a plain text note', () => {
  for (const name of ['Home.txt', 'data/pages/wiki/start.txt']) assert.equal(formatOf(name, ROOTED.zim)?.id, 'zim', name);
  for (const body of ['Notes\n\nContent-Type: text/x-zim-wiki\n', 'Content-Type: text/plain\n\nHi\n', '', '====== Hi ======\n']) {
    assert.equal(formatOf('notes.txt', body)?.id, 'text', JSON.stringify(body));
    assert.equal(formatOf('notes.txt', body, TEXT_READS)?.id, 'text', JSON.stringify(body));
  }
  assert.equal(importText('Home.txt', ROOTED.zim).doc.title, 'Hi');
  assert.deepEqual(importText('notes.txt', 'Pack water.\n'), text.fromPlainText('Pack water.\n'));
  assert.equal(fileTypeOf('notes.txt').read('Pack water.\n', 'notes.txt').from, 'the Plain text note');
  assert.equal(fileTypeOf('Home.txt').read(ROOTED.zim, 'Home.txt').from, 'the Zim wiki page');
});

test('a row with exact file names (.eslintrc.json, .eslintrc.js, .eslintrc.cjs, .eslintrc.yaml, .eslintrc.yml) dispatches by filename without claiming generic files', () => {
  for (const [name, body] of [
    ['.eslintrc.js', 'module.exports = { rules: {} };\n'],
    ['config/.eslintrc.cjs', 'module.exports = { rules: {} };\n'],
    ['config/.ESLINTRC.MJS', 'export default { rules: {} };\n'],
    ['.eslintrc.yaml', 'rules:\n  semi: error\n'],
    ['config/.eslintrc.yml', 'rules:\n  semi: error\n'],
  ]) {
    assert.equal(formatOf(name, body)?.id, 'eslintrc', name);
    const out = importText(name, body);
    assert.deepEqual(out.notices.map((n) => n.code), ['eslintrc_refused'], name);
  }
  assert.equal(formatOf('.eslintrc.json', '{"rules": {"semi": 2}}')?.id, 'eslintrc');
  assert.deepEqual(importText('.eslintrc.json', '{"rules": {"semi": 2}}').notices, []);
  assert.equal(formatOf('app.js', 'module.exports = { rules: {} };\n'), undefined);
  assert.equal(formatOf('index.cjs', 'module.exports = { rules: {} };\n'), undefined);
  assert.equal(formatOf('config.yaml', 'rules:\n  semi: error\n'), undefined);
  assert.equal(underBudget(1000, () => formatOf(`${'a'.repeat(50_000)}//`, '')), undefined);
});

test('a row added to the table is in import, convert, MCP import and the playground', () => {
  const read = (body) => ({ doc: { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: body.trim() }] }] }, notices: [] });
  const dummy = { id: 'dummy', name: 'Dummy note', ends: ['dummy'], browser: true, read };
  const rows = [...INPUT_FORMATS, dummy];
  assert.deepEqual(importText('a.dummy', 'Pack water.\n', {}, rows.filter((row) => row.read)).doc, read('Pack water.').doc);
  assert.equal(typeof importText('a.dummy', 'Pack water.\n', { ids: true }, rows.filter((row) => row.read)).doc.blocks[0].id, 'string');
  assert.deepEqual(fromFormats(rows).dummy, ['.dummy']);
  assert.deepEqual(formatsOf(rows.filter((row) => row.read)).dummy, { ext: 'dummy' });
  const type = fileTypes(rows).find((entry) => entry.ends.includes('dummy'));
  assert.equal(type.from, 'the Dummy note');
  const made = type.read('Pack water.\n', 'a.dummy');
  assert.equal(made.from, 'the Dummy note');
  assert.deepEqual(JSON.parse(made.text), read('Pack water.').doc);
  assert.equal(fileTypes().find((entry) => entry.ends.includes('dummy')), undefined);
});
