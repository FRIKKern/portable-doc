// portable-doc lsp's Fix all in folder: one workspace edit with every change lint --fix makes across the folder, and a count by rule.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main } from './index.js';
import { frame, framer } from './lsp-core.js';
import { lineStarts, offsetAt } from './lsp-text.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: ask, send, and its exit. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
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
    seen,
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

const h = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const p = (value) => ({ type: 'paragraph', content: value ? [{ type: 'text', value }] : [] });
const write = (file, data) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, JSON.stringify(data)));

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

test('Fix all in folder returns one edit changing each doc as lint --fix writes it, with a count by rule', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-fix-all-'));
  const ws = path.join(base, 'ws');
  // The team's word, and empty paragraphs turned off: lint --fix leaves them, and so must the folder fix.
  write(path.join(ws, 'portable-doc.json'), { lint: { terms: { 'e-mail': 'email' }, severity: { 'empty-paragraph': 'off' } } });
  write(path.join(ws, 'a.json'), { blocks: [h(1, 'Intro'), h(3, 'Deep'), p('Send an e-mail.')] });
  write(path.join(ws, 'b.json'), { blocks: [h(1, 'Start'), p(''), h(4, 'Far')] });
  write(path.join(ws, 'guides', 'c.json'), { blocks: [h(1, 'Guide'), h(4, 'Jump'), h(5, 'Under'), p('Write e-mail here.')] });
  write(path.join(ws, 'clean.json'), { blocks: [h(1, 'Clean'), h(2, 'Fine')] });
  const docs = ['a.json', 'b.json', 'guides/c.json'];
  const before = Object.fromEntries([...docs, 'clean.json'].map((d) => [d, fs.readFileSync(path.join(ws, d), 'utf8')]));

  // What lint --fix --write makes of a copy of the folder, run from it so its portable-doc.json holds.
  const copy = path.join(base, 'copy');
  fs.cpSync(ws, copy, { recursive: true });
  let said = '';
  const io = { stdout() {}, stderr: (s) => void (said += s), readStdin: async () => '', stdinIsTTY: false };
  const cwd = process.cwd();
  process.chdir(copy);
  try {
    assert.notEqual(await main(['lint', '--fix', '--write', '.'], io), 2);
  } finally {
    process.chdir(cwd);
  }
  const fixedByCli = Object.fromEntries(docs.map((d) => [d, fs.readFileSync(path.join(copy, d), 'utf8')]));
  assert.ok(docs.every((d) => fixedByCli[d] !== before[d]), 'lint --fix rewrites all three docs');
  assert.equal(fs.readFileSync(path.join(copy, 'clean.json'), 'utf8'), before['clean.json']);
  const cliByRule = {};
  for (const [, rule] of said.matchAll(/: fixed (\S+) at /g)) cliByRule[rule] = (cliByRule[rule] ?? 0) + 1;
  assert.deepEqual(Object.keys(cliByRule).sort(), ['heading-jump', 'terms']);

  const lsp = await opened(ws);
  const uriOf = (d) => pathToFileURL(path.join(ws, d)).href;
  const top = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uriOf('a.json'), languageId: 'json', version: 1, text: before['a.json'] } } });
  const actions = (only) => lsp.ask('textDocument/codeAction', { textDocument: { uri: uriOf('a.json') }, range: top, context: { diagnostics: [], ...(only ? { only } : {}) } }).then((r) => r.result.filter((a) => a.title === 'Fix all in folder'));
  const [action] = await actions(['source']);
  assert.deepEqual(action, { title: 'Fix all in folder', kind: 'source', command: { title: 'Fix all in folder', command: 'portable-doc.fixAllInFolder', arguments: [uriOf('a.json')] } });
  assert.deepEqual(await actions(['source.fixAll']), [], 'not run as a fix on save');

  const { result } = await lsp.ask('workspace/executeCommand', action.command);
  assert.deepEqual(Object.keys(result.edit.changes).sort(), docs.map(uriOf).sort(), 'one edit for the three docs, none for the clean one');
  for (const d of docs) assert.equal(applied(before[d], result.edit.changes[uriOf(d)]), fixedByCli[d], `${d} as lint --fix writes it`);
  assert.deepEqual(result.byRule, cliByRule);
  const total = cliByRule['heading-jump'] + cliByRule.terms;
  assert.equal(result.message, `${total} lint fixes in 3 docs: heading-jump ${cliByRule['heading-jump']}, terms ${cliByRule.terms}`);
  const sent = await lsp.next((m) => m.method === 'workspace/applyEdit');
  assert.deepEqual(sent.params, { label: 'Fix all in folder', edit: result.edit });
  assert.equal((await lsp.next((m) => m.method === 'window/showMessage' && m.params.message.includes('lint fixes'))).params.message, `portable-doc: ${result.message}`);
  assert.ok(Object.keys(before).every((d) => fs.readFileSync(path.join(ws, d), 'utf8') === before[d]), 'no file is written: the editor applies the edit');
  await closed(lsp);
});

test('Fix all in folder on a clean folder returns no edit and sends none', async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-fix-all-clean-'));
  write(path.join(ws, 'a.json'), { blocks: [h(1, 'One'), h(2, 'Two'), p('Words.')] });
  write(path.join(ws, 'b.json'), { blocks: [h(1, 'Three')] });
  const lsp = await opened(ws);
  const { result } = await lsp.ask('workspace/executeCommand', { command: 'portable-doc.fixAllInFolder', arguments: [] });
  assert.deepEqual(result, { edit: null, byRule: {}, message: 'nothing to fix in 2 docs' });
  await lsp.next((m) => m.method === 'window/showMessage' && m.params.message === 'portable-doc: nothing to fix in 2 docs');
  assert.equal(lsp.seen.some((m) => m.method === 'workspace/applyEdit'), false);
  await closed(lsp);
});
