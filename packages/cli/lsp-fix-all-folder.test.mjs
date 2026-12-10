// portable-doc lsp's Fix all in folder: one workspace edit with every fix lint --fix makes across the workspace's docs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { lineStarts, offsetAt } from './lsp-text.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask, the next message a test waits for, and its exit. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const seen = [];
  const waiting = [];
  const settle = () => {
    for (const w of [...waiting]) {
      const at = seen.findIndex(w.match);
      if (at !== -1) waiting.splice(waiting.indexOf(w), 1), w.resolve(seen.splice(at, 1)[0]);
    }
  };
  child.stdout.on('data', framer((m) => (seen.push(m), settle())));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  let id = 0;
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  return {
    seen,
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return next((m) => m.id === n);
    },
    next,
    exited,
  };
}

/** `text` with `edits` made, last first so earlier offsets hold. */
function applied(text, edits) {
  const starts = lineStarts(text);
  const at = edits.map((e) => ({ from: offsetAt(text, starts, e.range.start), to: offsetAt(text, starts, e.range.end), newText: e.newText }));
  for (const e of at.sort((a, b) => b.from - a.from)) text = text.slice(0, e.from) + e.newText + text.slice(e.to);
  return text;
}

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const write = (file, value) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, JSON.stringify(value)));

async function opened(ws) {
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, workspaceFolders: [{ uri: pathToFileURL(ws).href, name: 'ws' }], capabilities: { workspace: { applyEdit: true } } });
  assert.ok(init.result.capabilities.executeCommandProvider.commands.includes('portable-doc.fixAllInFolder'));
  lsp.send({ method: 'initialized', params: {} });
  return lsp;
}

async function closed(lsp) {
  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
}

test('Fix all in folder returns one edit changing each doc as lint --fix writes it, counts the fixes by rule and names a doc that would not validate', { timeout: LSP_TIMEOUT_MS }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-fix-all-'));
  const ws = path.join(base, 'ws');
  write(path.join(ws, 'portable-doc.json'), { lint: { terms: { 'e-mail': 'email' } } });
  write(path.join(ws, 'a.json'), { blocks: [heading(1, 'Moorings'), heading(3, 'Fees')] });
  write(path.join(ws, 'b.json'), { blocks: [heading(1, 'Contact'), para('Send an e-mail to the harbour.')] });
  write(path.join(ws, 'guides', 'c.json'), { blocks: [heading(2, 'Tides'), heading(4, 'Spring'), heading(4, 'Neap'), para('Ask by e-mail.')] });
  write(path.join(ws, 'clean.json'), { blocks: [heading(1, 'Fuel'), para('Diesel only.')] });
  write(path.join(ws, 'broken.json'), { blocks: [heading(1, 'Broken'), heading(3, 'Jump'), { value: 'no type' }] });
  const docs = ['a.json', 'b.json', 'guides/c.json'];
  const before = Object.fromEntries([...docs, 'clean.json', 'broken.json'].map((d) => [d, fs.readFileSync(path.join(ws, d), 'utf8')]));

  // What lint --fix --write writes, on a copy of the folder, run from it so its portable-doc.json holds.
  const copy = path.join(base, 'copy');
  fs.cpSync(ws, copy, { recursive: true });
  spawnSync(process.execPath, [BIN, 'lint', '--fix', '--write', '.'], { cwd: copy });
  const fixedByCli = Object.fromEntries(docs.map((d) => [d, fs.readFileSync(path.join(copy, d), 'utf8')]));
  assert.ok(docs.every((d) => fixedByCli[d] !== before[d]), 'lint --fix rewrites all three docs');

  const lsp = await opened(ws);
  const uriOf = (d) => pathToFileURL(path.join(ws, d)).href;
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uriOf('a.json'), languageId: 'json', version: 1, text: before['a.json'] } } });
  const top = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  const actions = (only) => lsp.ask('textDocument/codeAction', { textDocument: { uri: uriOf('a.json') }, range: top, context: { diagnostics: [], ...(only ? { only } : {}) } }).then((r) => r.result.filter((a) => a.title === 'Fix all in folder'));
  const [action] = await actions(['source']);
  assert.deepEqual(action, { title: 'Fix all in folder', kind: 'source', command: { title: 'Fix all in folder', command: 'portable-doc.fixAllInFolder', arguments: [uriOf('a.json')] } });
  assert.deepEqual(await actions(['source.fixAll']), [], 'not run as a fix on save');

  const { edit, byRule, left, message } = (await lsp.ask('workspace/executeCommand', action.command)).result;
  assert.deepEqual(Object.keys(edit.changes).sort(), docs.map(uriOf).sort(), 'one edit for the three docs; the clean and the broken doc are left out');
  for (const d of docs) assert.equal(applied(before[d], edit.changes[uriOf(d)]), fixedByCli[d], `${d} as lint --fix writes it`);
  assert.deepEqual(byRule, { 'heading-jump': 2, terms: 2 });
  assert.deepEqual(left, [{ file: 'broken.json', why: 'would not validate after its fixes, left as it is' }]);
  assert.equal(message, '4 lint fixes in 3 docs: heading-jump 2, terms 2\nbroken.json: would not validate after its fixes, left as it is');
  const sent = await lsp.next((m) => m.method === 'workspace/applyEdit');
  assert.deepEqual(sent.params, { label: 'Fix all in folder', edit });
  assert.match((await lsp.next((m) => m.method === 'window/showMessage' && m.params.message.includes('lint fixes'))).params.message, /^portable-doc: 4 lint fixes in 3 docs/);
  for (const d of Object.keys(before)) assert.equal(fs.readFileSync(path.join(ws, d), 'utf8'), before[d], `${d} is not written: the editor applies the edit`);
  await closed(lsp);
});

test('Fix all in folder on a clean workspace returns no edit and sends none', { timeout: LSP_TIMEOUT_MS }, async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-fix-all-clean-'));
  write(path.join(ws, 'a.json'), { blocks: [heading(1, 'Moorings'), heading(2, 'Fees'), para('Paid at the office.')] });
  write(path.join(ws, 'package.json'), { name: 'not-a-doc' });
  const lsp = await opened(ws);
  const { result } = await lsp.ask('workspace/executeCommand', { command: 'portable-doc.fixAllInFolder', arguments: [] });
  assert.deepEqual(result, { edit: { changes: {} }, byRule: {}, left: [], message: '0 lint fixes in 0 docs' });
  await lsp.next((m) => m.method === 'window/showMessage' && m.params.message.includes('lint fixes'));
  assert.equal(lsp.seen.some((m) => m.method === 'workspace/applyEdit'), false, 'no edit is sent');
  await closed(lsp);
});
