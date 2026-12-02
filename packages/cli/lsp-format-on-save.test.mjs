import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tocItems } from './commands/toc.js';
import { frame, framer, lintOptions } from './lsp-core.js';
import { onSaveFor, saveEdits } from './lsp-save.js';
import { jsonText } from './shared.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** A fresh folder, its own git root so no portable-doc.json above it counts, with `config` written as portable-doc.json when given. */
const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
function folder(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-save-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, '.git'));
  if (config !== undefined) fs.writeFileSync(path.join(dir, 'portable-doc.json'), typeof config === 'string' ? config : JSON.stringify(config));
  return dir;
}

/** portable-doc lsp as a child: request(method, params) for its reply, notify, next(predicate) for a message it sends, stop(). */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const seen = [];
  const waiting = [];
  child.stdout.on(
    'data',
    framer((m) => {
      const at = waiting.findIndex((w) => w.match(m));
      if (at === -1) seen.push(m);
      else waiting.splice(at, 1)[0].resolve(m);
    }),
  );
  const next = (match) => {
    const at = seen.findIndex(match);
    if (at !== -1) return Promise.resolve(seen.splice(at, 1)[0]);
    return new Promise((resolve) => waiting.push({ match, resolve }));
  };
  const notify = (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params }));
  let id = 0;
  const request = (method, params) => {
    const mine = ++id;
    child.stdin.write(frame({ jsonrpc: '2.0', id: mine, method, params }));
    return next((m) => m.id === mine && m.method === undefined);
  };
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return { request, notify, next, stop: async () => (await request('shutdown'), notify('exit'), exited) };
}

/** `text` with LSP TextEdits applied, last first. */
function apply(text, edits) {
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  return [...edits].sort((a, b) => at(b.range.start) - at(a.range.start)).reduce((t, e) => t.slice(0, at(e.range.start)) + e.newText + t.slice(at(e.range.end)), text);
}

// Badly laid out, a stale toc, and a heading that jumps from h2 to h4.
const messy = '{"blocks":[ {"type":"toc","items":[]},\n {"type":"heading","level":2,"text":"Moorings"},   {"type":"heading","level":4,"text":"Fees"},\n\t{"type":"callout","text":"Pay at the harbour office."}]}';
const tidyBlocks = [
  { type: 'toc', items: [] },
  { type: 'heading', level: 2, text: 'Moorings' },
  { type: 'heading', level: 3, text: 'Fees' },
  { type: 'callout', text: 'Pay at the harbour office.' },
];
tidyBlocks[0].items = tocItems(tidyBlocks);
const tidy = jsonText({ blocks: tidyBlocks });

test('saveEdits with format, toc and fix gives the canonical layout, a fresh toc and an h3; nothing asked, bad JSON or tidy already gives none', () => {
  const options = lintOptions(null);
  assert.equal(tidyBlocks[0].items.length, 2);
  assert.equal(apply(messy, saveEdits(messy, ['format', 'toc', 'fix'], options)), tidy);
  assert.deepEqual(saveEdits(messy, [], options), []);
  assert.deepEqual(saveEdits('{"blocks": [', ['format', 'toc', 'fix'], options), []);
  assert.deepEqual(saveEdits(tidy, ['format', 'toc', 'fix'], options), []);
  // Only fix: the h3 and the layout fix-all writes, the toc left stale.
  const fixed = JSON.parse(apply(messy, saveEdits(messy, ['fix'], options)));
  assert.equal(fixed.blocks[2].level, 3);
  assert.deepEqual(fixed.blocks[0].items, []);
  // Only toc on a doc with no toc block, already laid out: no edit.
  const plain = jsonText({ blocks: tidyBlocks.slice(1) });
  assert.deepEqual(saveEdits(plain, ['toc'], options), []);
});

test('onSaveFor reads lsp.onSave from portable-doc.json; none without one or with bad JSON, and a wrong value is refused', () => {
  assert.deepEqual(onSaveFor(path.join(folder({ lsp: { onSave: ['toc', 'fix'] } }), 'a.json')), ['toc', 'fix']);
  assert.deepEqual(onSaveFor(path.join(folder(), 'a.json')), []);
  assert.deepEqual(onSaveFor(path.join(folder('{"lsp": '), 'a.json')), []);
  assert.deepEqual(onSaveFor(path.join(folder({ lsp: { onSave: ['lint'] } }), 'a.json')), []);
  assert.deepEqual(onSaveFor(path.join(folder({ lsp: { onSave: ['fix', 'fix'] } }), 'a.json')), []);
  assert.deepEqual(onSaveFor(path.join(folder({ lsp: { onFormat: [] } }), 'a.json')), []);
});

/** One lsp run on a doc in `dir`: the initialize result and the willSaveWaitUntil reply's edits. */
async function save(dir, text) {
  const uri = pathToFileURL(path.join(dir, 'notes.json')).href;
  const lsp = client();
  const init = await lsp.request('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  lsp.notify('initialized', {});
  lsp.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'json', version: 1, text } });
  const edits = (await lsp.request('textDocument/willSaveWaitUntil', { textDocument: { uri }, reason: 1 })).result;
  assert.equal(await lsp.stop(), 0);
  return { sync: init.result.capabilities.textDocumentSync, edits };
}

test('lsp willSaveWaitUntil: with onSave ["format", "toc", "fix"] the edits tidy the doc; no config or bad JSON gives none', async () => {
  const asked = await save(folder({ lsp: { onSave: ['format', 'toc', 'fix'] } }), messy);
  assert.deepEqual(asked.sync, { openClose: true, change: 1, willSaveWaitUntil: true });
  assert.equal(apply(messy, asked.edits), tidy);

  const none = await save(folder(), messy);
  assert.equal(none.sync, 1);
  assert.deepEqual(none.edits, []);

  const badConfig = await save(folder('{"lsp": {'), messy);
  assert.equal(badConfig.sync, 1);
  assert.deepEqual(badConfig.edits, []);

  const badDoc = await save(folder({ lsp: { onSave: ['format', 'toc', 'fix'] } }), '{"blocks": [ {"type"');
  assert.deepEqual(badDoc.edits, []);
});

test('lsp registers willSaveWaitUntil while portable-doc.json asks, and drops it when the file changes to not ask', async () => {
  const dir = folder({ lsp: { onSave: ['format'] } });
  const lsp = client();
  const capabilities = { textDocument: { synchronization: { dynamicRegistration: true } }, workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } };
  const init = await lsp.request('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities });
  assert.equal(init.result.capabilities.textDocumentSync, 1);
  lsp.notify('initialized', {});
  const on = await lsp.next((m) => m.method === 'client/registerCapability' && m.params.registrations[0].method === 'textDocument/willSaveWaitUntil');
  assert.deepEqual(on.params.registrations[0].registerOptions, { documentSelector: [{ pattern: '**/*.json' }] });
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{}');
  lsp.notify('workspace/didChangeWatchedFiles', { changes: [{ uri: pathToFileURL(path.join(dir, 'portable-doc.json')).href, type: 2 }] });
  const off = await lsp.next((m) => m.method === 'client/unregisterCapability');
  assert.deepEqual(off.params.unregisterations, [{ id: 'portable-doc-save', method: 'textDocument/willSaveWaitUntil' }]);
  assert.equal(await lsp.stop(), 0);
});
