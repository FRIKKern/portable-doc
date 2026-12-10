import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { diagnostics, frame, framer, lintOptions } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp/notes.json';

/** portable-doc lsp as a child: send(message), next(predicate) for the next message it sends that matches, and its exit. */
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
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    next: (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle())),
    exited,
  };
}

const lines = (...rows) => rows.join('\n');
const broken = lines(
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Moorings" },',
  '    { "type": "heading", "level": 4, "text": "Fees" },',
  '    { "text": "A block with no type" },',
  '    { "type": "callout", "text": "Pay at the harbour office." }',
  '  ]',
  '}',
);
const fixed = broken.replace('"level": 4', '"level": 3').replace('{ "text": "A block with no type" }', '{ "type": "paragraph", "text": "Boats leave at noon." }');
const diagnosticsFor = (m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === URI;

test('lsp publishes validate errors and lint warnings at their blocks\' lines, clears them when fixed, hovers a type and exits 0 after shutdown', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  lsp.send({ id: 1, method: 'initialize', params: { processId: null, rootUri: null, capabilities: {} } });
  const init = await lsp.next((m) => m.id === 1);
  assert.equal(init.result.capabilities.textDocumentSync, 1);
  assert.equal(init.result.capabilities.hoverProvider, true);
  lsp.send({ method: 'initialized', params: {} });

  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: 1, text: broken } } });
  const open = await lsp.next(diagnosticsFor);
  const errors = open.params.diagnostics.filter((d) => d.severity === 1);
  const warnings = open.params.diagnostics.filter((d) => d.severity === 2);
  assert.deepEqual(errors.map((d) => [d.code, d.range.start.line]), [['missing_required_field', 4]]);
  assert.deepEqual(warnings.map((d) => [d.code, d.range.start.line]), [['heading-jump', 3]]);
  assert.equal(warnings[0].range.start.character, 4);

  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: URI, version: 2 }, contentChanges: [{ text: fixed }] } });
  assert.deepEqual((await lsp.next(diagnosticsFor)).params.diagnostics, []);

  lsp.send({ id: 2, method: 'textDocument/hover', params: { textDocument: { uri: URI }, position: { line: 5, character: 18 } } });
  const hover = await lsp.next((m) => m.id === 2);
  assert.match(hover.result.contents.value, /^```text\ncallout: widget\n/);
  for (const field of ['collapsible', 'slots', 'tone']) assert.match(hover.result.contents.value, new RegExp(`\\n {2}${field} `));
  lsp.send({ id: 3, method: 'textDocument/hover', params: { textDocument: { uri: URI }, position: { line: 5, character: 40 } } });
  assert.equal((await lsp.next((m) => m.id === 3)).result, null);

  lsp.send({ method: 'textDocument/didClose', params: { textDocument: { uri: URI } } });
  assert.deepEqual((await lsp.next(diagnosticsFor)).params.diagnostics, []);
  lsp.send({ id: 4, method: 'shutdown' });
  assert.equal((await lsp.next((m) => m.id === 4)).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('lsp diagnostics: bad JSON at its line and column, none for a file that is not a doc, a bare blocks array placed too', { timeout: LSP_TIMEOUT_MS }, () => {
  const bad = diagnostics('{\n  "blocks": [\n    { "type": "paragraph", }\n  ]\n}', null);
  assert.deepEqual(bad.map((d) => [d.code, d.severity, d.range.start]), [['json', 1, { line: 2, character: 27 }]]);
  assert.deepEqual(diagnostics('{ "name": "not-a-doc", "version": "1.0.0" }', null), []);
  const bare = diagnostics('[\n  { "type": "heading", "level": 1, "text": "A" },\n  { "type": "heading", "level": 3, "text": "B" }\n]', null);
  assert.deepEqual(bare.map((d) => [d.code, d.range.start.line]), [['heading-jump', 2]]);
});

test('lsp exits 1 on exit without shutdown, and a stray request gets method not found', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  lsp.send({ id: 1, method: 'workspace/executeCommand', params: { command: 'nothing' } });
  assert.equal((await lsp.next((m) => m.id === 1)).error.code, -32601);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 1);
});

test('lsp warns on heading-case when portable-doc.json sets lint.headingCase', { timeout: LSP_TIMEOUT_MS }, () => {
  const text = '{\n  "blocks": [\n    { "type": "heading", "level": 1, "text": "Install The Tool" }\n  ]\n}';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-case-'));
  try {
    const doc = path.join(dir, 'guide.json');
    assert.equal(lintOptions(doc).headingCase, undefined);
    assert.ok(!diagnostics(text, doc).some((d) => d.code === 'heading-case'), 'no case set, no heading-case');
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "lint": { "headingCase": "sentence" } }');
    assert.equal(lintOptions(doc).headingCase, 'sentence');
    const found = diagnostics(text, doc).filter((d) => d.code === 'heading-case');
    assert.deepEqual(found.map((d) => [d.severity, d.range.start.line]), [[2, 2]]);
    assert.match(found[0].message, /Install the tool/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
