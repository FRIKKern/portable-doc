import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { budgetDiagnostics } from './lsp-budget.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask, next(predicate) and its exit. */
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
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return this.next((m) => m.id === n);
    },
    next: (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle())),
    exited,
  };
}

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const doc = (n) => `{\n  "blocks": [\n    { "type": "paragraph", "text": "Intro." },\n    { "type": "heading", "level": 2, "text": "Setup" },\n    { "type": "paragraph", "text": "${words(n - 1)}" }\n  ]\n}\n`;
const budgetOf = (diagnostics) => diagnostics.filter((d) => d.code === 'budget');

test('lsp warns at a section heading over portable-doc.json budget, and follows edits to the doc and the config', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-budget-'));
  fs.mkdirSync(path.join(dir, '.git'));
  const config = path.join(dir, 'portable-doc.json');
  fs.writeFileSync(config, JSON.stringify({ budget: { sectionWords: 50 } }));
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } } });
  assert.ok(init.result.capabilities);
  const registered = lsp.next((m) => m.method === 'client/registerCapability');
  lsp.send({ method: 'initialized', params: {} });
  const registration = (await registered).params.registrations[0];
  assert.equal(registration.method, 'workspace/didChangeWatchedFiles');
  assert.equal(registration.registerOptions.watchers[0].globPattern, '**/portable-doc.json');

  const published = () => lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  let next = published();
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: doc(60) } } });
  const over = budgetOf((await next).params.diagnostics);
  assert.equal(over.length, 1);
  assert.equal(over[0].severity, 2);
  assert.equal(over[0].range.start.line, 3, 'at the "Setup" heading');
  assert.match(over[0].message, /60 words/);
  assert.match(over[0].message, /budget of 50/);

  next = published();
  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: doc(40) }] } });
  assert.deepEqual(budgetOf((await next).params.diagnostics), [], 'editing the section under 50 clears it');

  next = published();
  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 3 }, contentChanges: [{ text: doc(60) }] } });
  assert.equal(budgetOf((await next).params.diagnostics).length, 1);

  fs.writeFileSync(config, JSON.stringify({ budget: { sectionWords: 70 } }));
  next = published();
  lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: pathToFileURL(config).href, type: 2 }] } });
  assert.deepEqual(budgetOf((await next).params.diagnostics), [], 'raising the budget to 70 clears it');

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('no budget, no budget warnings; a doc over docWords is warned at its first line', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-budget-'));
  const file = path.join(dir, 'guide.json');
  assert.deepEqual(budgetDiagnostics(doc(60), file, null), []);
  const [whole] = budgetDiagnostics(doc(60), file, { budget: { docWords: 10 }, dir });
  assert.equal(whole.code, 'budget');
  assert.equal(whole.range.start.line, 0);
  assert.match(whole.message, /the doc has 61 words, over the budget of 10/);
  assert.deepEqual(budgetDiagnostics('{ "blocks": [', file, { budget: { docWords: 10 }, dir }), [], 'bad JSON gets none');
});

test('a folder in budget.paths sets its own limit for the docs under it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-budget-'));
  fs.mkdirSync(path.join(dir, 'reference'));
  const config = { budget: { sectionWords: 50, paths: { 'reference/': { sectionWords: 100 } } }, dir: fs.realpathSync(dir) };
  assert.equal(budgetDiagnostics(doc(60), path.join(dir, 'guide.json'), config).length, 1);
  assert.deepEqual(budgetDiagnostics(doc(60), path.join(dir, 'reference', 'guide.json'), config), []);
});

test('no portable-doc.json: the server publishes no budget warning', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-budget-'));
  fs.mkdirSync(path.join(dir, '.git'));
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  const next = lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: doc(60) } } });
  assert.deepEqual(budgetOf((await next).params.diagnostics), []);
  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
