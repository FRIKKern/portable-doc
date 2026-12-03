import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) for the response, tell(method, params) to notify, diagnostics(uri, n) for its nth publish. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  const published = new Map();
  const listeners = [];
  child.stdout.on('data', framer((m) => {
    if (m.id !== undefined && waiting.has(m.id)) return waiting.get(m.id)(m);
    if (m.method !== 'textDocument/publishDiagnostics') return;
    const list = published.get(m.params.uri) ?? [];
    list.push(m.params.diagnostics);
    published.set(m.params.uri, list);
    for (const l of listeners.splice(0)) l();
  }));
  let id = 0;
  return {
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    tell: (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params })),
    async diagnostics(uri, n) {
      while ((published.get(uri) ?? []).length < n) await new Promise((resolve) => listeners.push(resolve));
      return published.get(uri)[n - 1];
    },
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
  };
}

const text = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const json = (blocks) => `${JSON.stringify({ blocks }, null, 2)}\n`;

/** `source` with the edits applied, last first, parsed. */
function applied(source, edits) {
  let out = source;
  const starts = [0, ...[...out.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return JSON.parse(out);
}

test('changing a heading with no id from Install to Installing offers to update its links or keep #install as its id', { timeout: 30000 }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-heading-rename-')));
  const before = [{ type: 'heading', level: 2, text: 'Install' }, para(text('see '), text('install', '#install')), { type: 'heading', level: 2, text: 'Setup', id: 'setup' }];
  const after = [{ type: 'heading', level: 2, text: 'Installing' }, ...before.slice(1)];
  fs.writeFileSync(path.join(dir, 'guide.json'), json(before));
  const other = json([para(text('how to install', './guide.json#install')), para(text('elsewhere', 'https://example.com/guide.json#install'))]);
  fs.writeFileSync(path.join(dir, 'other.json'), other);
  const guide = pathToFileURL(path.join(dir, 'guide.json')).href;
  const otherUri = pathToFileURL(path.join(dir, 'other.json')).href;

  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  lsp.tell('textDocument/didOpen', { textDocument: { uri: guide, languageId: 'json', version: 1, text: json(before) } });
  assert.ok(!(await lsp.diagnostics(guide, 1)).some((d) => d.code === 'heading-anchor'));

  const changed = json(after);
  lsp.tell('textDocument/didChange', { textDocument: { uri: guide, version: 2 }, contentChanges: [{ text: changed }] });
  const found = (await lsp.diagnostics(guide, 2)).filter((d) => d.code === 'heading-anchor');
  assert.equal(found.length, 1);
  assert.equal(found[0].message, '2 links still point to #install');
  assert.equal(found[0].severity, 3);

  const { result } = await lsp.ask('textDocument/codeAction', { textDocument: { uri: guide }, range: found[0].range, context: { diagnostics: found } });
  const update = result.find((a) => a.title === 'Update links to #installing');
  const keep = result.find((a) => a.title === "Keep the old anchor as this heading's id");
  assert.ok(update && keep);
  assert.deepEqual(Object.keys(update.edit.changes).sort(), [guide, otherUri].sort());
  assert.equal(applied(changed, update.edit.changes[guide]).blocks[1].content[1].marks[0].href, '#installing');
  const moved = applied(other, update.edit.changes[otherUri]);
  assert.equal(moved.blocks[0].content[0].marks[0].href, './guide.json#installing');
  assert.equal(moved.blocks[1].content[0].marks[0].href, 'https://example.com/guide.json#install');
  const kept = applied(changed, keep.edit.changes[guide]);
  assert.equal(kept.blocks[0].id, 'install');
  assert.equal(kept.blocks[0].text, 'Installing');

  // Saved: the old anchor is let go.
  lsp.tell('textDocument/didSave', { textDocument: { uri: guide } });
  assert.ok(!(await lsp.diagnostics(guide, 3)).some((d) => d.code === 'heading-anchor'));
  await lsp.close();
});

test('a heading with an id keeps its anchor when its words change, so it gets neither the diagnostic nor the fixes', { timeout: 30000 }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-heading-rename-id-')));
  const before = [{ type: 'heading', level: 2, text: 'Install', id: 'install' }, para(text('install', '#install'))];
  const after = [{ type: 'heading', level: 2, text: 'Installing', id: 'install' }, before[1]];
  fs.writeFileSync(path.join(dir, 'guide.json'), json(before));
  fs.writeFileSync(path.join(dir, 'other.json'), json([para(text('install', './guide.json#install'))]));
  const guide = pathToFileURL(path.join(dir, 'guide.json')).href;

  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  lsp.tell('textDocument/didOpen', { textDocument: { uri: guide, languageId: 'json', version: 1, text: json(before) } });
  await lsp.diagnostics(guide, 1);
  lsp.tell('textDocument/didChange', { textDocument: { uri: guide, version: 2 }, contentChanges: [{ text: json(after) }] });
  assert.ok(!(await lsp.diagnostics(guide, 2)).some((d) => d.code === 'heading-anchor'));
  const { result } = await lsp.ask('textDocument/codeAction', { textDocument: { uri: guide }, range: { start: { line: 4, character: 6 }, end: { line: 4, character: 6 } }, context: { diagnostics: [] } });
  assert.ok(!result.some((a) => /^Update links to|^Keep the old anchor/.test(a.title)));
  await lsp.close();
});
