import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: request(method, params) for its reply, notify(method, params), shown(uri) the diagnostics last published. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  const published = new Map();
  let id = 0;
  child.stdout.on(
    'data',
    framer((m) => {
      if (m.method === 'textDocument/publishDiagnostics') published.set(m.params.uri, m.params.diagnostics);
      else if (m.id !== undefined && m.method === undefined) replies.get(m.id)?.(m);
    }),
  );
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    notify: (method, params) => send({ method, params }),
    // The server answers in order, so once a later request is answered the diagnostics of every earlier change are out.
    shown: async (uri) => (await request('textDocument/documentSymbol', { textDocument: { uri } }), (published.get(uri) ?? []).filter((d) => d.code === 'heading-anchor')),
    stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited),
    kill: () => child.kill(),
  };
}

/** `text` with a WorkspaceEdit's edits for `uri` applied, last first. */
function apply(text, edit, uri) {
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  let out = text;
  for (const e of [...edit.changes[uri]].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return out;
}

const link = (words, href) => `{ "type": "paragraph", "content": [{ "type": "text", "value": "${words}", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const doc = (...blocks) => `{\n  "blocks": [\n    ${blocks.join(',\n    ')}\n  ]\n}\n`;
const guide = doc(
  '{ "type": "heading", "level": 2, "text": "Install" }',
  link('See install', '#install'),
  '{ "type": "heading", "level": 2, "text": "Use it", "id": "usage" }',
  link('See usage', '#usage'),
);
// Another doc: one link to the guide's #install, one to a near name, and its own #install, none of which is the guide's.
const other = doc(link('Install it', './guide.json#install'), link('Not this', './guide.json#installer'), link('Its own', '#install'));
const hrefs = (text) => JSON.parse(text).blocks.flatMap((b) => (b.content ?? []).map((n) => n.marks[0].href));

test('lsp: rewording a heading with no id names the links to its old anchor and offers to update them or keep the anchor as its id; one with an id gets neither', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-heading-rename-')));
  const lsp = client();
  try {
    fs.writeFileSync(path.join(dir, 'guide.json'), guide);
    fs.writeFileSync(path.join(dir, 'other.json'), other);
    // Each change is checked at once, so shown() reads its diagnostics after one round trip.
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "lsp": { "debounceMs": 0 } }');
    const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
    const otherUri = pathToFileURL(path.join(dir, 'other.json')).href;
    await lsp.request('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    lsp.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'json', version: 1, text: guide } });
    assert.deepEqual(await lsp.shown(uri), [], 'nothing reworded yet');
    const change = async (text, version) => (lsp.notify('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] }), lsp.shown(uri));
    const actions = async (text, line) =>
      (await lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: { line, character: 6 }, end: { line, character: 6 } }, context: { diagnostics: [] } })).result.filter((a) => /^Update links|^Keep the old anchor/.test(a.title));

    // Install becomes Installing: #install in the guide and ./guide.json#install in the other doc still point at the old anchor.
    const reworded = guide.replace('"Install"', '"Installing"');
    const [d, ...more] = await change(reworded, 2);
    assert.deepEqual(more, []);
    assert.equal(d.message, '2 links still point to #install');
    assert.equal(d.severity, 3);
    assert.equal(d.range.start.line, 2);

    const [update, keep, ...rest] = await actions(reworded, 2);
    assert.deepEqual(rest, []);
    assert.equal(update.title, 'Update links to #installing');
    assert.equal(update.kind, 'quickfix');
    assert.deepEqual(Object.keys(update.edit.changes).sort(), [uri, otherUri].sort());
    const updated = apply(reworded, update.edit, uri);
    assert.deepEqual(hrefs(updated), ['#installing', '#usage']);
    assert.deepEqual(hrefs(apply(other, update.edit, otherUri)), ['./guide.json#installing', './guide.json#installer', '#install']);
    // The rest of each doc stays as written: only the link strings change.
    assert.equal(updated, reworded.replace('"href": "#install"', '"href": "#installing"'));
    // The editor applies the whole edit: the other doc changes on disk too.
    fs.writeFileSync(path.join(dir, 'other.json'), apply(other, update.edit, otherUri));
    lsp.notify('workspace/didChangeWatchedFiles', { changes: [{ uri: otherUri, type: 2 }] });
    assert.deepEqual(await change(updated, 3), [], 'no link left on the old anchor');
    fs.writeFileSync(path.join(dir, 'other.json'), other);
    lsp.notify('workspace/didChangeWatchedFiles', { changes: [{ uri: otherUri, type: 2 }] });

    assert.equal(keep.title, "Keep the old anchor as this heading's id");
    const kept = apply(reworded, keep.edit, uri);
    assert.equal(kept, reworded.replace('"type": "heading", "level": 2, "text": "Installing"', '"type": "heading", "id": "install", "level": 2, "text": "Installing"'));
    assert.deepEqual(await change(kept, 4), [], 'the old anchor resolves again');

    // A heading with an id keeps its anchor through a reword: no diagnostic, no fix.
    const withId = guide.replace('"Use it"', '"Using it"');
    assert.deepEqual(await change(withId, 5), []);
    assert.deepEqual(await actions(withId, 4), []);

    // The old anchor is remembered until the doc is saved: after a save the new words are the baseline.
    assert.equal((await change(reworded, 6)).length, 1);
    lsp.notify('textDocument/didSave', { textDocument: { uri } });
    assert.deepEqual(await lsp.shown(uri), []);
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
  }
});
