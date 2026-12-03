import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validate } from '@portable-doc/validate';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response; send for notifications. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => m.id !== undefined && waiting.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  let id = 0;
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    ask: (method, params) => new Promise((resolve) => (waiting.set(++id, resolve), send({ id, method, params }))),
    send,
    stop: async function () {
      await this.ask('shutdown', null);
      send({ method: 'exit' });
      return exited;
    },
  };
}

/** `text` with `edits` applied, last first. */
function applied(text, edits) {
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  let out = text;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return JSON.parse(out);
}

const text = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const install = [{ type: 'heading', level: 2, text: 'Install' }, para(text('Run npm install.')), { type: 'heading', level: 3, text: 'Offline' }, para(text('Copy the tarball.'))];
const guideBlocks = [{ type: 'heading', level: 1, text: 'Guide' }, para(text('First ', null), text('install it', '#install')), ...install, { type: 'heading', level: 2, text: 'Use' }, para(text('see', '#offline'))];
const CAPS = { workspace: { workspaceEdit: { documentChanges: true, resourceOperations: ['create'] } } };

test('lsp offers Move section to new doc on a heading: the section goes to install.json, a link stays and every #link follows', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-move-section-')));
  const guide = path.join(dir, 'guide.json');
  const notes = path.join(dir, 'notes', 'todo.json');
  const guideText = `${JSON.stringify({ title: 'Guide', blocks: guideBlocks }, null, 2)}\n`;
  fs.writeFileSync(guide, guideText);
  fs.mkdirSync(path.dirname(notes));
  const notesText = `${JSON.stringify({ blocks: [para(text('install', '../guide.json#install')), para(text('use', '../guide.json#use'))] }, null, 2)}\n`;
  fs.writeFileSync(notes, notesText);
  const [uri, notesUri, newUri] = [guide, notes, path.join(dir, 'install.json')].map((f) => pathToFileURL(f).href);
  const lines = guideText.split('\n');
  const lineOf = (needle) => lines.findIndex((l) => l.includes(needle));
  const at = (line) => ({ start: { line, character: 6 }, end: { line, character: 6 } });

  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: CAPS });
  assert.ok(init.result.capabilities.codeActionProvider.codeActionKinds.includes('refactor.move'));
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: guideText } } });
  const actions = async (range, only) => (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range, context: { diagnostics: [], ...(only ? { only } : {}) } })).result.filter((a) => a.kind === 'refactor.move');

  const [move] = await actions(at(lineOf('"Install"')), ['refactor']);
  assert.equal(move.title, 'Move section to new doc');
  const [create, made, here, there, ...rest] = move.edit.documentChanges;
  assert.deepEqual(rest, []);
  assert.deepEqual([create.kind, create.uri], ['create', newUri]);
  assert.equal(made.textDocument.uri, newUri);
  const newDoc = JSON.parse(made.edits[0].newText);
  assert.deepEqual(newDoc, { title: 'Install', blocks: install });

  assert.equal(here.textDocument.uri, uri);
  const after = applied(guideText, here.edits);
  assert.deepEqual(after.blocks, [guideBlocks[0], para(text('First ', null), text('install it', './install.json#install')), para(text('Install', './install.json')), guideBlocks[6], para(text('see', './install.json#offline'))]);
  assert.equal(there.textDocument.uri, notesUri);
  assert.deepEqual(applied(notesText, there.edits).blocks.map((b) => b.content[0].marks[0].href), ['../install.json#install', '../guide.json#use']);
  for (const doc of [newDoc, after, applied(notesText, there.edits)]) assert.equal(validate(doc).ok, true);

  assert.deepEqual(await actions(at(lineOf('Run npm install.'))), [], 'a paragraph is not a heading');
  assert.deepEqual(await actions(at(lineOf('"Install"')), ['quickfix']), [], 'only when refactor is asked for');
  // A name already taken gets -2, as split and anchors number a repeat.
  fs.writeFileSync(path.join(dir, 'install.json'), '{ "blocks": [] }\n');
  const [again] = await actions(at(lineOf('"Install"')));
  assert.equal(again.edit.documentChanges[0].uri, pathToFileURL(path.join(dir, 'install-2.json')).href);
  assert.equal(await lsp.stop(), 0);
});
