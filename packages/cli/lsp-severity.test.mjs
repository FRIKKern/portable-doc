// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp publishes each lint problem at the severity portable-doc.json's lint.severity gives its
// rule, as check does: error as an Error, warning as a Warning, off not at all, and follows the file's edits.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const ERROR = 1;
const WARNING = 2;
const CODES = ['heading-jump', 'long-sentence'];

const text = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: text(value) });
// An h1 then an h3 (heading-jump at /blocks/1), then a 40-word sentence (long-sentence at /blocks/2).
const long = { type: 'paragraph', content: text(`${Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')}.`) };
const DOC = `${JSON.stringify({ blocks: [heading(1, 'Tides'), heading(3, 'Spring tides'), long] }, null, 2)}\n`;

/** portable-doc lsp over stdio: send, ask, the next diagnostics it publishes for a uri (those in CODES), stop and kill. */
function client(cwd) {
  const child = lspChild([BIN, 'lsp', '--stdio'], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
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
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const ask = (method, params) => {
    const n = ++id;
    send({ id: n, method, params });
    return next((m) => m.id === n);
  };
  return {
    send,
    start: async () => (await ask('initialize', { processId: null, rootUri: null, capabilities: {} }), send({ method: 'initialized', params: {} })),
    open: (uri) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: DOC } } }),
    published: (uri) => next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri).then((m) => m.params.diagnostics.filter((d) => CODES.includes(d.code)).map((d) => [d.code, d.severity])),
    async stop() {
      assert.equal((await ask('shutdown')).result, null);
      send({ method: 'exit' });
      return exited;
    },
    kill: () => child.kill(),
  };
}

test('lsp publishes heading-jump as an Error and no long-sentence when lint.severity says so, and a Warning once the config changes', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-severity-')));
  fs.mkdirSync(path.join(dir, '.git'));
  const config = path.join(dir, 'portable-doc.json');
  const severity = (jump) => fs.writeFileSync(config, JSON.stringify({ lint: { severity: { 'heading-jump': jump, 'long-sentence': 'off' } } }));
  fs.writeFileSync(path.join(dir, 'guide.json'), DOC);
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const lsp = client(os.tmpdir());
  try {
    severity('error');
    await lsp.start();
    lsp.open(uri);
    assert.deepEqual(await lsp.published(uri), [['heading-jump', ERROR]], 'one Error, nothing for the sentence');

    severity('warning');
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: pathToFileURL(config).href, type: 2 }] } });
    assert.deepEqual(await lsp.published(uri), [['heading-jump', WARNING]], 'the changed config republishes it as a Warning');
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('with no lint.severity, lsp publishes both lint problems as Warnings', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-severity-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'guide.json'), DOC);
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const lsp = client(os.tmpdir());
  try {
    await lsp.start();
    lsp.open(uri);
    assert.deepEqual(await lsp.published(uri), [['heading-jump', WARNING], ['long-sentence', WARNING]]);
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
