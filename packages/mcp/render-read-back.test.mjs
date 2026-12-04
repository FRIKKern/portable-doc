// MCP render read_back: true gives { output, changed } from the comparison render --read-back prints
// (cli/read-back.js), the same list; a format with no reader is InvalidParams naming those with one.
// Synthetic docs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { changeLine } from '../cli/read-back.js';
import { callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const text = (value) => [{ type: 'text', value }];
const para = (id, value) => ({ id, type: 'paragraph', content: text(value) });
const TABS = { id: 'setup', type: 'tabs', tabs: [{ label: 'Mac', blocks: [para('mac', 'Open the app.')] }, { label: 'Windows', blocks: [para('win', 'Run the installer.')] }] };
const DOC = {
  title: 'Harbour',
  blocks: [
    { id: 'top', type: 'heading', level: 1, content: text('Harbour guide') },
    { id: 'tide', type: 'callout', tone: 'warning', title: 'Tide', content: text('The tide turns at noon.') },
    TABS,
    { id: 'fees', type: 'table', head: [text('Berth'), text('Fee')], rows: [[text('North pier'), text('12')]] },
  ],
};

test('read_back: true gives the rst under output and the tabs rst cannot keep, the list render --read-back prints', async () => {
  const plain = await callTool({}, 'render', { doc: DOC, format: 'rst' });
  const reply = await callTool({}, 'render', { doc: DOC, format: 'rst', read_back: true });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  assert.deepEqual(reply.structuredContent, { output: plain.structuredContent.rst, changed: [{ path: '/blocks/2', from: 'tabs', to: 'paragraph', lost: 0 }] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-read-back-'));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(DOC));
  const cli = spawnSync(process.execPath, [BIN, 'render', 'guide.json', '--format', 'rst', '--read-back'], { cwd: dir, encoding: 'utf8' });
  assert.equal(cli.status, 3, cli.stderr);
  assert.equal(cli.stdout, reply.structuredContent.output);
  assert.equal(cli.stderr, reply.structuredContent.changed.map((c) => `guide.json: ${changeLine(c)}\n`).join(''));
});

test('read_back on a doc rst keeps whole gives an empty changed; read_back: false changes nothing', async () => {
  const kept = { ...DOC, blocks: DOC.blocks.filter((b) => b !== TABS) };
  const reply = await callTool({}, 'render', { doc: kept, format: 'rst', read_back: true });
  assert.deepEqual(reply.structuredContent.changed, []);
  const off = await callTool({}, 'render', { doc: kept, format: 'rst', read_back: false });
  assert.deepEqual(Object.keys(off.structuredContent), ['rst']);
});

test('read_back with a format import cannot read is InvalidParams naming those it can', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'textile', read_back: true }), (e) => e.code === ErrorCode.InvalidParams && /read_back is for a format import reads back, html, markdown, .*man, .*rst, .* or ipynb; textile has no reader/.test(e.message));
});

test('convert takes read_back as render does: markdown to rst gives { output, changed } plus notices', async () => {
  const reply = await callTool({}, 'convert', { text: 'Pack water and rope.\n\n- North pier\n- South pier\n', from: 'markdown', to: 'rst', read_back: true });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  const { output, changed, notices } = reply.structuredContent;
  assert.match(output, /North pier/);
  assert.deepEqual(changed, []);
  assert.ok(Array.isArray(notices));
});
