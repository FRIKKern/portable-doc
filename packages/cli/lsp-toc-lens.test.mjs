// portable-doc lsp's stale toc (lsp-toc.js), over the stdio server: a toc block that misses a new heading gets the
// stale-toc Information and the lens "Contents out of date — refresh"; running the lens's command sends the editor
// toc --write's doc as workspace/applyEdit, and then the lens reads "Contents match the headings".
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-toc/harbour.json';

/** portable-doc lsp as a child: request(method, params), notify, the next message of a method, answer(id, result), stop() and kill(). */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  const waiting = [];
  let id = 0;
  child.stdout.on('data', framer((m) => {
    if (m.method === undefined) return replies.get(m.id)?.(m);
    const at = waiting.findIndex((w) => w.method === m.method && (m.method !== 'textDocument/publishDiagnostics' || m.params.uri === URI));
    if (at !== -1) waiting.splice(at, 1)[0].resolve(m);
  }));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request: (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params }))),
    notify: (method, params) => send({ method, params }),
    next: (method) => new Promise((resolve) => waiting.push({ method, resolve })),
    answer: (to, result) => send({ id: to, result }),
    stop: async () => {
      const done = new Promise((resolve) => (replies.set(++id, resolve), send({ id, method: 'shutdown' })));
      await done;
      send({ method: 'exit' });
      return exited;
    },
    kill: () => child.kill(),
  };
}

/** `text` with one workspace edit's change to URI applied. */
function apply(text, edit) {
  const [{ range, newText }] = edit.changes[URI];
  const starts = [0];
  for (const m of text.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = (p) => starts[p.line] + p.character;
  return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
}

// The toc lists the h1 and Moorings; the h2 Fuel was added after it was written.
const DOC = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 1, "text": "Harbour guide" },',
  '    {',
  '      "type": "toc",',
  '      "items": [',
  '        { "text": "Harbour guide", "level": 1, "anchor": "harbour-guide" },',
  '        { "text": "Moorings", "level": 2, "anchor": "moorings" }',
  '      ]',
  '    },',
  '    { "type": "heading", "level": 2, "text": "Moorings" },',
  '    { "type": "paragraph", "text": "Tie up at the east pier." },',
  '    { "type": "heading", "level": 2, "text": "Fuel" },',
  '    { "type": "paragraph", "text": "Diesel at the north quay." }',
  '  ]',
  '}',
].join('\n');
const TOC_LINE = 3;

test('lsp marks a stale toc with stale-toc and a refresh lens; the lens gives toc --write\'s doc, then reads Contents match the headings', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-toc-lens-'));
  try {
    const init = await lsp.request('initialize', { processId: null, rootUri: null, capabilities: { workspace: { applyEdit: true } } });
    assert.ok(init.result.capabilities.executeCommandProvider.commands.includes('portable-doc.refreshContents'));

    const opened = lsp.next('textDocument/publishDiagnostics');
    lsp.notify('textDocument/didOpen', { textDocument: { uri: URI, languageId: 'json', version: 1, text: DOC } });
    const stale = (await opened).params.diagnostics.filter((d) => d.code === 'stale-toc');
    assert.equal(stale.length, 1, 'one stale-toc diagnostic');
    assert.equal(stale[0].severity, 3, 'an Information');
    assert.equal(stale[0].range.start.line, TOC_LINE, 'on the toc block');
    assert.match(stale[0].message, /^Contents out of date/);

    const tocLens = async () => (await lsp.request('textDocument/codeLens', { textDocument: { uri: URI } })).result.filter((l) => /^Contents /.test(l.command.title));
    const [lens, ...more] = await tocLens();
    assert.equal(more.length, 0, 'one toc lens');
    assert.equal(lens.command.title, 'Contents out of date — refresh');
    assert.equal(lens.range.start.line, TOC_LINE, 'above the toc block');
    assert.equal(lens.command.command, 'portable-doc.refreshContents');

    // Running the lens's command sends the edit to the editor, as workspace/applyEdit.
    const asked = lsp.next('workspace/applyEdit');
    const ran = await lsp.request('workspace/executeCommand', { command: lens.command.command, arguments: lens.command.arguments });
    assert.equal(ran.error, undefined, JSON.stringify(ran.error));
    const applyEdit = await asked;
    lsp.answer(applyEdit.id, { applied: true });
    const after = apply(DOC, applyEdit.params.edit);

    const file = path.join(dir, 'harbour.json');
    fs.writeFileSync(file, DOC);
    const written = spawnSync(process.execPath, [BIN, 'toc', file], { encoding: 'utf8' });
    assert.equal(written.status, 0, written.stderr);
    assert.equal(after, written.stdout, 'the refreshed doc is the one toc --write writes');
    assert.deepEqual(JSON.parse(after).blocks[1].items.map((i) => i.text), ['Harbour guide', 'Moorings', 'Fuel']);

    const changed = lsp.next('textDocument/publishDiagnostics');
    lsp.notify('textDocument/didChange', { textDocument: { uri: URI, version: 2 }, contentChanges: [{ text: after }] });
    assert.deepEqual((await changed).params.diagnostics.filter((d) => d.code === 'stale-toc'), [], 'no stale-toc once refreshed');
    const fresh = await tocLens();
    assert.deepEqual(fresh.map((l) => [l.command.title, l.command.command]), [['Contents match the headings', '']]);

    // Up to date, the command has nothing to send and says so.
    const again = await lsp.request('workspace/executeCommand', { command: 'portable-doc.refreshContents', arguments: [URI] });
    assert.ok(again.error, 'refused when the toc matches');

    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
