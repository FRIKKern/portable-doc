// MCP relink with from_host and to_host moves every http and https link on a host, as portable-doc relink --domain
// does for the same docs written as files: the same rows (name for file), path, query and fragment kept. Nothing is fetched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

let fetched = 0;
const realFetch = globalThis.fetch;
beforeEach(() => {
  fetched = 0;
  globalThis.fetch = async () => {
    fetched++;
    throw new Error('relink from_host must not fetch');
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  assert.equal(fetched, 0, 'fetch was called');
});

const link = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const guide = { title: 'Guide', blocks: [link('Part A', 'http://Old.Com/a?b=1#c'), { type: 'image', src: 'https://old.com/img/boat.png', alt: 'A boat' }] };
const notes = {
  blocks: [
    link('Docs', 'http://Docs.Old.com/a?b=1#c'),
    { type: 'image', src: 'https://api.old.com/v1/chart.png', alt: 'A chart' },
    link('Look-alike', 'https://notold.com/x'),
    link('Local', './old.com/z.json'),
  ],
};
// Sent out of name order: the reply sorts the docs by name, as a folder is read.
const DOCS = [{ name: 'notes.json', doc: notes }, { name: 'guide.json', doc: guide }];

const relink = async (args) => (await callTool({}, 'relink', args)).structuredContent;
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

// relink --domain --dry-run --json on the docs written to a folder: its rows, file made the doc's name.
async function cliRows(flags) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-relink-domain-'));
  try {
    for (const { name, doc } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
    let stdout = '';
    const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
    const status = await main(['relink', '--domain', 'old.com', 'new.com', dir, '--dry-run', '--json', ...flags], io);
    assert.equal(status, 1, stdout);
    return JSON.parse(stdout).map(({ file, ...row }) => ({ name: path.relative(dir, file), ...row }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('from_host moves each link on the host, path, query and fragment kept, and leaves subdomains, look-alikes and local paths', async () => {
  const before = structuredClone(DOCS);
  const reply = await relink({ docs: DOCS, from_host: 'old.com', to_host: 'new.com' });
  assert.deepEqual(reply.moved, [
    { name: 'guide.json', path: '/blocks/0', from: 'http://Old.Com/a?b=1#c', to: 'http://new.com/a?b=1#c' },
    { name: 'guide.json', path: '/blocks/1', from: 'https://old.com/img/boat.png', to: 'https://new.com/img/boat.png' },
  ]);
  assert.deepEqual(reply.docs.map((d) => d.name), ['guide.json', 'notes.json']);
  assert.equal(reply.docs[0].doc.blocks[0].content[0].marks[0].href, 'http://new.com/a?b=1#c');
  assert.equal(reply.docs[0].doc.blocks[0].content[0].value, 'Part A');
  assert.deepEqual(reply.docs[1].doc, notes, 'a doc with nothing on the host comes back as sent');
  assert.deepEqual(DOCS, before, 'the docs sent are not changed');
});

test('include_subdomains moves hosts under from_host too, each keeping its own part; https makes each moved address https', async () => {
  const reply = await relink({ docs: DOCS, from_host: 'old.com', to_host: 'new.com', include_subdomains: true });
  assert.deepEqual(reply.moved.filter((r) => r.name === 'notes.json'), [
    { name: 'notes.json', path: '/blocks/0', from: 'http://Docs.Old.com/a?b=1#c', to: 'http://Docs.new.com/a?b=1#c' },
    { name: 'notes.json', path: '/blocks/1', from: 'https://api.old.com/v1/chart.png', to: 'https://api.new.com/v1/chart.png' },
  ]);
  const secure = await relink({ doc: guide, from_host: 'OLD.com', to_host: 'new.com', https: true });
  assert.deepEqual(secure.moved.map((r) => r.to), ['https://new.com/a?b=1#c', 'https://new.com/img/boat.png']);
  assert.deepEqual(Object.keys(secure), ['doc', 'moved']);
  assert.deepEqual(await relink({ doc: notes, from_host: 'elsewhere.org', to_host: 'new.com' }), { doc: notes, moved: [] });
});

test('the moved rows are the rows relink --domain --json lists for the same docs as files', async () => {
  for (const [flags, extra] of [[[], {}], [['--include-subdomains'], { include_subdomains: true }], [['--https'], { https: true }]]) {
    const reply = await relink({ docs: DOCS, from_host: 'old.com', to_host: 'new.com', ...extra });
    assert.deepEqual(reply.moved, await cliRows(flags), flags.join(' ') || 'no flags');
  }
});

test('from or prefix beside from_host, a host that is not bare, the same host, and doc with docs are InvalidParams', async () => {
  await assert.rejects(relink({ doc: guide, from: 'https://old.com/', to: 'https://new.com/', from_host: 'old.com', to_host: 'new.com' }), invalid(/from goes without from_host/));
  await assert.rejects(relink({ doc: guide, prefix: true, from_host: 'old.com', to_host: 'new.com' }), invalid(/prefix goes without from_host/));
  await assert.rejects(relink({ doc: guide, from_host: 'old.com' }), invalid(/to_host must be a bare host/));
  await assert.rejects(relink({ doc: guide, include_subdomains: true }), invalid(/from_host must be a bare host/));
  for (const host of ['https://old.com', 'old.com/a', 'old.com:80', 'me@old.com', '.old.com']) {
    await assert.rejects(relink({ doc: guide, from_host: host, to_host: 'new.com' }), invalid(/from_host must be a bare host/), host);
  }
  await assert.rejects(relink({ doc: guide, from_host: 'old.com', to_host: 'OLD.com' }), invalid(/same host/));
  await assert.rejects(relink({ doc: guide, docs: DOCS, from_host: 'old.com', to_host: 'new.com' }), invalid(/doc and docs together/));
  await assert.rejects(relink({ docs: DOCS, from_host: 'old.com', to_host: 'new.com', https: 'yes' }), invalid(/https must be true or false/));
});

test('docs works with from and to as well, each row naming its doc', async () => {
  const reply = await relink({ docs: DOCS, from: 'https://old.com/', to: 'https://new.com/', prefix: true });
  assert.deepEqual(reply.moved, [{ name: 'guide.json', path: '/blocks/1', from: 'https://old.com/img/boat.png', to: 'https://new.com/img/boat.png' }]);
});
