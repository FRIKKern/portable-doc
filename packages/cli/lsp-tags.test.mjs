// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: request(method, params) for its reply, send(message), and stop() for its exit code. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return { request, send, stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited) };
}

const tagged = (meta, nodes = []) => JSON.stringify({ meta: { tags: meta }, blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'On call. ' }, ...nodes.map((name) => ({ type: 'tag', name }))] }] });
const metaLine = (tags) => `  "meta": { "tags": [${tags}] },`;
const blockLine = (value) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "${value}" }, { "type": "tag", "name": "ops" }] }`;
const docText = (tags, value) => ['{', metaLine(tags), '  "blocks": [', blockLine(value), '  ]', '}'].join('\n');

test('lsp completes #tags and meta.tags from the folder, most used first with counts, and hovers a tag with its docs and similar tags', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-tags-')));
  fs.writeFileSync(path.join(dir, 'a.json'), tagged(['ops']));
  fs.writeFileSync(path.join(dir, 'b.json'), tagged([], ['ops']));
  fs.writeFileSync(path.join(dir, 'd.json'), tagged(['Ops']));
  fs.writeFileSync(path.join(dir, 'e.json'), tagged([], ['ops/oncall']));
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, docText('', 'see'));
  const uri = pathToFileURL(file).href;

  const lsp = client();
  await lsp.request('initialize', { processId: null, workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'docs' }], capabilities: {} });
  let version = 1;
  const show = (text) => {
    lsp.send({ method: version === 1 ? 'textDocument/didOpen' : 'textDocument/didChange', params: version === 1 ? { textDocument: { uri, languageId: 'json', version, text } } : { textDocument: { uri, version }, contentChanges: [{ text }] } });
    version++;
  };
  const ask = async (method, line, character) => (await lsp.request(method, { textDocument: { uri }, position: { line, character } })).result;
  const rows = (list) => list.items.map((i) => [i.label, i.detail]);

  // After # in a text value: ops (here, a.json, b.json) first, its nested ops/oncall right after it, then Ops.
  show(docText('""', 'see #o'));
  const hashAt = blockLine('see #o').indexOf('#o');
  const inText = await ask('textDocument/completion', 3, hashAt + 2);
  assert.deepEqual(rows(inText), [
    ['ops', '3 docs'],
    ['ops/oncall', '1 doc'],
    ['Ops', '1 doc'],
  ]);
  assert.deepEqual(inText.items[0].textEdit, { range: { start: { line: 3, character: hashAt + 1 }, end: { line: 3, character: hashAt + 2 } }, newText: 'ops' });

  // Inside meta.tags: the same list, the typed entry replaced.
  const quote = metaLine('""').indexOf('""');
  const inMeta = await ask('textDocument/completion', 1, quote + 1);
  assert.deepEqual(rows(inMeta), rows(inText));
  assert.deepEqual(inMeta.items[0].textEdit.range, { start: { line: 1, character: quote + 1 }, end: { line: 1, character: quote + 1 } });

  // No # typed: no tags.
  show(docText('""', 'see'));
  assert.equal(await ask('textDocument/completion', 3, blockLine('see').indexOf('see') + 3), null);

  // Hover on a tag node: how many docs, each as a link, and Ops as similar.
  const name = blockLine('see').indexOf('"ops"') + 2;
  const node = (await ask('textDocument/hover', 3, name)).contents.value;
  assert.match(node, /^\*\*#ops\*\*: used in 3 docs$/m);
  for (const doc of ['a.json', 'b.json', 'notes.json']) assert.ok(node.includes(`- [${doc}](${pathToFileURL(path.join(dir, doc)).href})`), `${doc} in ${node}`);
  assert.ok(!node.includes('d.json'));
  assert.match(node, /^also used: Ops$/m);

  // Hover on a meta.tags entry reads the same.
  show(docText('"Ops"', 'see'));
  const entry = (await ask('textDocument/hover', 1, metaLine('"Ops"').indexOf('"Ops"') + 2)).contents.value;
  assert.match(entry, /used in 2 docs/);
  assert.match(entry, /^also used: ops$/m);

  assert.equal(await lsp.stop(), 0);
});
