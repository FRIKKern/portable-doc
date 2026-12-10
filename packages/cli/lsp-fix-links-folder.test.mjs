// portable-doc lsp's Fix dead links in folder: one workspace edit with the fixes links --check --fix makes, nothing fetched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { main } from './index.js';
import { frame, framer } from './lsp-core.js';
import { lineStarts, offsetAt } from './lsp-text.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child, with `stub` imported first: send, ask, the next message a test waits for, and its exit. */
function client(stub, env) {
  const child = lspChild(['--import', pathToFileURL(stub).href, BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...env } });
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

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const write = (file, blocks) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, JSON.stringify({ blocks })));

test('Fix dead links in folder returns one edit with every fix links --check --fix makes, lists the ambiguous link and fetches nothing', { timeout: LSP_TIMEOUT_MS }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-fix-folder-'));
  const ws = path.join(base, 'ws');
  // setup.json was renamed set-up.json; three docs link the old name. #cat is as near #bat as #hat, so it is left.
  write(path.join(ws, 'set-up.json'), [heading('Ports')]);
  write(path.join(ws, 'a.json'), [linked('./setup.json'), linked('https://example.com/setup.json')]);
  write(path.join(ws, 'b.json'), [heading('Bat'), heading('Hat'), linked('./setup.json#ports'), linked('#cat')]);
  write(path.join(ws, 'guides', 'c.json'), [linked('../setup.json')]);
  const docs = ['a.json', 'b.json', 'guides/c.json'];
  const before = Object.fromEntries(docs.map((d) => [d, fs.readFileSync(path.join(ws, d), 'utf8')]));

  // What links --check --fix writes, on a copy of the folder.
  const copy = path.join(base, 'copy');
  fs.cpSync(ws, copy, { recursive: true });
  const io = { stdout() {}, stderr() {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['links', '--check', '--fix', copy], io), 1, 'one link is left');
  const fixedByCli = Object.fromEntries(docs.map((d) => [d, fs.readFileSync(path.join(copy, d), 'utf8')]));
  assert.ok(docs.every((d) => fixedByCli[d] !== before[d]), 'links --check --fix rewrites all three docs');

  const log = path.join(base, 'fetched.log');
  const stub = path.join(base, 'stub.mjs');
  fs.writeFileSync(stub, "import fs from 'node:fs';\nglobalThis.fetch = async (url) => { fs.appendFileSync(process.env.FETCH_LOG, `${url}\\n`); throw new Error('no fetch here'); };\n");
  const lsp = client(stub, { FETCH_LOG: log });
  const uriOf = (d) => pathToFileURL(path.join(ws, d)).href;
  const init = await lsp.ask('initialize', { processId: null, workspaceFolders: [{ uri: pathToFileURL(ws).href, name: 'ws' }], capabilities: { workspace: { applyEdit: true } } });
  assert.ok(init.result.capabilities.executeCommandProvider.commands.includes('portable-doc.fixLinksInFolder'));
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uriOf('a.json'), languageId: 'json', version: 1, text: before['a.json'] } } });

  const top = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  const actions = (only) => lsp.ask('textDocument/codeAction', { textDocument: { uri: uriOf('a.json') }, range: top, context: { diagnostics: [], ...(only ? { only } : {}) } }).then((r) => r.result.filter((a) => a.title === 'Fix dead links in folder'));
  const [action] = await actions(['source']);
  assert.deepEqual(action, { title: 'Fix dead links in folder', kind: 'source', command: { title: 'Fix dead links in folder', command: 'portable-doc.fixLinksInFolder', arguments: [uriOf('a.json')] } });
  assert.deepEqual(await actions(['source.fixAll']), [], 'not run as a fix on save');

  const reply = await lsp.ask('workspace/executeCommand', action.command);
  const { edit, left, message } = reply.result;
  assert.deepEqual(Object.keys(edit.changes).sort(), docs.map(uriOf).sort(), 'one edit for the three docs');
  for (const d of docs) assert.equal(applied(before[d], edit.changes[uriOf(d)]), fixedByCli[d], `${d} as links --check --fix writes it`);
  assert.deepEqual(left, [{ file: 'b.json', href: '#cat', path: '/blocks/3' }]);
  assert.match(message, /^3 dead links fixed in 3 docs, 1 left with no single match\nb\.json: #cat at \/blocks\/3/);
  const sent = await lsp.next((m) => m.method === 'workspace/applyEdit');
  assert.deepEqual(sent.params, { label: 'Fix dead links in folder', edit });
  assert.match((await lsp.next((m) => m.method === 'window/showMessage' && m.params.message.includes('dead links fixed'))).params.message, /b\.json: #cat/);

  assert.ok(docs.every((d) => fs.readFileSync(path.join(ws, d), 'utf8') === before[d]), 'no file is written: the editor applies the edit');
  assert.equal(fs.existsSync(log), false, 'no web address is fetched');

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
