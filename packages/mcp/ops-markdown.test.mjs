// insert-markdown and replace-section: Markdown imported into blocks in place, with fresh ids and the import's notices.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const DOC = {
  blocks: [
    { type: 'heading', id: 'intro', level: 2, content: text('Intro') },
    { type: 'paragraph', id: 'intro-p', content: text('What this guide is for.') },
    { type: 'heading', id: 'install', level: 2, content: text('Install') },
    { type: 'paragraph', id: 'step-1', content: text('Download it.') },
    { type: 'paragraph', id: 'step-2', content: text('Unpack it.') },
    { type: 'heading', id: 'usage', level: 2, content: text('Usage') },
    { type: 'paragraph', id: 'use-p', content: text('Run it.') },
  ],
};
const OLD_IDS = DOC.blocks.map((b) => b.id);

const apply = (ops, doc = DOC) => callTool({}, 'apply_ops', { doc, ops });

test('insert-markdown after #intro adds a heading and a list, each with a new unique id', async () => {
  const reply = await apply([{ op: 'insert-markdown', after: '#intro', markdown: '## Setup\n\n- one\n- two\n' }]);
  assert.equal(reply.isError, undefined, JSON.stringify(reply.structuredContent));
  const { doc, check, imported } = reply.structuredContent;
  assert.deepEqual(check, { ok: true });
  assert.equal(doc.blocks.length, DOC.blocks.length + 2);
  assert.deepEqual(doc.blocks[0], DOC.blocks[0]);
  assert.equal(doc.blocks[1].type, 'heading');
  assert.equal(doc.blocks[2].type, 'list');
  assert.deepEqual(doc.blocks.slice(3), DOC.blocks.slice(1));
  assert.equal(imported.length, 1);
  const [{ index, op, ids, notices }] = imported;
  assert.equal(index, 0);
  assert.equal(op, 'insert-markdown');
  assert.deepEqual(ids, [doc.blocks[1].id, doc.blocks[2].id]);
  for (const id of ids) assert.ok(typeof id === 'string' && id !== '' && !OLD_IDS.includes(id), id);
  assert.notEqual(ids[0], ids[1]);
  assert.deepEqual(notices, []);
});

test('insert-markdown before a block and at the end put the blocks there', async () => {
  const before = await apply([{ op: 'insert-markdown', before: 'use-p', markdown: 'First.' }]);
  assert.equal(before.isError, undefined);
  assert.equal(before.structuredContent.doc.blocks[6].type, 'paragraph');
  assert.deepEqual(before.structuredContent.doc.blocks[7], DOC.blocks[6]);
  const end = await apply([{ op: 'insert-markdown', at: 'end', markdown: 'Last.' }]);
  assert.equal(end.structuredContent.doc.blocks.length, DOC.blocks.length + 1);
  assert.equal(end.structuredContent.doc.blocks.at(-1).id, end.structuredContent.imported[0].ids[0]);
});

test('replace-section #install keeps the heading and its id and swaps its paragraphs', async () => {
  const reply = await apply([{ op: 'replace-section', anchor: '#install', markdown: 'Run the installer.\n\nThen restart.\n' }]);
  assert.equal(reply.isError, undefined, JSON.stringify(reply.structuredContent));
  const { doc, imported } = reply.structuredContent;
  assert.deepEqual(doc.blocks.slice(0, 3), DOC.blocks.slice(0, 3));
  assert.deepEqual(doc.blocks.slice(3, 5).map((b) => b.type), ['paragraph', 'paragraph']);
  assert.deepEqual(doc.blocks.slice(5), DOC.blocks.slice(5));
  assert.ok(!doc.blocks.some((b) => b.id === 'step-1' || b.id === 'step-2'));
  assert.deepEqual(imported[0].ids, [doc.blocks[3].id, doc.blocks[4].id]);
});

test('replace-section with keep_heading false swaps the heading too', async () => {
  const reply = await apply([{ op: 'replace-section', anchor: 'install', keep_heading: false, markdown: '## Set up\n\nDone.' }]);
  const { doc } = reply.structuredContent;
  assert.deepEqual(doc.blocks.slice(2, 4).map((b) => b.type), ['heading', 'paragraph']);
  assert.ok(!doc.blocks.some((b) => b.id === 'install'));
  assert.deepEqual(doc.blocks.slice(4), DOC.blocks.slice(5));
});

test('a portabledoc fence the import keeps as code reports its notice, its path in the doc', async () => {
  const markdown = '```portabledoc\n[{"type": "divider"\n```\n';
  const reply = await apply([{ op: 'insert-markdown', at: 'end', markdown }]);
  assert.equal(reply.isError, undefined, JSON.stringify(reply.structuredContent));
  const { doc, imported } = reply.structuredContent;
  assert.equal(doc.blocks.at(-1).type, 'code');
  const [notice] = imported[0].notices;
  assert.equal(notice.code, 'fence_not_json');
  assert.equal(notice.path, `/blocks/${DOC.blocks.length}`);
});

test('a bad anchor refuses the whole batch with block_not_found', async () => {
  const reply = await apply([
    { op: 'insert-markdown', at: 'end', markdown: 'Kept?' },
    { op: 'replace-section', anchor: '#nowhere', markdown: 'x' },
  ]);
  assert.equal(reply.isError, true);
  const { ok, index, error } = reply.structuredContent;
  assert.equal(ok, false);
  assert.equal(index, 1);
  assert.equal(error.code, 'block_not_found');
  assert.equal(error.target, '#nowhere');
  assert.equal(error.op, 'replace-section');
  const after = await apply([{ op: 'insert-markdown', after: 'missing-block', markdown: 'x' }]);
  assert.equal(after.structuredContent.error.code, 'block_not_found');
});

test('replace-section on a paragraph is type_mismatch; bad fields are invalid_op with a reason', async () => {
  const para = await apply([{ op: 'replace-section', anchor: 'step-1', markdown: 'x' }]);
  assert.equal(para.structuredContent.error.code, 'type_mismatch');
  for (const op of [
    { op: 'insert-markdown', at: 'start', markdown: 'x' },
    { op: 'insert-markdown', after: 'intro', before: 'usage', markdown: 'x' },
    { op: 'insert-markdown', at: 'end', markdown: 7 },
    { op: 'insert-markdown', at: 'end', markdown: '   \n' },
    { op: 'replace-section', anchor: 'install', markdown: 'x', keep_heading: 'no' },
  ]) {
    const reply = await apply([op]);
    assert.equal(reply.structuredContent.error.code, 'invalid_op', JSON.stringify(op));
    assert.equal(typeof reply.structuredContent.error.reason, 'string');
  }
});

test('portable-doc apply with the same ops file gives the same doc', async () => {
  const ops = [
    { op: 'insert-markdown', after: '#intro', markdown: '## Setup\n\n- one\n- two\n' },
    { op: 'replace-section', anchor: '#install', markdown: 'Run the installer.\n\nThen restart.\n' },
  ];
  const mcp = await apply(ops);
  assert.equal(mcp.isError, undefined);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ops-markdown-'));
  try {
    const file = path.join(dir, 'doc.json');
    const opsFile = path.join(dir, 'ops.json');
    fs.writeFileSync(file, JSON.stringify(DOC));
    fs.writeFileSync(opsFile, JSON.stringify(ops));
    const r = { stdout: '', stderr: '' };
    const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
    const status = await main(['apply', file, '--ops', opsFile, '--json'], io);
    assert.equal(status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.deepEqual(out.doc, mcp.structuredContent.doc);
    assert.deepEqual(out.imported, mcp.structuredContent.imported);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
