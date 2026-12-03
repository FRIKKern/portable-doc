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
const CREATE = { workspace: { workspaceEdit: { documentChanges: true, resourceOperations: ['create'] } } };

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response, tell(method, params) notifies. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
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
    tell: (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params })),
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
  };
}

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const para = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }] });
const textOf = (blocks) => `${JSON.stringify({ title: 'Guide', blocks }, null, 2)}\n`;

/** `text` with one TextDocumentEdit's edits applied, last first. */
function applied(text, edits) {
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => (starts[p.line] ?? text.length) + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) text = text.slice(0, at(e.range.start)) + e.newText + text.slice(at(e.range.end));
  return text;
}

/** A workspace with guide.json (Intro, Install and its step, Use) and other.json linking ./guide.json#install, guide.json open. */
async function opened(capabilities) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-move-section-')));
  const guide = textOf([heading('Intro'), para('See install', '#install'), heading('Install'), para('Run it.'), heading('Use')]);
  fs.writeFileSync(path.join(dir, 'guide.json'), guide);
  fs.writeFileSync(path.join(dir, 'other.json'), `${JSON.stringify({ blocks: [para('install', './guide.json#install'), para('use', './guide.json#use')] }, null, 2)}\n`);
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities });
  lsp.tell('textDocument/didOpen', { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: guide } });
  const line = guide.split('\n').findIndex((l) => l.includes('"Install"'));
  const ask = (at) => lsp.ask('textDocument/codeAction', { textDocument: { uri: uri('guide.json') }, range: { start: { line: at, character: 0 }, end: { line: at, character: 0 } }, context: { diagnostics: [] } });
  return { dir, uri, lsp, guide, line, ask };
}

const moves = (result) => (result ?? []).filter((a) => a.title === 'Move section to new doc');

test('Move section to new doc on the Install heading makes install.json, leaves a link and rewrites both #install links', async () => {
  const { dir, uri, lsp, guide, line, ask } = await opened(CREATE);
  const [action] = moves((await ask(line)).result);
  assert.equal(action.kind, 'refactor.move');
  const steps = action.edit.documentChanges;
  assert.deepEqual(steps[0], { kind: 'create', uri: uri('install.json'), options: { overwrite: false, ignoreIfExists: false } });
  const byUri = (u) => steps.find((s) => s.textDocument?.uri === u).edits;

  const made = JSON.parse(applied('', byUri(uri('install.json'))));
  assert.deepEqual(made, { title: 'Install', blocks: [heading('Install'), para('Run it.')] });
  const left = JSON.parse(applied(guide, byUri(uri('guide.json'))));
  assert.deepEqual(left.blocks, [heading('Intro'), para('See install', './install.json#install'), para('Install', './install.json'), heading('Use')]);
  const other = JSON.parse(applied(fs.readFileSync(path.join(dir, 'other.json'), 'utf8'), byUri(uri('other.json'))));
  assert.equal(other.blocks[0].content[0].marks[0].href, './install.json#install');
  assert.equal(other.blocks[1].content[0].marks[0].href, './guide.json#use');
  for (const doc of [made, left, other]) assert.equal(validate(doc).ok, true);

  // A line off any heading gets no move; nor does a request that asks only for quick fixes.
  assert.deepEqual(moves((await ask(line + 4)).result), []);
  const only = await lsp.ask('textDocument/codeAction', { textDocument: { uri: uri('guide.json') }, range: { start: { line, character: 0 }, end: { line, character: 0 } }, context: { diagnostics: [], only: ['quickfix'] } });
  assert.deepEqual(moves(only.result), []);
  await lsp.close();
});

test('a taken install.json makes install-2.json; a resolving client gets the edit from codeAction/resolve', async () => {
  const caps = { ...CREATE, textDocument: { codeAction: { resolveSupport: { properties: ['edit'] } } } };
  const { dir, uri, lsp, line, ask } = await opened(caps);
  fs.writeFileSync(path.join(dir, 'install.json'), textOf([]));
  const [action] = moves((await ask(line)).result);
  assert.equal(action.edit, undefined);
  const { result } = await lsp.ask('codeAction/resolve', action);
  assert.equal(result.edit.documentChanges[0].uri, uri('install-2.json'));
  await lsp.close();
});

test('a client that cannot make files is not offered the move', async () => {
  const { lsp, line, ask } = await opened({});
  assert.deepEqual(moves((await ask(line)).result), []);
  await lsp.close();
});
