// SPDX-License-Identifier: Apache-2.0
// F02 slice: CLI stdout -> MCP stdio -> edit -> MCP stdio -> CLI stdin. Compare each
// reopened document with a synthetic literal. Both apps share @portable-doc/text, so
// also inspect the exchanged Markdown with stock markdown-it (same parser engine,
// no PortableDoc extensions), literal front matter and JSON.parse for the table.
// Covers these lossless shapes only, not host storage, every app or lossy conversions.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import MarkdownIt from 'markdown-it';
import { HANG_MS } from '../../scripts/lib/hang.mjs';
import { REQUEST } from './test/request.mjs';

const cliBin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const mcpBin = fileURLToPath(new URL('bin/portable-doc-mcp.mjs', import.meta.url));
const stock = new MarkdownIt();
const text = value => ({ type: 'text', value });
const note = (title, lang) => ({
  title, meta: { lang, draft: false, revision: 7, tags: ['route', 'fjord'] },
  blocks: [
    { type: 'heading', level: 2, id: 'route', content: [text('Åsen')] },
    { type: 'paragraph', content: [
      { type: 'strong', children: [text('A[B]')] }, text(' / '),
      { type: 'link', href: 'https://example.test/map', children: [text('Map')] },
    ] },
    { type: 'table', id: 'times', head: [[text('Pier')], [text('Time')]],
      rows: [[[text('North | East')], [text('08:30')]]] },
  ],
});

function cli(args, input, report) {
  const result = spawnSync(process.execPath, [cliBin, ...args], { input, encoding: 'utf8', timeout: HANG_MS });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, report);
  return result.stdout;
}

function inspect(markdown, expected, sender) {
  assert.equal(typeof markdown, 'string', sender);
  const parts = markdown.split(/^---\n/m);
  assert.equal(parts.length, 3, sender + ' one front matter header');
  const [start, front, body] = parts;
  assert.equal(start, '', sender);
  assert.deepEqual(front.trimEnd().split('\n').sort(), [
    'draft: false', 'lang: ' + expected.meta.lang, 'revision: 7', 'tags: [route, fjord]', 'title: ' + expected.title,
  ], sender + ' front matter');
  const tokens = stock.parse(body, {});
  const table = tokens.pop();
  assert.equal(table?.type, 'fence', sender + ' table needs its id');
  assert.equal(table.info, 'portabledoc');
  assert.deepEqual(JSON.parse(table.content), [expected.blocks[2]], sender + ' table');
  assert.equal(stock.renderer.render(tokens, stock.options, {}),
    '<h2>Åsen {#route}</h2>\n<p><strong>A[B]</strong> / <a href="https://example.test/map">Map</a></p>\n',
    sender + ' stock Markdown');
}

test('F02: CLI and MCP reopen each other’s lossless Markdown before and after an edit',
  { timeout: HANG_MS }, async t => {
    assert.notEqual(realpathSync(cliBin), realpathSync(mcpBin));
    const client = new Client({ name: 'f02', version: '0.0.0' });
    t.after(() => client.close());
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [mcpBin], stderr: 'pipe',
    }), REQUEST);
    async function tool(name, args) {
      const result = await client.callTool({ name, arguments: args }, undefined, REQUEST);
      assert.equal(result.isError, undefined, name);
      assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent, name + ' text reply');
      return result.structuredContent;
    }

    const original = note('Fjord guide', 'en');
    const saved = cli(['render', '--round-trip'], JSON.stringify(original),
      '<stdin>: kept every block, 3 of 3 blocks\n');
    inspect(saved, original, 'CLI');
    const opened = await tool('import_markdown', { markdown: saved });
    assert.deepEqual(opened, { doc: original, notices: [] }, 'MCP reopened CLI save');

    const edited = await tool('set_doc', { doc: opened.doc, set: { title: 'Fjordtur', 'meta.lang': 'nb' } });
    const revised = note('Fjordtur', 'nb');
    assert.deepEqual(edited.doc, revised, 'MCP edit');
    assert.deepEqual(edited.changed, ['title', 'meta.lang'], 'set_doc reports changed keys in request order');
    const output = await tool('render', { doc: edited.doc, format: 'markdown', mode: 'round-trip' });
    assert.deepEqual(output.lost, []);
    assert.notEqual(output.markdown, saved, 'stale save');
    inspect(output.markdown, revised, 'MCP');
    const reopened = JSON.parse(cli(['import'], output.markdown, ''));
    assert.deepEqual(reopened, revised, 'CLI reopened MCP save');
    t.diagnostic('2 directions, 3 blocks each, no losses or notices');
  });
