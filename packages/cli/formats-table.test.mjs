// SPDX-License-Identifier: Apache-2.0
// The format table (formats.js) is the one list of render formats: every registered writer has a
// row, portable-doc render --format and MCP render give the same output for each row, and a row
// added to the table appears in render's help and completion and in MCP render's schema.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as text from '@portable-doc/text';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { callTool } from '../mcp/tools.js';
import { usage } from './commands/render.js';
import { OUTPUT_FORMATS, printed } from './formats.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-formats-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Writers that are not a render format, each with why. One that names no writer fails, so none goes stale.
const NOT_A_FORMAT = {
  renderPage: 'the page a server with no React of its own serves; render --standalone writes its own page around renderPortableDocument',
  blocksToExportMarkdown: "the editor's Markdown for a file a person takes away, run by the canvas in a browser",
  blocksToMarkdown: "the editor's source mode, Markdown with block JSON in comments",
  toNotebook: 'the notebook toIpynb prints, as an object',
  toExcerpt: 'a short plain-text preview of a doc, not the doc rendered',
};

// Synthetic: a title, headings, a link, a list, code, a table and a callout.
const DOC = {
  title: 'Harbour guide',
  blocks: [
    { id: 'intro', type: 'heading', level: 1, text: 'Harbour guide' },
    { id: 'p1', type: 'paragraph', content: [{ type: 'text', value: 'Tides turn twice a day; see ' }, { type: 'text', value: 'the tables', marks: [{ type: 'link', href: 'https://example.com/tides' }] }, { type: 'text', value: '.' }] },
    { id: 'install', type: 'heading', level: 2, text: 'Install' },
    { id: 'run', type: 'code', language: 'python', value: 'print("high tide")' },
    { id: 'times', type: 'table', head: ['Port', 'High'], rows: [['North', '06:10'], ['South', '06:40']] },
    { id: 'warn', type: 'callout', tone: 'warn', title: 'Heads up', content: [{ type: 'text', value: 'Check the charts first.' }] },
  ],
};

test('every registered writer, CLI writer and text package writer has a row, or says why it is no format', () => {
  const cliSource = fs.readdirSync(here).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(here, f), 'utf8')).join('\n');
  const cliWriters = [...cliSource.matchAll(/^export (?:async )?(?:function|const) (to[A-Z]\w*)/gm)].map((m) => m[1]);
  const textWriters = Object.keys(text).filter((k) => /^to[A-Z]/.test(k) && typeof text[k] === 'function');
  const writers = new Set([...WRITERS.map((w) => w.export), ...cliWriters, ...textWriters]);
  assert.ok(cliWriters.includes('toDocx') && cliWriters.includes('toIpynb'), `the CLI writers are found: ${cliWriters}`);
  const rows = new Set(OUTPUT_FORMATS.map((f) => f.runs));
  const missing = [...writers].filter((w) => !rows.has(w) && !Object.hasOwn(NOT_A_FORMAT, w));
  assert.deepEqual(missing, [], 'Fix: add a row to packages/cli/formats.js for each, or name it in NOT_A_FORMAT with why');
  assert.deepEqual(Object.keys(NOT_A_FORMAT).filter((w) => !writers.has(w)), [], 'NOT_A_FORMAT names a writer that is gone');
  assert.deepEqual(OUTPUT_FORMATS.filter((f) => !writers.has(f.runs)).map((f) => f.name), [], 'a row runs no known writer');
});

test('each row has a unique name and takes only flags render has', () => {
  assert.equal(new Set(OUTPUT_FORMATS.map((f) => f.name)).size, OUTPUT_FORMATS.length);
  for (const f of OUTPUT_FORMATS) for (const flag of f.options) assert.ok(usage.includes(`--${flag}`), `${f.name}: --${flag} is not a render flag`);
});

test('portable-doc render --format and MCP render give the same output for every row', async () => {
  const file = path.join(tmp, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  const rows = OUTPUT_FORMATS.filter((f) => f.mcp);
  assert.ok(rows.length >= 12, 'every format on main is a row');
  for (const row of rows) {
    const reply = await callTool({}, 'render', { doc: DOC, format: row.name });
    assert.equal(reply.isError, undefined, `${row.name}: ${reply.content[0].text.slice(0, 300)}`);
    const value = reply.structuredContent[row.key];
    assert.notEqual(value, undefined, `${row.name}: MCP gives no ${row.key}`);
    if (row.binary) {
      const out = path.join(tmp, `guide.${row.name}`);
      const r = spawnSync(process.execPath, [bin, 'render', file, '--format', row.name, '-o', out], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${row.name}: ${r.stderr}`);
      assert.ok(Buffer.from(value, 'base64').equals(fs.readFileSync(out)), `${row.name}: the same bytes`);
      continue;
    }
    const r = spawnSync(process.execPath, [bin, 'render', file, '--format', row.name], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${row.name}: ${r.stderr}`);
    // The CLI prints html inside the paper surface it is styled by; MCP gives the markup alone.
    const expected = row.name === 'html' ? `<div class="bp-paper-surface">${value}</div>\n` : printed(row, value);
    assert.equal(r.stdout, expected, row.name);
  }
});

test('a row added to the table is in render --help, its completion, its check, and MCP render', () => {
  const file = path.join(tmp, 'small.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hi.' }] }));
  const url = (p) => JSON.stringify(pathToFileURL(path.join(here, p)).href);
  // Its own process, so the row is in the table before render.js and the MCP tools read it.
  const script = `
    const { OUTPUT_FORMATS } = await import(${url('formats.js')});
    OUTPUT_FORMATS.push({ name: 'dummy-format', runs: 'toDummy', key: 'dummy', what: 'a test row', options: [], binary: false, mcp: true, write: (doc) => 'dummy of ' + doc.blocks.length + '\\n' });
    const render = await import(${url('commands/render.js')});
    const { flagValues } = await import(${url('completion-values.js')});
    const { TOOLS, callTool } = await import(${url('../mcp/tools.js')});
    let stdout = '';
    const io = { stdout: (s) => (stdout += s), stderr: () => {}, stdinIsTTY: false, readStdin: async () => '' };
    const code = await render.run([${JSON.stringify(file)}, '--format', 'dummy-format'], io);
    const tool = TOOLS.find((t) => t.name === 'render');
    const reply = await callTool({}, 'render', { doc: { blocks: [{ type: 'paragraph', text: 'Hi.' }] }, format: 'dummy-format' });
    console.log(JSON.stringify({
      usage: render.usage,
      completion: flagValues(new Map([['render', { name: 'render', usage: render.usage }]])).render['--format'],
      cli: { code, stdout },
      enum: tool.inputSchema.properties.format.enum,
      formatHelp: tool.inputSchema.properties.format.description,
      description: tool.description,
      mcp: reply.structuredContent,
    }));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', cwd: here });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.match(got.usage, /\[--format [a-z|-]+\|dummy-format\]/);
  assert.match(got.usage, /dummy-format \(a test row\)/);
  assert.ok(got.completion.includes('dummy-format'), got.completion.join(' '));
  assert.deepEqual(got.cli, { code: 0, stdout: 'dummy of 1\n' });
  assert.ok(got.enum.includes('dummy-format'), got.enum.join(' '));
  assert.match(got.formatHelp, /dummy-format/);
  assert.match(got.description, /dummy-format \{ dummy \} \(a test row\)/);
  assert.deepEqual(got.mcp, { dummy: 'dummy of 1\n' });
});
