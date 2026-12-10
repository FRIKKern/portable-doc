import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { ordered } from './lsp-tags.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response, tell(method, params) notifies. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => {
    if (m.id !== undefined && waiting.has(m.id)) waiting.get(m.id)(m);
  }));
  let id = 0;
  return {
    kill: () => child.kill(),
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    tell: (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params })),
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
  };
}

const text = (value) => ({ type: 'text', value });
const tag = (name) => ({ type: 'tag', name });
const para = (...content) => ({ type: 'paragraph', content });

// ops in 3 docs (Gamma uses it twice, counted once), Ops in 1, ops/oncall in 1.
function workspace() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-tags-')));
  const docs = {
    'alpha.json': { title: 'Alpha', meta: { tags: ['ops'] }, blocks: [para(text('Call #'))] },
    'beta.json': { title: 'Beta', blocks: [para(text('See '), tag('ops'))] },
    'notes/gamma.json': { title: 'Gamma', meta: { tags: ['ops'] }, blocks: [para(tag('ops'))] },
    'delta.json': { title: 'Delta', meta: { tags: ['Ops'] }, blocks: [para(text('Paged.'))] },
    'echo.json': { title: 'Echo', blocks: [para(tag('ops/oncall'))] },
  };
  for (const [name, doc] of Object.entries(docs)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
  }
  return dir;
}

/** The position just after `after` on the first line holding it. */
function positionOf(source, after) {
  const lines = source.split('\n');
  const line = lines.findIndex((l) => l.includes(after));
  return { line, character: lines[line].indexOf(after) + after.length };
}

test('a nested tag comes right after its parent, the rest most used first', { timeout: LSP_TIMEOUT_MS }, () => {
  const tags = new Map([['b', [1]], ['a', [1, 2]], ['a/x', [1]], ['a/x/y', [1, 2, 3]], ['c/z', [1]]]);
  assert.deepEqual(ordered(tags).map((r) => r.tag), ['a', 'a/x', 'a/x/y', 'b', 'c/z']);
});

test('lsp completes #tags and meta.tags from the folder with doc counts, and hovers a tag with its docs and similar tags', { timeout: LSP_TIMEOUT_MS }, async (t) => {
  const dir = workspace();
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  const lsp = client();
  t.after(() => lsp.kill());
  await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  for (const name of ['alpha.json', 'beta.json', 'delta.json']) lsp.tell('textDocument/didOpen', { textDocument: { uri: uri(name), languageId: 'json', version: 1, text: read(name) } });

  // After # in a text value: ops first with its count, ops/oncall right after it, then Ops.
  const alpha = read('alpha.json');
  const afterHash = positionOf(alpha, '"Call #');
  const inText = (await lsp.ask('textDocument/completion', { textDocument: { uri: uri('alpha.json') }, position: afterHash })).result;
  assert.deepEqual(inText.items.map((i) => [i.label, i.detail]), [['ops', '3 docs'], ['ops/oncall', '1 doc'], ['Ops', '1 doc']]);
  assert.deepEqual(inText.items[0].textEdit, { range: { start: afterHash, end: afterHash }, newText: 'ops' });

  // Hover on the #ops node: its three docs as links, and Ops as a similar tag.
  const beta = read('beta.json');
  const onOps = positionOf(beta, '"name": "o');
  const hover = (await lsp.ask('textDocument/hover', { textDocument: { uri: uri('beta.json') }, position: onOps })).result;
  const shown = hover.contents.value;
  assert.match(shown, /#ops\*\*: used in 3 docs/);
  for (const [title, name] of [['Alpha', 'alpha.json'], ['Beta', 'beta.json'], ['Gamma', 'notes/gamma.json']]) assert.ok(shown.includes(`- [${title}](${uri(name)})`), `${title} is linked in: ${shown}`);
  assert.ok(!shown.includes('Delta') && !shown.includes('Echo'), shown);
  assert.match(shown, /^also used: Ops$/m);

  // Inside meta.tags: the same tags, the typed string replaced.
  const delta = read('delta.json');
  const lines = delta.split('\n');
  const tagLine = lines.findIndex((l) => l.trim() === '"Ops"');
  const opening = { line: tagLine, character: lines[tagLine].indexOf('"Ops"') + 1 };
  const inMeta = (await lsp.ask('textDocument/completion', { textDocument: { uri: uri('delta.json') }, position: opening })).result;
  assert.deepEqual(inMeta.items.map((i) => [i.label, i.detail]), [['ops', '3 docs'], ['ops/oncall', '1 doc'], ['Ops', '1 doc']]);
  assert.deepEqual(inMeta.items[0].textEdit, { range: { start: opening, end: opening }, newText: 'ops' });

  // A doc typed into the folder counts from the next change.
  const typed = JSON.stringify({ title: 'Delta', meta: { tags: ['ops'] }, blocks: [] }, null, 2);
  lsp.tell('textDocument/didChange', { textDocument: { uri: uri('delta.json'), version: 2 }, contentChanges: [{ text: typed }] });
  const again = (await lsp.ask('textDocument/completion', { textDocument: { uri: uri('alpha.json') }, position: afterHash })).result;
  assert.deepEqual(again.items.map((i) => [i.label, i.detail]), [['ops', '4 docs'], ['ops/oncall', '1 doc']]);
  await lsp.close();
});
