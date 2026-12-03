// The rename_doc tool renames one of the docs sent and rewrites the links to it as portable-doc rename does on the same files. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });

// Two docs link to guide/setup.json (one with #a, one from the folder above) and one wikilinks it by file name.
const docs = [
  { name: 'guide/setup.json', doc: { title: 'Setup guide', blocks: [{ type: 'paragraph', id: 'a', content: [] }] } },
  { name: 'guide/intro.json', doc: { blocks: [link('./setup.json#a'), link('https://example.com/setup.json')] } },
  { name: 'index.json', doc: { blocks: [link('guide/setup.json')] } },
  { name: 'notes/todo.json', doc: { blocks: [wiki('setup')] } },
];
const call = async (args) => (await callTool({}, 'rename_doc', args)).structuredContent;

test('rename_doc is listed after graph, local, read-only and idempotent, and takes docs, from and to or title', () => {
  const tool = TOOLS.find((t) => t.name === 'rename_doc');
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'graph') + 1]?.name, 'rename_doc');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs', 'from']);
});

test('rename_doc renames the entry and rewrites both links and the wikilink, as portable-doc rename does on the same files', async () => {
  const sent = structuredClone(docs);
  const reply = await call({ docs: sent, from: 'guide/setup.json', to: 'guide/install.json' });
  assert.deepEqual(sent, docs, 'the docs sent are left as they were');
  assert.deepEqual(reply.docs.map((d) => d.name), ['guide/install.json', 'guide/intro.json', 'index.json', 'notes/todo.json']);
  assert.deepEqual(reply.changed, [
    { name: 'guide/intro.json', path: '/blocks/0', from: './setup.json#a', to: './install.json#a' },
    { name: 'index.json', path: '/blocks/0', from: 'guide/setup.json', to: 'guide/install.json' },
    { name: 'notes/todo.json', path: '/blocks/0', from: '[[setup]]', to: '[[install]]' },
  ]);
  assert.deepEqual(reply.docs[0].doc, docs[0].doc);
  assert.equal(reply.docs[1].doc.blocks[1].content[0].marks[0].href, 'https://example.com/setup.json');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rename-doc-'));
  try {
    const at = (name) => path.join(dir, ...name.split('/'));
    for (const { name, doc } of docs) {
      fs.mkdirSync(path.dirname(at(name)), { recursive: true });
      fs.writeFileSync(at(name), JSON.stringify(doc));
    }
    const r = await cli(['rename', at('guide/setup.json'), at('guide/install.json'), '--root', dir, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const rows = JSON.parse(r.stdout).changed.map(({ file, ...row }) => ({ name: path.relative(dir, path.resolve(file)).split(path.sep).join('/'), ...row }));
    const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    assert.deepEqual([...reply.changed].sort(byName), rows.sort(byName));
    for (const { name, doc } of reply.docs) assert.deepEqual(doc, JSON.parse(fs.readFileSync(at(name), 'utf8')), name);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('renaming onto a name sent, from a name not sent, or to a name that is not a relative .json path is InvalidParams naming it', async () => {
  await assert.rejects(call({ docs, from: 'guide/setup.json', to: 'index.json' }), invalid(/to "index\.json" is already the name of a doc sent/));
  await assert.rejects(call({ docs, from: 'guide/setup', to: 'guide/install.json' }), invalid(/from "guide\/setup" names no doc sent/));
  await assert.rejects(call({ docs, from: 'guide/setup.json', to: '../install.json' }), invalid(/to "\.\.\/install\.json" is not a relative \.json path/));
  await assert.rejects(call({ docs: [...docs, { name: '/abs.json', doc: { blocks: [] } }], from: 'guide/setup.json', to: 'guide/install.json' }), invalid(/docs\[4\]\.name "\/abs\.json"/));
});
