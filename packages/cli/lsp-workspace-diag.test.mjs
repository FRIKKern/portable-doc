import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { diagnostics, frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask, next(predicate) for the next message it sends that matches, and its exit. */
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
    next,
    seen,
    exited,
  };
}

const heading = '{ "type": "heading", "level": 2, "text": "Moorings" }';
const linked = (href) => `{ "type": "paragraph", "content": [{ "type": "text", "value": "fees", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const doc = (...blocks) => `{\n  "blocks": [\n    ${blocks.join(',\n    ')}\n  ]\n}\n`;
const codes = (list) => list.map((d) => d.code).sort();

test('lsp checks every doc under the workspace folder: pushed after initialized, pulled with resultIds, pushed again when a file changes on disk', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-ws-')));
  const lsp = client();
  try {
    fs.writeFileSync(path.join(dir, 'invalid.json'), doc(heading, '{ "text": "A block with no type" }'));
    fs.writeFileSync(path.join(dir, 'dead.json'), doc(heading, linked('./missing.json')));
    fs.writeFileSync(path.join(dir, 'clean.json'), doc(heading, '{ "type": "paragraph", "text": "Boats leave at noon." }'));
    fs.mkdirSync(path.join(dir, 'drafts'));
    fs.writeFileSync(path.join(dir, 'drafts', 'skipped.json'), doc('{ "text": "Excluded, so never checked" }'));
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "exclude": ["drafts"] }');
    const uri = (name) => pathToFileURL(path.join(dir, name)).href;
    const published = (name) => (m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri(name);

    // A client with no pull support gets every doc's problems pushed after initialized; the clean doc has none to push.
    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    assert.deepEqual(init.result.capabilities.diagnosticProvider, { interFileDependencies: true, workspaceDiagnostics: true });
    lsp.send({ method: 'initialized', params: {} });
    assert.deepEqual(codes((await lsp.next(published('invalid.json'))).params.diagnostics), ['missing_required_field']);
    assert.deepEqual(codes((await lsp.next(published('dead.json'))).params.diagnostics), ['dead-link']);

    // workspace/diagnostic: a full report per doc, the excluded one left out.
    const first = (await lsp.ask('workspace/diagnostic', { previousResultIds: [] })).result.items;
    assert.deepEqual(first.map((r) => [r.uri, r.kind]).sort(), [[uri('clean.json'), 'full'], [uri('dead.json'), 'full'], [uri('invalid.json'), 'full']]);
    const of = (name) => first.find((r) => r.uri === uri(name));
    assert.deepEqual(codes(of('invalid.json').items), ['missing_required_field']);
    assert.deepEqual(codes(of('dead.json').items), ['dead-link']);
    assert.deepEqual(of('clean.json').items, []);
    assert.equal(of('invalid.json').items[0].severity, 1);

    // The same request with the resultIds it gave: every doc unchanged.
    const again = (await lsp.ask('workspace/diagnostic', { previousResultIds: first.map((r) => ({ uri: r.uri, value: r.resultId })) })).result.items;
    assert.deepEqual(again.map((r) => r.kind), ['unchanged', 'unchanged', 'unchanged']);

    // The dead link's target made, and its doc changed on disk: its diagnostics are pushed again, now empty.
    fs.writeFileSync(path.join(dir, 'missing.json'), doc(heading));
    fs.writeFileSync(path.join(dir, 'dead.json'), doc(heading, linked('./missing.json'), '{ "type": "paragraph", "text": "Pay at the office." }'));
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('dead.json'), type: 2 }] } });
    assert.deepEqual((await lsp.next(published('dead.json'))).params.diagnostics, []);
    const after = (await lsp.ask('workspace/diagnostic', { previousResultIds: first.map((r) => ({ uri: r.uri, value: r.resultId })) })).result.items;
    const now = after.find((r) => r.uri === uri('dead.json'));
    assert.deepEqual([now.kind, now.items], ['full', []]);
    assert.equal(after.find((r) => r.uri === uri('invalid.json')).kind, 'unchanged');

    // An open doc keeps its live diagnostics: the workspace report for it is empty.
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('invalid.json'), languageId: 'json', version: 1, text: doc(heading) } } });
    assert.deepEqual((await lsp.next(published('invalid.json'))).params.diagnostics, []);
    const open = (await lsp.ask('workspace/diagnostic', {})).result.items;
    assert.deepEqual(open.find((r) => r.uri === uri('invalid.json')).items, []);
    assert.ok(!lsp.seen.some((m) => m.params?.uri === uri('drafts/skipped.json')), 'an excluded doc is never checked');

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('lsp diagnostics warn on a doc over portable-doc.json\'s budget, as check does', { timeout: LSP_TIMEOUT_MS }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-budget-'));
  try {
    const file = path.join(dir, 'guide.json');
    const text = doc(heading, '{ "type": "paragraph", "text": "Boats leave the harbour at noon every day." }');
    assert.ok(!diagnostics(text, file).some((d) => d.code === 'doc-words'), 'no budget, no budget warning');
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "budget": { "docWords": 3 } }');
    const over = diagnostics(text, file).filter((d) => d.code === 'doc-words');
    assert.deepEqual(over.map((d) => [d.severity, d.range.start.line]), [[2, 0]]);
    assert.match(over[0].message, /over the budget of 3 \(docWords\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
