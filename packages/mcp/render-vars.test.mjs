// MCP render vars: each {{name}} in text and link addresses filled before it renders, never in code,
// as portable-doc render fills portable-doc.json's vars (cli/vars.js); a wrong vars is InvalidParams
// naming the entry. Synthetic docs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';
import { MAX_VARS } from './vars-arg.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const DOC = { title: 'Install', blocks: [
  para(text('Welcome to {{product}} {{version}}.')),
  para(text('Read the '), text('guide', [{ type: 'link', href: 'https://example.com/{{version}}/' }]), text(' and \\{{product}} as typed.')),
  { type: 'code', value: 'npm i {{product}}' },
  para(text('flag {{product}}', ['code'])),
] };
const VARS = { product: 'Acme', version: '2.3' };

const refused = (args, pattern) =>
  assert.rejects(callTool({}, 'render', args), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, pattern);
    return true;
  });

test('vars fills {{product}} in text and addresses and leaves code alone', async () => {
  const reply = await callTool({}, 'render', { doc: DOC, format: 'markdown', vars: VARS });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  const md = reply.structuredContent.markdown;
  assert.match(md, /Welcome to Acme 2\.3\./);
  assert.match(md, /https:\/\/example\.com\/2\.3\//);
  assert.match(md, /\{\{product\}\} as typed/);
  assert.match(md, /npm i \{\{product\}\}/);
  assert.match(md, /`flag \{\{product\}\}`/);
  assert.doesNotMatch(md, /Welcome to \{\{product\}\}/);
});

test('without vars the doc renders as written', async () => {
  const reply = await callTool({}, 'render', { doc: DOC, format: 'text' });
  assert.match(reply.structuredContent.text, /Welcome to \{\{product\}\} \{\{version\}\}\./);
});

test('render with vars writes what portable-doc render writes with portable-doc.json vars', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-render-vars-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ vars: VARS }));
  fs.writeFileSync(path.join(dir, 'install.json'), JSON.stringify(DOC));
  const cli = spawnSync(process.execPath, [BIN, 'render', 'install.json', '--format', 'markdown'], { cwd: dir, encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  const reply = await callTool({}, 'render', { doc: DOC, format: 'markdown', vars: VARS });
  assert.equal(reply.structuredContent.markdown, cli.stdout);
});

test('a bad vars is InvalidParams naming the entry', async () => {
  await refused({ doc: DOC, vars: { product: 2 } }, /vars "product" must be a string/);
  await refused({ doc: DOC, vars: { 'pro duct': 'Acme' } }, /vars name "pro duct" may hold only letters, digits and dashes/);
  await refused({ doc: DOC, vars: ['Acme'] }, /vars must be an object of names to strings/);
  await refused({ doc: DOC, vars: Object.fromEntries(Array.from({ length: MAX_VARS + 1 }, (_, i) => [`v${i}`, 'x'])) }, /vars holds 501 entries; it takes at most 500/);
  await refused({ doc: DOC, vars: { big: 'x'.repeat(70000) } }, /vars is over 64 KiB/);
});
