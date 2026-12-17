// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp and {{name}} vars, with portable-doc.json setting { version: "2.3" }: v{{version}} gets the
// inlay hint "= 2.3", typing {{ve offers version, {{verison}} gets check's unknown-var Warning naming version,
// a {{name}} in a code block or code mark gets nothing, and portable-doc.json changed to 2.4 moves the hint.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const WARNING = 2;

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const DOC = `${JSON.stringify(
  {
    blocks: [
      { type: 'paragraph', content: [text('v{{version}} and {{verison}}, written '), text('{{nope}}', ['code'])] },
      { type: 'code', value: 'echo {{version}} {{other}}' },
      { type: 'paragraph', content: [text('Ask for {{ve')] },
    ],
  },
  null,
  2,
)}\n`;

/** The LSP position of offset `at` in `text`. */
const position = (text, at) => {
  const before = text.slice(0, at).split('\n');
  return { line: before.length - 1, character: before.at(-1).length };
};

/** portable-doc lsp over stdio: send, ask, the next diagnostics it publishes for a uri, stop and kill. */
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
    ask,
    next,
    start: async () => {
      const init = await ask('initialize', { processId: null, rootUri: null, capabilities: { workspace: { inlayHint: { refreshSupport: true } } } });
      send({ method: 'initialized', params: {} });
      return init;
    },
    open: (uri, text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }),
    published: (uri) => next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri).then((m) => m.params.diagnostics.filter((d) => /-var$/.test(d.code))),
    async stop() {
      assert.equal((await ask('shutdown')).result, null);
      send({ method: 'exit' });
      return exited;
    },
    kill: () => child.kill(),
  };
}

test('lsp hints, completes and warns on {{vars}} from portable-doc.json, as check resolves them', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-vars-')));
  fs.mkdirSync(path.join(dir, '.git'));
  const config = path.join(dir, 'portable-doc.json');
  fs.writeFileSync(config, JSON.stringify({ vars: { version: '2.3', product: 'Acme' } }));
  fs.writeFileSync(path.join(dir, 'notes.json'), DOC);
  const uri = pathToFileURL(path.join(dir, 'notes.json')).href;
  const hints = async () => (await lsp.ask('textDocument/inlayHint', { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: position(DOC, DOC.length) } })).result.filter((h) => h.label.startsWith('= '));
  const lsp = client(os.tmpdir());
  try {
    const init = await lsp.start();
    assert.equal(init.result.capabilities.inlayHintProvider, true);
    lsp.open(uri, DOC);

    // Only the mistyped name in text: not {{ve (no closing braces), {{nope}} in a code mark or anything in the code block.
    const [unknown, ...more] = await lsp.published(uri);
    assert.deepEqual(more, [], 'one var problem');
    const typo = DOC.indexOf('verison');
    assert.deepEqual([unknown.code, unknown.severity, unknown.range], ['unknown-var', WARNING, { start: position(DOC, typo), end: position(DOC, typo + 'verison'.length) }], 'a Warning on the name');
    assert.equal(unknown.message, '{{verison}} is not a var portable-doc.json defines; did you mean {{version}}?', "check's own words");

    // One hint, after v{{version}}'s closing braces; the code block's {{version}} gets none.
    const after = DOC.indexOf('v{{version}}') + 'v{{version}}'.length;
    assert.deepEqual((await hints()).map((h) => [h.label, h.position]), [['= 2.3', position(DOC, after)]]);

    // Typing {{ve offers version with its value, not product.
    const at = DOC.indexOf('{{ve"') + '{{ve'.length;
    const items = (await lsp.ask('textDocument/completion', { textDocument: { uri }, position: position(DOC, at) })).result.items;
    assert.deepEqual(items.map((i) => [i.label, i.detail, i.textEdit.newText]), [['version', '2.3', 'version']]);
    assert.deepEqual(items[0].textEdit.range, { start: position(DOC, at - 2), end: position(DOC, at) }, 'it replaces what is typed');

    // portable-doc.json changes on disk: the editor is asked to refresh hints, and the hint shows the new value.
    fs.writeFileSync(config, JSON.stringify({ vars: { version: '2.4', product: 'Acme' } }));
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: pathToFileURL(config).href, type: 2 }] } });
    const asked = await lsp.next((m) => m.method === 'workspace/inlayHint/refresh');
    lsp.send({ id: asked.id, result: null });
    assert.deepEqual((await lsp.published(uri)).map((d) => d.code), ['unknown-var'], 'checked again, still unknown');
    assert.deepEqual((await hints()).map((h) => h.label), ['= 2.4']);

    // A var portable-doc.json gains clears the Warning.
    fs.writeFileSync(config, JSON.stringify({ vars: { version: '2.4', verison: 'typo' } }));
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: pathToFileURL(config).href, type: 2 }] } });
    assert.deepEqual(await lsp.published(uri), [], 'nothing unknown left');
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
