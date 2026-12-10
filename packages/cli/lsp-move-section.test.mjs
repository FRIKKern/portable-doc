import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validate } from '@portable-doc/validate';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const CREATES = { workspace: { workspaceEdit: { documentChanges: true, resourceOperations: ['create'] } } };

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => m.id !== undefined && waiting.has(m.id) && waiting.get(m.id)(m)));
  let id = 0;
  return {
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    open(uri, text) {
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }));
    },
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
  };
}

const text = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const heading = (level, words) => ({ type: 'heading', level, text: words });

/** `text` with the edits applied, last first. */
function applied(source, edits) {
  let out = source;
  const starts = [0, ...[...out.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return JSON.parse(out);
}

function workspace() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-move-section-')));
  const guide = { title: 'Guide', blocks: [heading(1, 'Guide'), para(text('Go to install', '#install')), heading(2, 'Install'), para(text('Run the installer.')), heading(3, 'Check'), para(text('It works.')), heading(2, 'Use'), para(text('Back to the install', '#install'))] };
  const guideText = `${JSON.stringify(guide, null, 2)}\n`;
  fs.writeFileSync(path.join(dir, 'guide.json'), guideText);
  fs.writeFileSync(path.join(dir, 'notes.json'), `${JSON.stringify({ blocks: [para(text('Install it', './guide.json#install')), para(text('Use it', './guide.json#use'))] }, null, 2)}\n`);
  return { dir, guideText };
}

const lineOf = (source, needle) => source.split('\n').findIndex((l) => l.includes(needle));

test('Move section to new doc on the Install heading makes install.json, leaves a link and rewrites #install links', { timeout: LSP_TIMEOUT_MS }, async () => {
  const { dir, guideText } = workspace();
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: CREATES });
    const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
    lsp.open(uri, guideText);
    const line = lineOf(guideText, '"Install"');
    const res = await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line, character: 4 }, end: { line, character: 4 } }, context: { diagnostics: [] } });
    const action = res.result.find((a) => a.kind === 'refactor.move');
    assert.equal(action?.title, 'Move section to new doc install.json');
    const changes = action.edit.documentChanges;
    const newUri = pathToFileURL(path.join(dir, 'install.json')).href;
    assert.deepEqual(changes[0], { kind: 'create', uri: newUri, options: { overwrite: false, ignoreIfExists: false } });

    const made = applied('', changes.find((c) => c.textDocument?.uri === newUri).edits);
    assert.equal(made.title, 'Install');
    assert.deepEqual(made.blocks, [heading(2, 'Install'), para(text('Run the installer.')), heading(3, 'Check'), para(text('It works.'))]);

    const left = applied(guideText, changes.find((c) => c.textDocument?.uri === uri).edits);
    assert.deepEqual(left.blocks, [
      heading(1, 'Guide'),
      para(text('Go to install', './install.json#install')),
      { type: 'paragraph', content: [{ type: 'link', href: './install.json', children: [text('Install')] }] },
      heading(2, 'Use'),
      para(text('Back to the install', './install.json#install')),
    ]);

    const notesFile = path.join(dir, 'notes.json');
    const notes = applied(fs.readFileSync(notesFile, 'utf8'), changes.find((c) => c.textDocument?.uri === pathToFileURL(notesFile).href).edits);
    assert.deepEqual(notes.blocks, [para(text('Install it', './install.json#install')), para(text('Use it', './guide.json#use'))]);
    for (const doc of [made, left, notes]) assert.equal(validate(doc).ok, true);

    // A taken name gets the next free one; a paragraph, or a client that cannot create files, gets no move.
    fs.writeFileSync(path.join(dir, 'install.json'), '{"blocks":[]}\n');
    const again = await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line, character: 4 }, end: { line, character: 4 } }, context: { diagnostics: [] } });
    assert.equal(again.result.find((a) => a.kind === 'refactor.move')?.title, 'Move section to new doc install-2.json');
    const body = lineOf(guideText, 'Run the installer.');
    const onPara = await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line: body, character: 4 }, end: { line: body, character: 4 } }, context: { diagnostics: [] } });
    assert.equal(onPara.result.some((a) => a.kind === 'refactor.move'), false);
  } finally {
    await lsp.close();
  }

  const plain = client();
  try {
    await plain.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
    plain.open(uri, guideText);
    const line = lineOf(guideText, '"Install"');
    const res = await plain.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line, character: 4 }, end: { line, character: 4 } }, context: { diagnostics: [] } });
    assert.equal(res.result.some((a) => a.kind === 'refactor.move'), false);
  } finally {
    await plain.close();
  }
});
