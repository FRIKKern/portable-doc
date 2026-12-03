import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseConfig } from './config.js';
import { frame, framer, server } from './lsp-core.js';

/** An in-process portable-doc lsp: send, ask (the reply to a request), and every message it sent. */
function client() {
  const seen = [];
  const decode = framer((m) => seen.push(m));
  const lsp = server((text) => decode(Buffer.from(text)), 'test');
  let id = 0;
  return {
    send: (m) => lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m }))),
    ask(method, params) {
      const n = ++id;
      lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', id: n, method, params })));
      return seen.find((m) => m.id === n);
    },
    seen,
  };
}

/** A folder that stops the config search (a .git in it), with a portable-doc.json of `config` when given. */
function folder(config) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-save-')));
  fs.mkdirSync(path.join(dir, '.git'));
  if (config !== undefined) fs.writeFileSync(path.join(dir, 'portable-doc.json'), config);
  return dir;
}

// Laid out on one line, a toc listing nothing, and an h2 then an h4.
const messy = '{"blocks":[{"type":"heading","level":2,"text":"Harbour notes"},{"type":"toc","items":[]},{"type":"heading","level":4,"text":"Mooring"},   {"type":"paragraph","text":"Tie up at the east pier."}]}';
const tidy = `${JSON.stringify(
  {
    blocks: [
      { type: 'heading', level: 2, text: 'Harbour notes' },
      { type: 'toc', items: [{ text: 'Harbour notes', level: 2, anchor: 'harbour-notes' }, { text: 'Mooring', level: 3, anchor: 'mooring' }] },
      { type: 'heading', level: 3, text: 'Mooring' },
      { type: 'paragraph', text: 'Tie up at the east pier.' },
    ],
  },
  null,
  2,
)}\n`;

/** The text after applying LSP TextEdits that each replace the whole of `text`, in order. */
const applied = (text, edits) => edits.reduce((_, e) => e.newText, text);

/** willSaveWaitUntil's edits for `text` saved as guide.json in `dir`, and initialize's sync capability. */
function save(dir, text) {
  const lsp = client();
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const init = lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
  const reply = lsp.ask('textDocument/willSaveWaitUntil', { textDocument: { uri }, reason: 1 });
  return { sync: init.result.capabilities.textDocumentSync, edits: reply.result, lsp, uri };
}

test('with onSave format, toc and fix, a save gives the format layout, a fresh toc and the h4 as an h3', () => {
  const dir = folder('{ "lsp": { "onSave": ["format", "toc", "fix"] } }');
  const { sync, edits } = save(dir, messy);
  assert.deepEqual(sync, { openClose: true, change: 1, willSaveWaitUntil: true }, 'advertised when the config asks');
  assert.equal(edits.length, 1);
  assert.deepEqual(edits[0].range.start, { line: 0, character: 0 });
  assert.equal(applied(messy, edits), tidy);
  assert.deepEqual(save(dir, tidy).edits, [], 'a tidy doc gets no edits');
});

test('each step alone does only its own part', () => {
  const only = (steps) => applied(messy, save(folder(JSON.stringify({ lsp: { onSave: steps } })), messy).edits);
  assert.equal(only(['format']), `${JSON.stringify(JSON.parse(messy), null, 2)}\n`, 'format only lays it out');
  const fixed = JSON.parse(only(['fix']));
  assert.deepEqual([fixed.blocks[1].items, fixed.blocks[2].level], [[], 3], 'fix only fixes the heading');
  const tocked = JSON.parse(only(['toc']));
  assert.deepEqual([tocked.blocks[1].items.map((i) => i.level), tocked.blocks[2].level], [[2, 4], 4], 'toc only refreshes the toc');
});

test('no config, no onSave, a bad config or a doc that does not parse: no edits, and none advertised', () => {
  for (const config of [undefined, '{ "lint": {} }', '{ "lsp": { "onSave": ["format"] ']) {
    const { sync, edits } = save(folder(config), messy);
    assert.equal(sync, 1, `not advertised for ${config}`);
    assert.deepEqual(edits, [], `no edits for ${config}`);
  }
  const dir = folder('{ "lsp": { "onSave": ["format", "toc", "fix"] } }');
  assert.deepEqual(save(dir, '{"blocks": [').edits, []);
  assert.deepEqual(save(dir, '{"title": "not a doc"}').edits, []);
  assert.deepEqual(save(dir, '{"blocks":[{"type":"paragraph","text":"a","text":"b"}]}').edits, [], 'a repeated key a rewrite would drop');
});

test('the config is read again on save, and registration follows it when the editor allows', () => {
  const dir = folder();
  const lsp = client();
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const configUri = pathToFileURL(path.join(dir, 'portable-doc.json')).href;
  lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: { textDocument: { synchronization: { dynamicRegistration: true } } } });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: messy } } });
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "lsp": { "onSave": ["format", "toc", "fix"] } }');
  lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: configUri, type: 1 }] } });
  const on = lsp.seen.find((m) => m.method === 'client/registerCapability' && m.params.registrations[0].method === 'textDocument/willSaveWaitUntil');
  assert.ok(on, 'registered once the config asks');
  assert.equal(applied(messy, lsp.ask('textDocument/willSaveWaitUntil', { textDocument: { uri }, reason: 1 }).result), tidy);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{}');
  lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: configUri, type: 2 }] } });
  assert.ok(lsp.seen.find((m) => m.method === 'client/unregisterCapability'), 'unregistered once it does not');
  assert.deepEqual(lsp.ask('textDocument/willSaveWaitUntil', { textDocument: { uri }, reason: 1 }).result, []);
});

test('lsp.onSave is checked strictly', () => {
  assert.deepEqual(parseConfig({ lsp: { onSave: ['fix', 'format'] } }).lsp, { onSave: ['fix', 'format'] });
  assert.deepEqual(parseConfig({}).lsp, {});
  for (const lsp of [[], { onSave: 'format' }, { onSave: ['lint'] }, { onSave: ['toc', 'toc'] }, { onsave: [] }]) {
    assert.throws(() => parseConfig({ lsp }), /lsp/, JSON.stringify(lsp));
  }
});
