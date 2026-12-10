import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { configChanged } from './lsp-budget.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const BUDGET_CODES = ['doc-words', 'doc-minutes', 'section-words', 'section-minutes'];

/** portable-doc lsp as a child: send, ask, the next diagnostics it publishes for a uri, and its exit. */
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
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return next((m) => m.id === n);
    },
    published: (uri) => next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri).then((m) => m.params.diagnostics.filter((d) => BUDGET_CODES.includes(d.code))),
    exited,
  };
}

// A doc of one section: the heading "Harbour notes" (2 words) and a paragraph of `words` - 2 more.
const sentence = 'Boats leave at noon.';
const docOf = (words) => {
  const rest = words - 2;
  const text = [...Array(Math.floor(rest / 4)).fill(sentence), ...Array(rest % 4).fill('Rope')].join(' ');
  return ['{', '  "blocks": [', '    { "type": "heading", "level": 2, "text": "Harbour notes" },', `    { "type": "paragraph", "text": ${JSON.stringify(text)} }`, '  ]', '}'].join('\n');
};

test('lsp warns at a section heading over portable-doc.json\'s sectionWords, and follows edits to the doc and the config', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-budget-')));
  const config = path.join(dir, 'portable-doc.json');
  const configUri = pathToFileURL(config).href;
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });

    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: docOf(60) } } });
    assert.deepEqual(await lsp.published(uri), [], 'no config, no budget warning');

    fs.writeFileSync(config, '{ "budget": { "sectionWords": 50 } }');
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: configUri, type: 1 }] } });
    const over = await lsp.published(uri);
    assert.equal(over.length, 1, 'one budget warning');
    assert.equal(over[0].severity, 2);
    assert.equal(over[0].code, 'section-words');
    assert.equal(over[0].range.start.line, 2, 'at the section heading');
    assert.match(over[0].message, /has 60 words, over the budget of 50/);

    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: docOf(40) }] } });
    assert.deepEqual(await lsp.published(uri), [], 'edited under the limit, the warning clears');

    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 3 }, contentChanges: [{ text: docOf(60) }] } });
    assert.equal((await lsp.published(uri)).length, 1, 'over again');

    fs.writeFileSync(config, '{ "budget": { "sectionWords": 70 } }');
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: configUri, type: 2 }] } });
    assert.deepEqual(await lsp.published(uri), [], 'a raised limit clears it');

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('only a change naming portable-doc.json counts as a config change', { timeout: LSP_TIMEOUT_MS }, () => {
  assert.equal(configChanged({ changes: [{ uri: 'file:///w/portable-doc.json', type: 2 }] }), true);
  assert.equal(configChanged({ changes: [{ uri: 'file:///w/guide.json', type: 2 }] }), false);
  assert.equal(configChanged({}), false);
});
