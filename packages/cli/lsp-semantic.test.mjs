import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { frame, framer } from './lsp-core.js';
import { semanticTokens } from './lsp-semantic.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask and its exit. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => waiting.get(m.id)?.(m)));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  let id = 0;
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    exited,
  };
}

const rows = [
  '{',
  '  "title": "Harbour",',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "moorings", "content": [{ "type": "text", "value": "Moorings" }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "see", "marks": [{ "type": "link", "href": "#moorings" }] }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "gone", "marks": [{ "type": "link", "href": "#nowhere" }] }] },',
  '    { "type": "heading", "level": 3, "content": [{ "type": "text", "value": "Fees" }] },',
  '    { "type": "card", "title": "Pay", "href": "#fees" },',
  '    { "type": "callout", "text": "Mind the tide" },',
  '    { "type": "image", "src": "https://example.com/boats.png", "alt": "Boats" }',
  '  ]',
  '}',
];
const text = rows.join('\n');

/** The five-number groups of `data` as absolute tokens: [line, character, length, type, ...modifiers], by the legend's names. */
function decode(data, legend) {
  const out = [];
  let line = 0;
  let character = 0;
  for (let i = 0; i < data.length; i += 5) {
    const [dl, dc, length, type, bits] = data.slice(i, i + 5);
    character = dl === 0 ? character + dc : dc;
    line += dl;
    out.push([line, character, length, legend.tokenTypes[type], ...legend.tokenModifiers.filter((_, n) => bits & (1 << n))]);
  }
  return out;
}

/** The token expected for the JSON string `value` after a colon on `line`, quotes included. */
const at = (line, value, type, ...modifiers) => {
  const literal = JSON.stringify(value);
  return [line, rows[line].indexOf(`: ${literal}`) + 2, literal.length, type, ...modifiers];
};

test('lsp semanticTokens/full gives type, id, link and text tokens at their places, and none for bad JSON', { timeout: LSP_TIMEOUT_MS }, async () => {
  const uri = 'file:///tmp/portable-doc-semantic/harbour.json';
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  const provider = init.result.capabilities.semanticTokensProvider;
  assert.equal(provider.full, true);
  const { legend } = provider;
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });

  const tokens = decode((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result.data, legend);
  assert.deepEqual(tokens, [
    at(1, 'Harbour', 'string', 'text'),
    at(3, 'heading', 'type'),
    at(3, 'moorings', 'variable'),
    at(3, 'text', 'type'),
    at(3, 'Moorings', 'string', 'text'),
    at(4, 'paragraph', 'type'),
    at(4, 'text', 'type'),
    at(4, 'see', 'string', 'text'),
    at(4, 'link', 'type'),
    at(4, '#moorings', 'string', 'link', 'resolved'),
    at(5, 'paragraph', 'type'),
    at(5, 'text', 'type'),
    at(5, 'gone', 'string', 'text'),
    at(5, 'link', 'type'),
    at(5, '#nowhere', 'string', 'link'),
    at(6, 'heading', 'type'),
    at(6, 'text', 'type'),
    at(6, 'Fees', 'string', 'text'),
    at(7, 'card', 'type'),
    at(7, 'Pay', 'string', 'text'),
    at(7, '#fees', 'string', 'link', 'resolved'),
    // callout.text is an old name the upgrade table moves to content (heading.text is one too).
    at(8, 'callout', 'type', 'deprecated'),
    at(8, 'Mind the tide', 'string', 'text'),
    at(9, 'image', 'type'),
    at(9, 'https://example.com/boats.png', 'string', 'link'),
    at(9, 'Boats', 'string', 'text'),
  ]);

  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: '{ "blocks": [ { "type": "heading"' }] } });
  assert.deepEqual((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result, { data: [] });
  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('semantic tokens skip a file that is not a doc and a doc over the size limit', { timeout: LSP_TIMEOUT_MS }, () => {
  assert.deepEqual(semanticTokens('{ "name": "harbour", "version": "1.0.0" }'), { data: [] });
  assert.deepEqual(semanticTokens(`${' '.repeat(MAX_DOC_BYTES)}{ "blocks": [{ "type": "heading", "text": "Tides" }] }`), { data: [] });
  assert.deepEqual(semanticTokens('\uFEFF{ "blocks": [{ "type": "heading", "text": "Tides" }] }').data, [0, 24, 9, 0, 1, 0, 19, 7, 2, 4]);
});
