// portable-doc lsp's doc lens (lsp-doc-lens.js), over the stdio server: line 0 of each open doc reads its words,
// reading time and problem count, follows the edits, and adds the percent of budget.docWords used when one is set.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask(method, params) for its reply, next(match) for the next message that matches. */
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
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  let id = 0;
  return {
    send,
    next,
    ask(method, params) {
      const n = ++id;
      send({ id: n, method, params });
      return next((m) => m.id === n && m.method === undefined);
    },
    exited,
    kill: () => child.kill(),
  };
}

// Twelve words a sentence, none twice in a row; a paragraph of 114 words is nine sentences and a half.
const SENTENCE = 'Boats leave the harbour at dawn when wind turns west and gulls.';
const PARA = `${Array(9).fill(SENTENCE).join(' ')} Boats leave the harbour at dawn.`;
const block = (b) => `    ${JSON.stringify(b)}`;
const doc = (...blocks) => `{\n  "blocks": [\n${blocks.map(block).join(',\n')}\n  ]\n}\n`;
const HEADING = { type: 'heading', level: 1, text: 'Field notes' };
const WORDS = { type: 'paragraph', text: PARA };
const EMPTY = { type: 'paragraph', text: '' };
// 2 + 114 + 114 words; the two empty paragraphs are two empty-paragraph warnings and no words.
const BROKEN = doc(HEADING, WORDS, EMPTY, WORDS, EMPTY);
const FIXED = doc(HEADING, WORDS, WORDS);

test('lsp lenses line 0 of a doc with its words, reading time and problems, as it is typed, and its docWords budget use', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-doc-lens-')));
  const lsp = client();
  try {
    fs.mkdirSync(path.join(dir, 'plain'));
    fs.mkdirSync(path.join(dir, 'budgeted'));
    fs.writeFileSync(path.join(dir, 'budgeted', 'portable-doc.json'), '{ "budget": { "docWords": 200 } }\n');
    const plain = pathToFileURL(path.join(dir, 'plain', 'notes.json')).href;
    const budgeted = pathToFileURL(path.join(dir, 'budgeted', 'notes.json')).href;
    const published = (uri) => (m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri;
    const docLens = async (uri) => {
      const lenses = (await lsp.ask('textDocument/codeLens', { textDocument: { uri } })).result;
      const top = lenses.filter((l) => / · \d+ min · /.test(l.command.title));
      assert.equal(top.length, 1, JSON.stringify(lenses));
      assert.deepEqual(top[0].range, { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } });
      return top[0].command;
    };

    await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });

    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: plain, languageId: 'json', version: 1, text: BROKEN } } });
    const opened = await lsp.next(published(plain));
    assert.deepEqual(opened.params.diagnostics.map((d) => d.code), ['empty-paragraph', 'empty-paragraph']);
    // No workspace folder holds it, so clicking runs nothing.
    assert.deepEqual(await docLens(plain), { title: '230 words · 1 min · 2 problems', command: '' });

    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: plain, version: 2 }, contentChanges: [{ text: FIXED }] } });
    assert.deepEqual((await lsp.next(published(plain))).params.diagnostics, []);
    assert.equal((await docLens(plain)).title, '230 words · 1 min · no problems');

    // Over a docWords budget of 200: its warning is a third problem, and the lens shows 115% used.
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: budgeted, languageId: 'json', version: 1, text: BROKEN } } });
    const over = await lsp.next(published(budgeted));
    assert.deepEqual(over.params.diagnostics.map((d) => d.code).sort(), ['doc-words', 'empty-paragraph', 'empty-paragraph']);
    assert.equal((await docLens(budgeted)).title, '230 words · 1 min · 3 problems · 115% of budget');

    // A file that is not a doc gets no lens.
    const other = pathToFileURL(path.join(dir, 'plain', 'package.json')).href;
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: other, languageId: 'json', version: 1, text: '{ "name": "x" }' } } });
    await lsp.next(published(other));
    assert.deepEqual((await lsp.ask('textDocument/codeLens', { textDocument: { uri: other } })).result, []);

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
