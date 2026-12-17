import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { lineStarts, offsetAt } from './lsp-text.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask and its exit. */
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
    exited,
  };
}

/** `text` with an action's edits for `uri` made, last first so earlier offsets hold. */
function applied(text, action, uri) {
  const starts = lineStarts(text);
  const edits = action.edit.changes[uri].map((e) => ({ from: offsetAt(text, starts, e.range.start), to: offsetAt(text, starts, e.range.end), newText: e.newText }));
  for (const e of edits.sort((a, b) => b.from - a.from)) text = text.slice(0, e.from) + e.newText + text.slice(e.to);
  return text;
}

const link = (href) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "see", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Install" },',
  '    { "type": "heading", "level": 2, "text": "Bat" },',
  '    { "type": "heading", "level": 2, "text": "Hat" },',
  `${link('#instal')},`,
  `${link('./setp.json')},`,
  link('#cat'),
  '  ]',
  '}',
];
const hrefsOf = (text) => JSON.parse(text).blocks.slice(3).map((b) => b.content[0].marks[0].href);

test('lsp offers a quickfix on each dead link with one clear match and a Fix all dead links action, as links --check --fix picks', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-fix-links-'));
  fs.writeFileSync(path.join(dir, 'setup.json'), '{ "blocks": [{ "type": "paragraph", "text": "Setup" }] }\n');
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const text = rows.join('\n');
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
  const actions = (range, only) => lsp.ask('textDocument/codeAction', { textDocument: { uri }, range, context: { diagnostics: [], ...(only ? { only } : {}) } }).then((r) => r.result);
  const line = (n) => ({ start: { line: n, character: 0 }, end: { line: n, character: 0 } });

  const anchor = (await actions(line(5), ['quickfix'])).filter((a) => a.title.startsWith('Change to'));
  assert.deepEqual(anchor.map((a) => [a.title, a.kind, a.diagnostics[0].code]), [['Change to #install', 'quickfix', 'dead-link']]);
  assert.deepEqual(hrefsOf(applied(text, anchor[0], uri)), ['#install', './setp.json', '#cat']);
  assert.equal(applied(text, anchor[0], uri).split('\n').length, rows.length, 'only the address is rewritten; the block keeps its layout');

  const file = (await actions(line(6), ['quickfix'])).filter((a) => a.title.startsWith('Change to'));
  assert.deepEqual(file.map((a) => a.title), ['Change to ./setup.json']);
  assert.deepEqual(hrefsOf(applied(text, file[0], uri)), ['#instal', './setup.json', '#cat']);

  assert.deepEqual(await actions(line(7), ['quickfix']), [], '#cat is as near #bat as #hat: no fix');

  const all = (await actions(line(0))).filter((a) => a.title === 'Fix all dead links');
  assert.equal(all.length, 1);
  assert.equal(all[0].kind, 'source');
  assert.deepEqual(hrefsOf(applied(text, all[0], uri)), ['#install', './setup.json', '#cat']);
  assert.deepEqual(await actions(line(0), ['source.fixAll']), [], 'not run as a fix on save');

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
