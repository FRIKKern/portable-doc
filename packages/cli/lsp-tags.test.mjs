// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp's tag completion and hover (lsp-tags.js), over the stdio server, in a folder using ops (3 docs),
// Ops (1) and ops/oncall (1): after # in a text value and inside meta.tags it offers ops first with its count and
// ops/oncall right after it; hover on #ops lists its docs and names Ops as similar.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) gives the reply, tell(method, params) notifies, close() shuts it down; kill() ends it on a failure. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'ignore'] });
  const waiting = new Map();
  const exited = new Promise((resolve) => child.on('exit', resolve));
  child.stdout.on('data', framer((m) => m.id !== undefined && m.method === undefined && waiting.get(m.id)?.(m)));
  let id = 0;
  return {
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    tell: (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params })),
    async close() {
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      return exited;
    },
    kill: () => child.exitCode === null && child.signalCode === null && child.kill(),
  };
}

const doc = (tags, nodes = []) => JSON.stringify({ meta: { tags }, blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'On call. ' }, ...nodes.map((name) => ({ type: 'tag', name }))] }] });
const metaLine = (tags) => `  "meta": { "tags": [${tags}] },`;
const blockLine = (value) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "${value}" }, { "type": "tag", "name": "ops" }] }`;
const notes = (tags, value) => ['{', metaLine(tags), '  "blocks": [', blockLine(value), '  ]', '}'].join('\n');

test('lsp completes #tags and meta.tags from the folder, most used first with counts, and hovers a tag with its docs and similar tags', { timeout: 60_000 }, async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-tags-')));
  const lsp = client();
  t.after(() => {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(dir, 'a.json'), doc(['ops']));
  fs.writeFileSync(path.join(dir, 'b.json'), doc([], ['ops']));
  fs.writeFileSync(path.join(dir, 'd.json'), doc(['Ops']));
  fs.writeFileSync(path.join(dir, 'e.json'), doc([], ['ops/oncall']));
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, notes('', 'see'));
  const uri = pathToFileURL(file).href;
  const link = (name) => `- [${name}](${pathToFileURL(path.join(dir, name)).href})`;

  await lsp.ask('initialize', { processId: null, workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'docs' }], capabilities: {} });
  lsp.tell('initialized', {});
  let version = 1;
  lsp.tell('textDocument/didOpen', { textDocument: { uri, languageId: 'json', version, text: notes('""', 'see #o') } });
  const change = (text) => lsp.tell('textDocument/didChange', { textDocument: { uri, version: ++version }, contentChanges: [{ text }] });
  const at = async (method, line, character) => (await lsp.ask(method, { textDocument: { uri }, position: { line, character } })).result;
  const rows = (list) => list.items.map((i) => [i.label, i.detail]);

  // After # in a text value: ops (a.json, b.json and this doc) first, ops/oncall right after it, then Ops.
  const hash = blockLine('see #o').indexOf('#o');
  const inText = await at('textDocument/completion', 3, hash + 2);
  assert.deepEqual(rows(inText), [
    ['ops', '3 docs'],
    ['ops/oncall', '1 doc'],
    ['Ops', '1 doc'],
  ]);
  assert.deepEqual(inText.items[0].textEdit, { range: { start: { line: 3, character: hash + 1 }, end: { line: 3, character: hash + 2 } }, newText: 'ops' });

  // Inside meta.tags: the same list, written between the quotes.
  const quote = metaLine('""').indexOf('""');
  const inMeta = await at('textDocument/completion', 1, quote + 1);
  assert.deepEqual(rows(inMeta), rows(inText));
  assert.deepEqual(inMeta.items[0].textEdit, { range: { start: { line: 1, character: quote + 1 }, end: { line: 1, character: quote + 1 } }, newText: 'ops' });

  // No # typed in the text: no tags offered.
  change(notes('""', 'see'));
  assert.equal(await at('textDocument/completion', 3, blockLine('see').indexOf('see') + 3), null);

  // Hover on the #ops node: its count, each doc as a link, and Ops as similar; d.json uses Ops, not ops.
  const node = (await at('textDocument/hover', 3, blockLine('see').indexOf('"ops"') + 2)).contents.value;
  assert.match(node, /^\*\*#ops\*\*: used in 3 docs$/m);
  for (const name of ['a.json', 'b.json', 'notes.json']) assert.ok(node.includes(link(name)), `${name} in ${node}`);
  assert.ok(!node.includes('d.json'), node);
  assert.match(node, /^also used: Ops$/m);

  // Hover on a meta.tags entry reads the same, from the doc's new text.
  change(notes('"Ops"', 'see'));
  const entry = (await at('textDocument/hover', 1, metaLine('"Ops"').indexOf('"Ops"') + 2)).contents.value;
  assert.match(entry, /^\*\*#Ops\*\*: used in 2 docs$/m);
  for (const name of ['d.json', 'notes.json']) assert.ok(entry.includes(link(name)), `${name} in ${entry}`);
  assert.match(entry, /^also used: ops$/m);

  assert.equal(await lsp.close(), 0);
});
