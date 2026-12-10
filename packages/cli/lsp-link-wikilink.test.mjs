import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { lineStarts } from './lsp-text.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask, and the reply to a request. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  const waiting = new Map();
  child.stdout.on('data', framer((m) => {
    if (m.id === undefined || m.method !== undefined) return;
    if (waiting.has(m.id)) waiting.get(m.id)(m), waiting.delete(m.id);
    else replies.set(m.id, m);
  }));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  let id = 0;
  return {
    child,
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return replies.has(n) ? Promise.resolve(replies.get(n)) : new Promise((resolve) => waiting.set(n, resolve));
    },
    exited,
  };
}

const text = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });

/** `text` with an action's one edit applied. */
function applied(before, action, uri) {
  const [edit] = action.edit.changes[uri];
  const starts = lineStarts(before);
  const at = (p) => starts[p.line] + p.character;
  return before.slice(0, at(edit.range.start)) + edit.newText + before.slice(at(edit.range.end));
}

test('lsp: Convert to wikilink and Convert to relative link keep the words and the heading; an unresolvable wikilink gets none', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-link-wiki-'));
  const lsp = client();
  try {
    fs.writeFileSync(
      path.join(dir, 'setup.json'),
      JSON.stringify({ title: 'Setup', blocks: [{ type: 'heading', level: 2, text: 'Install' }, { type: 'paragraph', text: 'Fit the mooring line.' }] }, null, 2),
    );
    const doc = {
      title: 'Index',
      blocks: [
        para(text('Read '), { type: 'link', href: './setup.json#install', children: [text('the install steps')] }, text(' first.')),
        para(text('see '), { type: 'wikilink', target: 'Setup#Install', children: [text('Setup#Install')] }),
        para(text('and '), { type: 'wikilink', target: 'Nowhere', children: [text('Nowhere')] }),
      ],
    };
    const before = JSON.stringify(doc, null, 2);
    const uri = pathToFileURL(path.join(dir, 'index.json')).href;
    const lines = before.split('\n');
    const on = (needle) => {
      const line = lines.findIndex((l) => l.includes(needle));
      return { start: { line, character: lines[line].indexOf(needle) + 2 }, end: { line, character: lines[line].indexOf(needle) + 2 } };
    };
    await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: before } } });
    const actions = async (range, only) => (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range, context: { diagnostics: [], ...(only ? { only } : {}) } })).result.filter((a) => a.kind === 'refactor.rewrite.link');

    const toWiki = await actions(on('"./setup.json#install"'));
    assert.deepEqual(toWiki.map((a) => a.title), ['Convert to wikilink']);
    const wikied = applied(before, toWiki[0], uri);
    assert.deepEqual(JSON.parse(wikied).blocks[0].content, [text('Read '), { type: 'wikilink', target: 'Setup#Install', alias: 'the install steps', children: [text('the install steps')] }, text(' first.')]);
    assert.equal(wikied, JSON.stringify(JSON.parse(wikied), null, 2), 'laid out as format writes it');

    const toLink = await actions(on('"Setup#Install"'), ['refactor']);
    assert.deepEqual(toLink.map((a) => a.title), ['Convert to relative link'], 'offered when refactors are asked');
    const linked = applied(before, toLink[0], uri);
    assert.deepEqual(JSON.parse(linked).blocks[1].content, [text('see '), { type: 'link', href: './setup.json#install', children: [text('Setup#Install')] }]);
    assert.equal(linked, JSON.stringify(JSON.parse(linked), null, 2), 'laid out as format writes it');

    assert.deepEqual(await actions(on('"Nowhere"')), [], 'an unresolvable wikilink gets no action');
    assert.deepEqual(await actions(on('"./setup.json#install"'), ['quickfix']), [], 'not a quick fix');

    await lsp.ask('shutdown', null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    lsp.child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
