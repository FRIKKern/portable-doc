import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { run as render } from './commands/render.js';
import { frame, framer, server } from './lsp-core.js';

// portable-doc.preview renders an open doc's unsaved text as render renders the same text from disk, and
// portable-doc/previewChanged follows a previewed doc's edits after the diagnostics' debounce.

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

/** A fresh folder's notes.json, with `text` on disk: its path and uri. */
function docIn(text) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-preview-')));
  made.push(dir);
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, text);
  return { file, uri: pathToFileURL(file).href };
}

/** An in-process portable-doc lsp as the lsp command runs it: open, change, a command's reply as a promise, and the notifications it sent. */
function client() {
  const notes = [];
  const waiting = new Map();
  const decode = framer((m) => {
    if (m.id !== undefined && m.method === undefined) waiting.get(m.id)?.(m);
    else if (m.method === 'portable-doc/previewChanged') notes.push(m.params);
  });
  const lsp = server((t) => decode(Buffer.from(t)), 'test', { debounce: true });
  const send = (m) => lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  let id = 0;
  return {
    notes,
    initialize: () => send({ id: 'init', method: 'initialize', params: { capabilities: {} } }),
    open: (uri, text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }),
    change: (uri, text, version) => send({ method: 'textDocument/didChange', params: { textDocument: { uri, version }, contentChanges: [{ text }] } }),
    preview: (args) =>
      new Promise((resolve) => {
        waiting.set(++id, resolve);
        send({ id, method: 'workspace/executeCommand', params: { command: 'portable-doc.preview', arguments: [args] } });
      }),
  };
}

/** What render prints for `file` with `args`, run in-process. */
async function rendered(file, ...args) {
  let out = '';
  let err = '';
  const code = await render([file, ...args], { stdout: (t) => (out += t), stderr: (t) => (err += t), stdinIsTTY: true, env: {} });
  assert.equal(code, 0, err);
  return out;
}

const doc = (blocks, title) => `${JSON.stringify({ ...(title ? { title } : {}), blocks }, null, 2)}\n`;
const SAVED = doc([{ type: 'heading', level: 1, text: 'Harbour' }, { type: 'paragraph', text: 'Boats leave at noon.' }]);
const TYPED = doc([
  { type: 'heading', level: 1, text: 'Harbour' },
  { type: 'paragraph', text: 'Boats leave at **two**, see the [map](https://example.com/map).' },
  { type: 'image', src: 'images/quay.png', alt: 'The quay' },
]);

test('the preview command is advertised', () => {
  let init;
  const decode = framer((m) => m.id === 'init' && (init = m));
  const lsp = server((t) => decode(Buffer.from(t)), 'test');
  lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', id: 'init', method: 'initialize', params: { capabilities: {} } })));
  assert.ok(init.result.capabilities.executeCommandProvider.commands.includes('portable-doc.preview'));
});

test('html, the default, is the unsaved text as render --format html --standalone gives it', async () => {
  const { file, uri } = docIn(SAVED);
  const lsp = client();
  lsp.initialize();
  lsp.open(uri, SAVED);
  lsp.change(uri, TYPED, 2);
  const reply = await lsp.preview({ uri });
  fs.writeFileSync(file, TYPED);
  assert.deepEqual(reply.result, { format: 'html', output: await rendered(file, '--format', 'html', '--standalone') });
  assert.match(reply.result.output, /^<!doctype html>/);
  assert.match(reply.result.output, /two/, 'the typed text, not the saved one');
  assert.match(reply.result.output, /images\/quay\.png/, 'the image as its address');
});

test('markdown is render --format markdown, and a text writer is its row', async () => {
  const { file, uri } = docIn(TYPED);
  const lsp = client();
  lsp.open(uri, TYPED);
  assert.deepEqual((await lsp.preview({ uri, format: 'markdown' })).result, { format: 'markdown', output: await rendered(file, '--format', 'markdown') });
  assert.deepEqual((await lsp.preview({ uri, format: 'rst' })).result, { format: 'rst', output: await rendered(file, '--format', 'rst') });
});

test('docx is refused with the text formats named; so is a format that is not one', async () => {
  const { uri } = docIn(SAVED);
  const lsp = client();
  lsp.open(uri, SAVED);
  const docx = await lsp.preview({ uri, format: 'docx' });
  assert.equal(docx.result, undefined);
  assert.equal(docx.error.code, -32803);
  assert.match(docx.error.message, /^docx makes a file, not text; preview gives a text format: html, markdown, text, /);
  assert.doesNotMatch(docx.error.message, /odt|pptx/);
  assert.match((await lsp.preview({ uri, format: 'pdf' })).error.message, /^"pdf" is not a format; preview gives a text format: html, markdown/);
  assert.match((await lsp.preview({ uri: `${uri}.missing` })).error.message, /open in the editor/);
});

test('a doc that does not validate gives its problems, not output', async () => {
  const { uri } = docIn(SAVED);
  const lsp = client();
  lsp.open(uri, SAVED);
  lsp.change(uri, doc([{ type: 'heading', level: 1, text: 'Harbour' }, { text: 'No type' }]), 2);
  assert.deepEqual((await lsp.preview({ uri, format: 'markdown' })).result, { format: 'markdown', problems: [{ code: 'missing_required_field', path: '/blocks/1/type', message: 'type is required' }] });
  lsp.change(uri, '{ "blocks": [', 3);
  const bad = (await lsp.preview({ uri })).result;
  assert.equal(bad.output, undefined);
  assert.equal(bad.problems[0].code, 'json');
  assert.match(bad.problems[0].message, /^bad JSON: /);
});

test('an edit to a previewed doc sends previewChanged once, after the debounce; an unpreviewed doc sends none', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const one = docIn(SAVED);
  const two = docIn(SAVED);
  const lsp = client();
  lsp.open(one.uri, SAVED);
  lsp.open(two.uri, SAVED);
  await lsp.preview({ uri: one.uri, format: 'markdown' });
  assert.deepEqual(lsp.notes, [], 'none for asking');
  lsp.change(one.uri, TYPED, 2);
  t.mock.timers.tick(100);
  lsp.change(one.uri, SAVED, 3);
  lsp.change(two.uri, TYPED, 2);
  t.mock.timers.tick(299);
  assert.deepEqual(lsp.notes, [], 'nothing while typing');
  t.mock.timers.tick(1);
  assert.deepEqual(lsp.notes, [{ uri: one.uri }]);
  t.mock.timers.tick(1000);
  assert.deepEqual(lsp.notes, [{ uri: one.uri }], 'once, and not for the doc never previewed');
});
