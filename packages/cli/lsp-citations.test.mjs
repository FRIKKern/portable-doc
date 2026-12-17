// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp and [@key] citations, with portable-doc.json naming a references doc: completion after
// [@la offers lamport1994 with its line, hover on [@knuth1984] shows its reference, [@lamprt1994] gets a
// citation-missing Warning with a quick fix to lamport1994, and a reference added on disk clears it.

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

const KNUTH = 'Knuth, D. E. (1984). Literate Programming. The Computer Journal.';
const LAMPORT = 'Lamport, L. (1994). LaTeX: A Document Preparation System. Addison-Wesley.';
const entry = (id, words, href) => ({ type: 'paragraph', id, content: [{ type: 'text', value: words }, ...(href ? [{ type: 'text', value: ' ' }, { type: 'link', href, children: [{ type: 'text', value: href }] }] : [])] });
const REFS = { title: 'References', blocks: [entry('knuth1984', KNUTH, 'https://doi.org/10.1093/comjnl/27.2.97'), entry('lamport1994', LAMPORT)] };
const cite = (key) => ({ type: 'code', value: `[@${key}]` });
const DOC = `${JSON.stringify({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Programs are read ' }, cite('knuth1984'), { type: 'text', value: ', and typeset ' }, cite('lamprt1994'), { type: 'text', value: '.' }] }] }, null, 2)}\n`;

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
    start: async () => {
      const init = await ask('initialize', { processId: null, rootUri: null, capabilities: {} });
      send({ method: 'initialized', params: {} });
      return init;
    },
    open: (uri, text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }),
    published: (uri) => next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri).then((m) => m.params.diagnostics.filter((d) => d.code === 'citation-missing')),
    async stop() {
      assert.equal((await ask('shutdown')).result, null);
      send({ method: 'exit' });
      return exited;
    },
    kill: () => child.kill(),
  };
}

test('lsp completes, hovers and warns on [@key] citations from the references doc portable-doc.json names', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-citations-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ references: 'refs.json' }));
  const refs = path.join(dir, 'refs.json');
  fs.writeFileSync(refs, JSON.stringify(REFS, null, 2));
  fs.writeFileSync(path.join(dir, 'essay.json'), DOC);
  const uri = pathToFileURL(path.join(dir, 'essay.json')).href;
  const lsp = client(os.tmpdir());
  try {
    const init = await lsp.start();
    assert.ok(init.result.capabilities.completionProvider.triggerCharacters.includes('@'), '@ asks for completion');
    lsp.open(uri, DOC);

    const [missing, ...more] = await lsp.published(uri);
    assert.deepEqual(more, [], 'only the mistyped key is missing');
    const typo = DOC.indexOf('lamprt1994');
    assert.deepEqual([missing.severity, missing.range], [WARNING, { start: position(DOC, typo), end: position(DOC, typo + 'lamprt1994'.length) }], 'a Warning on the key itself');
    assert.match(missing.message, /\[@lamprt1994\] is not in the references; did you mean lamport1994\?/);

    const actions = (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: missing.range, context: { diagnostics: [missing] } })).result;
    const fix = actions.find((a) => a.title === 'Change to @lamport1994');
    assert.ok(fix, 'a quick fix to the closest key');
    assert.deepEqual(fix.edit.changes[uri], [{ range: missing.range, newText: 'lamport1994' }]);

    // Typing [@la in a new citation: lamport1994 is offered with its line, knuth1984 is filtered out.
    const at = DOC.indexOf('[@lamprt1994]') + '[@la'.length;
    const items = (await lsp.ask('textDocument/completion', { textDocument: { uri }, position: position(DOC, at) })).result.items;
    assert.deepEqual(
      items.map((i) => [i.label, i.detail, i.textEdit.newText]),
      [['lamport1994', LAMPORT, 'lamport1994']],
    );
    assert.deepEqual(items[0].textEdit.range, { start: position(DOC, at - 2), end: position(DOC, at) }, 'it replaces what is typed');

    const hover = (await lsp.ask('textDocument/hover', { textDocument: { uri }, position: position(DOC, DOC.indexOf('knuth1984') + 3) })).result;
    assert.ok(hover.contents.value.includes('knuth1984'), hover.contents.value);
    assert.ok(hover.contents.value.includes('Literate Programming'), hover.contents.value);
    assert.ok(hover.contents.value.includes('10.1093/comjnl/27.2.97'), 'the full line, its doi too');

    // The references doc changes on disk: it is read again, and the key it gains is no longer missing.
    fs.writeFileSync(refs, JSON.stringify({ ...REFS, blocks: [...REFS.blocks, entry('lamprt1994', 'A key kept as mistyped.')] }, null, 2));
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: pathToFileURL(refs).href, type: 2 }] } });
    assert.deepEqual(await lsp.published(uri), [], 'the new entry clears the Warning');
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
