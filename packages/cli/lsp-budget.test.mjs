// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp's size budget over the stdio server: a section over portable-doc.json's sectionWords
// gets one Warning at its heading naming the count and the limit, an edit under it clears it, a raised
// limit in portable-doc.json clears it once the editor says the file changed, and no config gives none. Synthetic docs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BUDGET_RULES } from './budget.js';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask, next(predicate) for the next message it sends that matches, and its exit. */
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

// `n` words of short sentences, so no lint rule on sentence length counts.
const WORDS = 'Boats leave the quiet harbour at noon when tides rise'.split(' ');
const prose = (n) => Array.from({ length: n }, (_, i) => WORDS[i % WORDS.length] + (i % WORDS.length === WORDS.length - 1 || i === n - 1 ? '.' : '')).join(' ');
// An intro paragraph of 5 words, then a "Moorings" section (heading on line 4) of 1 + `words` words.
const doc = (words) =>
  `{\n  "title": "Harbour guide",\n  "blocks": [\n    { "type": "paragraph", "content": [{ "type": "text", "value": "${prose(5)}" }] },\n    { "type": "heading", "level": 2, "content": [{ "type": "text", "value": "Moorings" }] },\n    { "type": "paragraph", "content": [{ "type": "text", "value": "${prose(words)}" }] }\n  ]\n}\n`;
const budgetOf = (list) => list.filter((d) => Object.values(BUDGET_RULES).includes(d.code));

test('lsp warns at the heading of a section over portable-doc.json\'s sectionWords, live as the doc and the config change', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-budget-')));
  const lsp = client();
  try {
    // A .git in each folder, so the config search stops there.
    fs.mkdirSync(path.join(dir, 'budgeted', '.git'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'plain', '.git'), { recursive: true });
    const config = path.join(dir, 'budgeted', 'portable-doc.json');
    fs.writeFileSync(config, '{ "budget": { "sectionWords": 50 } }');
    const uri = pathToFileURL(path.join(dir, 'budgeted', 'guide.json')).href;
    const plain = pathToFileURL(path.join(dir, 'plain', 'guide.json')).href;
    const published = (u) => (m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === u;

    await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });

    // 1 heading word and 59 more: 60, over 50, warned once at the heading's line.
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: doc(59) } } });
    let over = budgetOf((await lsp.next(published(uri))).params.diagnostics);
    assert.equal(over.length, 1, JSON.stringify(over));
    assert.equal(over[0].severity, 2);
    assert.equal(over[0].code, 'section-words');
    assert.equal(over[0].range.start.line, 4);
    assert.match(over[0].message, /\b60 words\b/);
    assert.match(over[0].message, /\b50\b/);

    // Edited to 41 words: under the limit, no warning.
    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: doc(40) }] } });
    assert.deepEqual(budgetOf((await lsp.next(published(uri))).params.diagnostics), []);

    // Back over, then the limit raised to 70 in portable-doc.json: the open doc is checked again and clears.
    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 3 }, contentChanges: [{ text: doc(59) }] } });
    assert.equal(budgetOf((await lsp.next(published(uri))).params.diagnostics).length, 1);
    fs.writeFileSync(config, '{ "budget": { "sectionWords": 70 } }');
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: pathToFileURL(config).href, type: 2 }] } });
    assert.deepEqual(budgetOf((await lsp.next(published(uri))).params.diagnostics), []);

    // No portable-doc.json: the same 60-word section gets no budget warning.
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: plain, languageId: 'json', version: 1, text: doc(59) } } });
    assert.deepEqual(budgetOf((await lsp.next(published(plain))).params.diagnostics), []);

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
