// portable-doc lsp: Fix all in folder (portable-doc.fixAllInFolder) gives one workspace edit putting in every doc under
// the workspace folder the text lint --fix --write writes there, with a summary by rule; a doc that would not validate
// fixed is left out and named, an excluded doc is not touched, and a clean folder gets no edit.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: request(method, params) for its reply, the requests and notifications it sent, and stop(). */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  const sent = [];
  child.stdout.on('data', framer((m) => (m.method === undefined ? replies.get(m.id)?.(m) : sent.push(m))));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  let id = 0;
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  return { request, sent, notify: (method, params) => send({ method, params }), stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited) };
}

const doc = (title, ...blocks) => `${JSON.stringify({ title, blocks }, null, 2)}\n`;
const h = (level, text) => ({ type: 'heading', level, text });
const para = (text) => ({ type: 'paragraph', text });

/** A temp git root with `files` ({ relative path: text }) written in it. */
function folder(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-fix-folder-')));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

async function fixFolder(dir) {
  const lsp = client();
  await lsp.request('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  lsp.notify('initialized', {});
  const uri = pathToFileURL(path.join(dir, 'a.json')).href;
  const actions = async (only) => (await lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, context: { diagnostics: [], only } })).result;
  lsp.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'json', version: 1, text: fs.readFileSync(path.join(dir, 'a.json'), 'utf8') } });
  const [action] = (await actions(['source'])).filter((a) => a.kind === 'source.fixAllInFolder');
  assert.equal(action?.title, 'Fix all in folder');
  assert.equal((await actions(['source.fixAll'])).some((a) => a.kind === 'source.fixAllInFolder'), false, 'not run as a fix on save');
  const reply = await lsp.request('workspace/executeCommand', { command: action.command.command, arguments: action.command.arguments });
  const sent = [...lsp.sent];
  assert.equal(await lsp.stop(), 0);
  return { result: reply.result, sent };
}

test('lsp: Fix all in folder edits each doc as lint --fix --write rewrites it, sums the fixes by rule and leaves out a doc that would not validate', async () => {
  const files = {
    'portable-doc.json': JSON.stringify({ lint: { terms: { 'e-mail': 'email' } }, exclude: ['drafts/**'] }),
    'a.json': doc('A', h(1, 'Moorings'), h(3, 'Fees'), para('Pay at the office.')),
    'guide/b.json': doc('B', h(2, 'Install'), h(4, 'Steps'), h(5, 'More')),
    'c.json': doc('C', h(1, 'Contact'), h(3, 'Mail'), para('Send an e-mail to the harbour.')),
    'clean.json': doc('Clean', h(1, 'Tides'), para('High at noon.')),
    'broken.json': doc('Broken', h(1, 'Charts'), h(3, 'Old'), { type: 'paragraph', text: 5 }),
    'drafts/d.json': doc('D', h(1, 'Later'), h(3, 'Skipped')),
  };
  const dir = folder(files);
  const fixed = folder(files);
  try {
    const lint = spawnSync(process.execPath, [BIN, 'lint', '--fix', '--write', '.'], { cwd: fixed, encoding: 'utf8' });
    assert.notEqual(lint.status, 2, lint.stderr);
    const { result, sent } = await fixFolder(dir);

    const changed = ['a.json', 'guide/b.json', 'c.json'];
    assert.deepEqual(Object.keys(result.edit.changes).sort(), changed.map((f) => pathToFileURL(path.join(dir, f)).href).sort());
    for (const f of changed) {
      const before = files[f];
      const [edit] = result.edit.changes[pathToFileURL(path.join(dir, f)).href];
      const lines = before.split('\n');
      assert.deepEqual(edit.range, { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines.at(-1).length } }, `${f}: the whole doc`);
      assert.equal(edit.newText, fs.readFileSync(path.join(fixed, f), 'utf8'), `${f}: as lint --fix writes it`);
      assert.notEqual(edit.newText, before);
    }
    assert.deepEqual(result.fixes, { 'heading-jump': 4, terms: 1 });
    assert.deepEqual(result.left, [{ file: 'broken.json', why: 'it would not validate fixed' }]);
    assert.equal(result.message, 'Fix all in folder: 5 fixes in 3 docs (heading-jump 4, terms 1); left out: broken.json (it would not validate fixed)');
    assert.equal(fs.readFileSync(path.join(dir, 'drafts/d.json'), 'utf8'), files['drafts/d.json'], 'nothing is written to disk');

    const applied = sent.filter((m) => m.method === 'workspace/applyEdit');
    assert.equal(applied.length, 1, 'one edit for the whole folder');
    assert.deepEqual(applied[0].params.edit, result.edit);
    assert.ok(sent.some((m) => m.method === 'window/showMessage' && m.params.message === `portable-doc: ${result.message}`));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(fixed, { recursive: true, force: true });
  }
});

test('lsp: Fix all in folder on a clean folder returns no edit and sends none', async () => {
  const dir = folder({ 'a.json': doc('A', h(1, 'Tides'), para('High at noon.')), 'b.json': doc('B', h(1, 'Fuel'), h(2, 'Price')) });
  try {
    const { result, sent } = await fixFolder(dir);
    assert.equal(result.edit, null);
    assert.deepEqual(result.fixes, {});
    assert.equal(result.message, 'Fix all in folder: nothing lint --fix can fix');
    assert.equal(sent.some((m) => m.method === 'workspace/applyEdit'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
