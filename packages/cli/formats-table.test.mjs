// SPDX-License-Identifier: Apache-2.0
// formats.js is the one table of output formats: every registered writer has a row, portable-doc
// render --format and MCP render give the same output for each row, and a row added to the table
// is in render's help, its completion and MCP render's schema with no other edit.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { TOOLS, callTool } from '../mcp/tools.js';
import { usage } from './commands/render.js';
import { FORMATS } from './formats.js';

const BIN = fileURLToPath(new URL('./bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-formats-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic: two sections, a paragraph each and a code block.
const DOC = {
  title: 'Harbour guide',
  blocks: [
    { id: 'intro', type: 'heading', level: 2, text: 'Intro' },
    { id: 'p1', type: 'paragraph', text: 'Tides turn twice a day.' },
    { id: 'run', type: 'code', value: 'make tide' },
    { id: 'faq', type: 'heading', level: 2, text: 'Questions' },
    { id: 'p2', type: 'paragraph', text: 'Ask the harbour master.' },
  ],
};
const FILE = path.join(tmp, 'guide.json');
fs.writeFileSync(FILE, JSON.stringify(DOC));

// The registry's writers that are no render format, each with why.
const NOT_A_FORMAT = {
  '@portable-doc/react renderPage': "a server's whole page; render --standalone writes the CLI's own page around renderPortableDocument",
  '@portable-doc/editor blocksToExportMarkdown': "the editor's Markdown for a file a person takes away, written in the editor",
  '@portable-doc/editor blocksToMarkdown': "the editor's source mode, written in the editor",
};
// The writers the CLI holds itself: the Word file and the notebook.
const CLI_WRITERS = ['@portable-doc/cli toDocx', '@portable-doc/cli toIpynb'];

const renderTool = (tools) => tools.find((t) => t.name === 'render');

test('every registered writer and every CLI writer has a row, and each row names flags and arguments render has', () => {
  assert.ok(WRITERS.length > 0 && FORMATS.length > 0);
  const rows = new Set(FORMATS.map((row) => row.writer));
  for (const w of WRITERS) {
    const id = `${w.package} ${w.export}`;
    if (!Object.hasOwn(NOT_A_FORMAT, id)) assert.ok(rows.has(id), `Fix: add a row for ${id} (${w.name}) to packages/cli/formats.js, or name it in NOT_A_FORMAT with why`);
  }
  for (const id of CLI_WRITERS) assert.ok(rows.has(id), `Fix: add a row for ${id} to packages/cli/formats.js`);
  assert.equal(new Set(FORMATS.map((row) => row.name)).size, FORMATS.length, 'each format is named once');
  const props = renderTool(TOOLS).inputSchema.properties;
  for (const row of FORMATS) {
    for (const flag of row.flags) assert.match(usage, new RegExp(`\\n  ${flag} `), `${row.name}: render has no ${flag}`);
    for (const option of row.options) assert.ok(Object.hasOwn(props, option), `${row.name}: MCP render takes no ${option}`);
  }
});

const mcpRows = FORMATS.filter((row) => row.mcp);
test('the table has rows MCP may run', () => assert.ok(mcpRows.length > 0));

for (const row of mcpRows) {
  test(`portable-doc render --format ${row.name} and MCP render with format ${row.name} give the same output`, async () => {
    const out = path.join(tmp, `guide.${row.name}`);
    const r = spawnSync(process.execPath, [BIN, 'render', FILE, '--format', row.name, '-o', row.binary ? out : '-'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const reply = await callTool({}, 'render', { doc: DOC, format: row.name });
    assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
    const value = reply.structuredContent[row.key];
    if (row.binary) {
      const written = fs.readFileSync(out);
      assert.ok(Buffer.from(value, 'base64').equals(written), 'the same bytes');
      assert.equal(reply.structuredContent.bytes, written.length);
    } else assert.equal(r.stdout, row.print ? row.print(value) : value);
  });
}

test('a row added to the table is in render --help, its completion, MCP render\'s enum and description, and runs in both', () => {
  const href = (p) => JSON.stringify(new URL(p, import.meta.url).href);
  const script = `
    const { FORMATS } = await import(${href('./formats.js')});
    FORMATS.push({ name: 'dummy-format', writer: 'none', about: 'a row a test adds', key: 'dummy', mcp: true, options: [], flags: [], write: () => 'dummy out\\n' });
    const { main } = await import(${href('./index.js')});
    const { loadCommands } = await import(${href('./registry.js')});
    const { flagValues } = await import(${href('./completion-values.js')});
    const { TOOLS, callTool } = await import(${href('../mcp/tools.js')});
    let help = '';
    let out = '';
    const io = (put) => ({ stdout: put, stderr: put, stdinIsTTY: true, env: {} });
    await main(['render', '--help'], io((t) => { help += t; }));
    const code = await main(['render', ${JSON.stringify(FILE)}, '--format', 'dummy-format'], io((t) => { out += t; }));
    const render = TOOLS.find((t) => t.name === 'render');
    const reply = await callTool({}, 'render', { doc: ${JSON.stringify(DOC)}, format: 'dummy-format' });
    const completion = flagValues(await loadCommands()).render['--format'];
    console.log(JSON.stringify({ help, code, out, completion, schema: render.inputSchema.properties.format, description: render.description, reply: reply.structuredContent }));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.match(got.help, /--format html\|[a-z0-9|-]*\|dummy-format\]/);
  assert.match(got.help, /dummy-format\s+\(a\s+row\s+a\s+test\s+adds\)/);
  assert.ok(got.completion.includes('dummy-format'));
  assert.deepEqual([got.code, got.out], [0, 'dummy out\n']);
  assert.ok(got.schema.enum.includes('dummy-format'));
  assert.match(got.schema.description, /dummy-format/);
  assert.match(got.description, /dummy-format: a row a test adds, under dummy; takes section\./);
  assert.deepEqual(got.reply, { dummy: 'dummy out\n' });
});
