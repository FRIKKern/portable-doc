import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseConfig } from './config.js';
import { tocItems } from './commands/toc.js';
import { frame, framer, lintOptions, server } from './lsp-core.js';
import { willSaveEdits } from './lsp-on-save.js';
import { jsonText } from './shared.js';

// A doc on one line, its toc listing a heading it no longer has, and an h4 straight after an h2.
const messy = JSON.stringify({
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'toc', items: [{ text: 'Old', level: 2, anchor: 'old' }] },
    { type: 'paragraph', text: 'Install it.' },
    { type: 'heading', level: 4, text: 'Details' },
    { type: 'paragraph', text: 'Run it.' },
  ],
});

/** A folder that is a git root, with `config` as its portable-doc.json (a string as it is, undefined for none), and the doc's path in it. */
function folder(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-on-save-'));
  fs.mkdirSync(path.join(dir, '.git'));
  if (config !== undefined) fs.writeFileSync(path.join(dir, 'portable-doc.json'), typeof config === 'string' ? config : JSON.stringify(config));
  return { dir, file: path.join(dir, 'guide.json') };
}

const saved = (text, file) => willSaveEdits(text, file, lintOptions(file));

test('willSaveWaitUntil with onSave format, toc and fix lays the doc out, refreshes its toc and fixes the heading jump', () => {
  const { file } = folder({ lsp: { onSave: ['format', 'toc', 'fix'] } });
  const edits = saved(messy, file);
  assert.equal(edits.length, 1);
  assert.deepEqual(edits[0].range, { start: { line: 0, character: 0 }, end: { line: 0, character: messy.length } });
  const doc = JSON.parse(edits[0].newText);
  assert.equal(edits[0].newText, jsonText(doc), 'the layout format writes');
  assert.equal(doc.blocks[3].level, 3, 'the h4 after an h2 is an h3');
  assert.deepEqual(doc.blocks[1].items, tocItems(doc.blocks), 'the toc lists the headings as they are after the fix');
  assert.deepEqual(doc.blocks[1].items.map((i) => [i.text, i.level]), [['Setup', 2], ['Details', 3]]);
  assert.deepEqual(saved(edits[0].newText, file), [], 'a tidy doc gets no edit');
});

test('willSaveWaitUntil does only the steps onSave lists', () => {
  const { file } = folder({ lsp: { onSave: ['format'] } });
  const [edit] = saved(messy, file);
  assert.equal(edit.newText, jsonText(JSON.parse(messy)), 'laid out, nothing else changed');
  const fixOnly = folder({ lsp: { onSave: ['fix'] } }).file;
  const [fixed] = saved(messy, fixOnly);
  const doc = JSON.parse(fixed.newText);
  assert.equal(doc.blocks[3].level, 3);
  assert.deepEqual(doc.blocks[1].items, [{ text: 'Old', level: 2, anchor: 'old' }], 'the toc is left as it is');
});

test('willSaveWaitUntil gives no edit without onSave, with a bad portable-doc.json, or for a doc that does not parse', () => {
  assert.deepEqual(saved(messy, folder(undefined).file), [], 'no config');
  assert.deepEqual(saved(messy, folder({ lint: {} }).file), [], 'a config without lsp.onSave');
  assert.deepEqual(saved(messy, folder('{"lsp": {"onSave": ["format"]').file), [], 'bad JSON in the config');
  assert.deepEqual(saved(messy, folder({ lsp: { onSave: ['format', 'lint'] } }).file), [], 'a config with an unknown step');
  const { file } = folder({ lsp: { onSave: ['format', 'toc', 'fix'] } });
  assert.deepEqual(saved('{"blocks": [{"type": "paragraph",', file), [], 'a doc that does not parse');
  assert.deepEqual(saved('{"blocks": [{"type": "paragraph", "text": "a", "n": 12345678901234567890}]}', file), [], 'a doc a rewrite would change a value of');
});

test('portable-doc.json lsp.onSave is checked strictly', () => {
  assert.deepEqual(parseConfig({ lsp: { onSave: ['fix', 'format'] } }).lsp, { onSave: ['fix', 'format'] });
  assert.deepEqual(parseConfig({}).lsp, {});
  assert.throws(() => parseConfig({ lsp: [] }), /"lsp" must be an object/);
  assert.throws(() => parseConfig({ lsp: { onSve: [] } }), /unknown key "lsp.onSve"; the lsp keys: onSave/);
  assert.throws(() => parseConfig({ lsp: { onSave: 'format' } }), /"lsp.onSave" must be a list of steps: format, toc, fix/);
  assert.throws(() => parseConfig({ lsp: { onSave: ['lint'] } }), /unknown step "lint" in lsp.onSave/);
  assert.throws(() => parseConfig({ lsp: { onSave: ['toc', 'toc'] } }), /names a step twice/);
});

/** The server in process: ask(method, params) for its answer, send(message), and every message it sent. */
function client() {
  const seen = [];
  const read = framer((m) => seen.push(m));
  const lsp = server((text) => read(Buffer.from(text)), '0.0.0');
  let id = 0;
  const send = (m) => lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  return {
    send,
    seen,
    ask(method, params) {
      const n = ++id;
      send({ id: n, method, params });
      return seen.find((m) => m.id === n);
    },
  };
}

test('lsp offers willSaveWaitUntil only when portable-doc.json asks, and answers it with the tidy edit', () => {
  const { dir, file } = folder({ lsp: { onSave: ['format', 'toc', 'fix'] } });
  const uri = pathToFileURL(file).href;
  const lsp = client();
  const init = lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  assert.deepEqual(init.result.capabilities.textDocumentSync, { openClose: true, change: 1, willSaveWaitUntil: true });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: messy } } });
  const answer = lsp.ask('textDocument/willSaveWaitUntil', { textDocument: { uri }, reason: 1 });
  assert.deepEqual(answer.result, saved(messy, file));
  assert.equal(answer.result.length, 1);

  const plain = folder(undefined);
  const bare = client().ask('initialize', { processId: null, rootUri: pathToFileURL(plain.dir).href, capabilities: {} });
  assert.equal(bare.result.capabilities.textDocumentSync, 1, 'no config, no willSaveWaitUntil');
});

test('lsp registers willSaveWaitUntil when the client can, and re-reads portable-doc.json as it changes', () => {
  const { dir } = folder({ lsp: { onSave: ['toc'] } });
  const config = path.join(dir, 'portable-doc.json');
  const lsp = client();
  const capabilities = { textDocument: { synchronization: { dynamicRegistration: true } } };
  const init = lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities });
  assert.equal(init.result.capabilities.textDocumentSync, 1, 'registered, not fixed');
  lsp.send({ method: 'initialized', params: {} });
  const asks = () => lsp.seen.filter((m) => /^client\/(?:un)?registerCapability$/.test(m.method ?? '')).map((m) => [m.method, (m.params.registrations ?? m.params.unregisterations)[0].method]);
  assert.deepEqual(asks(), [['client/registerCapability', 'textDocument/willSaveWaitUntil']]);
  const changed = () => lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: pathToFileURL(config).href, type: 2 }] } });
  fs.writeFileSync(config, '{}');
  changed();
  assert.deepEqual(asks().at(-1), ['client/unregisterCapability', 'textDocument/willSaveWaitUntil']);
  changed();
  assert.equal(asks().length, 2, 'an unchanged ask sends nothing');
  fs.writeFileSync(config, JSON.stringify({ lsp: { onSave: ['fix'] } }));
  changed();
  assert.deepEqual(asks().at(-1), ['client/registerCapability', 'textDocument/willSaveWaitUntil']);
});
