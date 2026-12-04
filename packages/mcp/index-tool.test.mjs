// SPDX-License-Identifier: Apache-2.0
// The index tool gives the search index portable-doc index writes for the same docs written as files
// under their names: the same sections, words and weights, addresses and reader answers. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { MAX_INDEX_BYTES, tooBig } from '../cli/index-file.js';
import { main } from '../cli/index.js';
import { convert } from '../cli/commands/import.js';
import { searchFile } from '../cli/search-reader.js';
import { callTool } from './tools.js';

const h = (text) => ({ type: 'heading', level: 2, text });
const p = (text) => ({ type: 'paragraph', text });
const FAQ = '## Upgrading\n\nWhen a newer release is out, install it again.\n\n## Kafé\n\nThe harbour café opens at six.\n';
// Out of order on purpose: the index takes them as the folder walk sorts the files.
const docs = [
  { name: 'start.json', doc: { title: 'Start', blocks: [p('A short tour of the tools.'), h('Install'), p('Run npm install portable-doc to add the CLI on Linux, a Mac or Windows.')] } },
  { name: 'guides/windows.json', doc: { blocks: [h('Windows'), p('On Windows, install Node first, then the CLI.'), { type: 'section', blocks: [p('PowerShell and cmd both work.')] }, h('Paths'), p('Windows paths use backslashes.')] } },
  { name: 'faq.md', doc: convert(FAQ).doc },
];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-index-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const folder = path.join(tmp, 'docs');
for (const { name, doc } of docs) {
  fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
  // Each .json doc as format --canonical writes it, so its bytes are the ones the tool stamps.
  const text = name.endsWith('.md') ? FAQ : (await callTool({}, 'format', { doc })).structuredContent.text;
  fs.writeFileSync(path.join(folder, name), text);
}

async function cliIndex(...flags) {
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: true };
  assert.equal(await main(['index', folder, ...flags], io), 0, stderr);
  return JSON.parse(stdout);
}
const toolIndex = async (args) => {
  const reply = await callTool({}, 'index', { docs, ...args });
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  return reply.structuredContent.index;
};
const named = (file) => path.relative(folder, file).split(path.sep).join('/');
const invalid = (pattern) => (e) => (assert.equal(e.code, ErrorCode.InvalidParams, e.message), assert.match(e.message, pattern), true);

const CLI = await cliIndex();
const TOOL = await toolIndex({});

test('three docs as { name, doc } give the sections, words and weights portable-doc index gives for them as files', () => {
  assert.equal(TOOL.format, CLI.format);
  assert.equal(TOOL.version, CLI.version);
  assert.deepEqual(TOOL.docs, CLI.docs.map((d) => ({ ...d, file: named(d.file) })));
  assert.deepEqual(TOOL.docs.map((d) => d.file), ['faq.md', 'guides/windows.json', 'start.json']);
  assert.deepEqual(TOOL.sections, CLI.sections);
  assert.deepEqual(TOOL.words, CLI.words);
  assert.ok(TOOL.sections.length >= 6 && Object.keys(TOOL.words).length > 20);
});

test("each stamp is the name, the size and sha256 of the doc's canonical JSON, and no time", () => {
  assert.equal(TOOL.stamps.length, 3);
  TOOL.stamps.forEach(([name, size, time, hash], i) => {
    const [file, cliSize, cliTime, cliHash] = CLI.stamps[i];
    assert.equal(name, named(file));
    assert.equal(time, null);
    assert.equal(typeof cliTime, 'number');
    assert.match(hash, /^[0-9a-f]{64}$/);
    // The .json files hold the canonical JSON; the note holds markdown, not its doc's JSON.
    if (name.endsWith('.json')) assert.deepEqual([size, hash], [cliSize, cliHash], name);
  });
});

test('base_url and ext shape each address as --base-url and --ext do', async () => {
  for (const ext of [undefined, '.htm', '/']) {
    const tool = await toolIndex({ base_url: 'https://example.org/docs/', ...(ext ? { ext } : {}) });
    const cli = await cliIndex('--base-url', 'https://example.org/docs/', ...(ext ? ['--ext', ext] : []));
    assert.deepEqual(tool.docs, cli.docs.map((d) => ({ ...d, file: named(d.file) })), `ext ${ext}`);
  }
  const slash = await toolIndex({ base_url: 'https://example.org/docs/', ext: '/' });
  assert.deepEqual(slash.docs.map((d) => d.url), ['https://example.org/docs/faq/', 'https://example.org/docs/guides/windows/', 'https://example.org/docs/start/']);
  assert.deepEqual((await toolIndex({ base_url: 'https://example.org/docs/' })).docs.map((d) => d.url).at(0), 'https://example.org/docs/faq.html');
  assert.ok(TOOL.docs.every((d) => !Object.hasOwn(d, 'url')), 'no base_url, no url');
});

test("the browser search reader answers a query on the tool's index as on the CLI's", () => {
  for (const query of ['install windows', 'cafe', 'paths backslashes cli', 'zebra']) {
    const want = searchFile(CLI, query).map((row) => ({ ...row, file: named(row.file) }));
    assert.deepEqual(searchFile(TOOL, query), want, `query "${query}"`);
  }
  assert.ok(searchFile(TOOL, 'install windows').length > 0);
});

test('a name with .., an absolute name, a duplicate, a bad base_url or ext is InvalidParams naming it', async () => {
  const call = (args) => callTool({}, 'index', args);
  const one = (name) => ({ docs: [{ name, doc: docs[0].doc }] });
  await assert.rejects(call(one('../secret.json')), invalid(/"\.\.\/secret\.json" climbs out of the folder/));
  await assert.rejects(call(one('guides/../start.json')), invalid(/climbs out of the folder/));
  await assert.rejects(call(one('/etc/start.json')), invalid(/"\/etc\/start\.json" is an absolute path/));
  await assert.rejects(call(one('start.txt')), invalid(/is not a \.json, \.md or \.markdown path/));
  await assert.rejects(call(one('.git/start.json')), invalid(/under a folder portable-doc index does not read/));
  await assert.rejects(call({ docs: [docs[0], docs[0]] }), invalid(/docs\[1\]\.name "start\.json" is a duplicate/));
  await assert.rejects(call({ docs, base_url: 'ftp://example.org/' }), invalid(/base_url must be an http or https address/));
  await assert.rejects(call({ docs, ext: 'html' }), invalid(/ext is an extension/));
});

test('an index over 20 MB is refused naming its size, as portable-doc index refuses it', () => {
  assert.equal(tooBig(MAX_INDEX_BYTES), null);
  assert.match(tooBig(MAX_INDEX_BYTES + 200_000), /^the index is 20\.2 MB, over the 20 MB a page should load$/);
});
