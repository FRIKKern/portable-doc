import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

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

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
// A heading (one word) then a paragraph: the section has 1 + n words, its heading on line 2.
const docText = (n) => ['{', '  "blocks": [', '    { "type": "heading", "level": 2, "text": "Setup" },', `    { "type": "paragraph", "text": "${words(n)}." }`, '  ]', '}'].join('\n');
const budgetOf = (m) => m.params.diagnostics.filter((d) => d.code === 'budget');

async function opened(lsp, uri, text) {
  const published = lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
  return published;
}

async function changed(lsp, uri, version, text) {
  const published = lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version }, contentChanges: [{ text }] } });
  return published;
}

test('lsp warns at a section heading over portable-doc.json budget, clears when under, and re-reads the config when it changes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-budget-'));
  const config = path.join(dir, 'portable-doc.json');
  fs.writeFileSync(config, JSON.stringify({ budget: { sectionWords: 50 } }));
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } } });
  const registered = lsp.next((m) => m.method === 'client/registerCapability');
  lsp.send({ method: 'initialized', params: {} });
  const registration = (await registered).params.registrations[0];
  assert.equal(registration.method, 'workspace/didChangeWatchedFiles');
  assert.deepEqual(registration.registerOptions.watchers, [{ globPattern: '**/portable-doc.json' }]);
  lsp.send({ id: (await registered).id, result: null });

  const over = budgetOf(await opened(lsp, uri, docText(59)));
  assert.equal(over.length, 1);
  assert.equal(over[0].severity, 2);
  assert.equal(over[0].range.start.line, 2);
  assert.match(over[0].message, /\b60\b/);
  assert.match(over[0].message, /\b50\b/);
  assert.match(over[0].message, /sectionWords/);

  assert.deepEqual(budgetOf(await changed(lsp, uri, 2, docText(40))), []);
  assert.equal(budgetOf(await changed(lsp, uri, 3, docText(59))).length, 1);

  fs.writeFileSync(config, JSON.stringify({ budget: { sectionWords: 70 } }));
  const republished = lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: pathToFileURL(config).href, type: 2 }] } });
  assert.deepEqual(budgetOf(await republished), []);

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('lsp gives no budget warning without a budget in portable-doc.json, and a doc over docWords gets one at its first line', async () => {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-budget-none-'));
  const whole = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-budget-doc-'));
  fs.writeFileSync(path.join(whole, 'portable-doc.json'), JSON.stringify({ budget: { docWords: 30 } }));
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.send({ method: 'initialized', params: {} });

  assert.deepEqual(budgetOf(await opened(lsp, pathToFileURL(path.join(bare, 'guide.json')).href, docText(59))), []);
  const doc = budgetOf(await opened(lsp, pathToFileURL(path.join(whole, 'guide.json')).href, docText(59)));
  assert.equal(doc.length, 1);
  assert.equal(doc[0].range.start.line, 0);
  assert.match(doc[0].message, /the doc has 60 words, over the budget of 30 \(docWords\)/);

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
