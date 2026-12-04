// MCP format with headings: every heading shifted so the doc's highest sits at that level and jumps
// closed, the text portable-doc format --headings writes for the same doc, ids and order kept; with
// docs, the same per doc. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const heading = (id, level, value) => ({ id, type: 'heading', level, content: [{ type: 'text', value }] });
const para = (id, value) => ({ id, type: 'paragraph', content: [{ type: 'text', value }] });
// An h1 with an h3 under it: a jump of two.
const merged = () => ({ title: 'Harbour', blocks: [heading('top', 1, 'Harbour guide'), para('intro', 'Pack water.'), heading('fees', 3, 'Fees')] });

const format = async (args) => (await callTool({}, 'format', args)).structuredContent;
const levels = (doc) => doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.id, b.level]);

/** What portable-doc format <file> ...flags prints for `doc` written as a file. */
async function cli(doc, ...flags) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-format-headings-'));
  try {
    const file = path.join(dir, 'harbour.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    let stdout = '';
    const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await main(['format', file, ...flags], io), 0);
    return stdout;
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

test('headings 2 puts an h1 with an h3 under it at 2 and 3, as format --headings 2 writes it', async () => {
  const reply = await format({ doc: merged(), headings: 2 });
  assert.deepEqual(levels(reply.doc), [['top', 2], ['fees', 3]]);
  assert.deepEqual(reply.doc.blocks.map((b) => b.id), ['top', 'intro', 'fees']);
  assert.equal(reply.changed, true);
  assert.equal(reply.text, await cli(merged(), '--canonical', '--headings', '2'));
  assert.deepEqual(JSON.parse(reply.text), reply.doc);
  const plain = await format({ doc: merged(), headings: 2, canonical: false });
  assert.equal(plain.text, await cli(merged(), '--headings', '2'));
});

test('the doc sent is left as it was, and without headings the reply has no doc', async () => {
  const doc = merged();
  await format({ doc, headings: 4 });
  assert.deepEqual(doc, merged());
  const reply = await format({ doc });
  assert.deepEqual(Object.keys(reply), ['text', 'changed']);
  assert.equal(reply.text, await cli(merged(), '--canonical'));
});

test('a level past 6 stays 6, and a doc without headings is laid out unchanged', async () => {
  assert.deepEqual(levels((await format({ doc: merged(), headings: 5 })).doc), [['top', 5], ['fees', 6]]);
  const flat = { blocks: [para('intro', 'Pack water.')] };
  assert.deepEqual((await format({ doc: flat, headings: 2 })).doc, flat);
});

test('docs shifts each doc on its own, sorted by name', async () => {
  const deep = { blocks: [heading('a', 3, 'Tides'), heading('b', 5, 'Neap')] };
  const reply = await format({ docs: [{ name: 'b.json', doc: deep }, { name: 'a.json', doc: merged() }], headings: 1 });
  assert.deepEqual(reply.docs.map((d) => d.name), ['a.json', 'b.json']);
  assert.deepEqual(levels(reply.docs[0].doc), [['top', 1], ['fees', 2]]);
  assert.deepEqual(levels(reply.docs[1].doc), [['a', 1], ['b', 2]]);
  assert.equal(reply.docs[0].text, await cli(merged(), '--canonical', '--headings', '1'));
});

test('headings 9, 0 or 2.5, and doc with docs, are InvalidParams', async () => {
  for (const headings of [9, 0, 2.5]) {
    await assert.rejects(callTool({}, 'format', { doc: merged(), headings }), (e) => e.code === ErrorCode.InvalidParams && /headings/.test(e.message));
  }
  await assert.rejects(callTool({}, 'format', { doc: merged(), docs: [{ name: 'a.json', doc: merged() }] }), (e) => e.code === ErrorCode.InvalidParams && /doc and docs/.test(e.message));
  await assert.rejects(callTool({}, 'format', {}), (e) => e.code === ErrorCode.InvalidParams);
});
