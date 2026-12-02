import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { legend, semanticTokens } from './lsp-semantic.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask and its exit. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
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

/** LSP's relative token data as [line, character, length, type, modifiers by name]. */
function decode(data) {
  const out = [];
  let line = 0;
  let character = 0;
  for (let i = 0; i < data.length; i += 5) {
    line += data[i];
    character = data[i] === 0 ? character + data[i + 1] : data[i + 1];
    const modifiers = legend.tokenModifiers.filter((_, bit) => data[i + 4] & (1 << bit));
    out.push([line, character, data[i + 2], legend.tokenTypes[data[i + 3]], modifiers.join(' ')]);
  }
  return out;
}

const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "text": "Set up" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "go", "marks": [{ "type": "link", "href": "#setup" }] }] },',
  '    { "type": "card", "title": "Start", "href": "#nowhere" }',
  '  ]',
  '}',
];
const text = rows.join('\n');
// The token of a JSON string on a row: [line, character, length] of the string with its quotes.
const at = (line, value, from = 0) => [line, rows[line].indexOf(`"${value}"`, from), value.length + 2];

test('lsp semanticTokens/full colours types, ids, links and text values at their places', async () => {
  const uri = 'file:///tmp/portable-doc-semantic/guide.json';
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  assert.deepEqual(init.result.capabilities.semanticTokensProvider, { legend, full: true });
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });

  const tokens = decode((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result.data);
  assert.deepEqual(tokens, [
    [...at(2, 'heading'), 'type', 'deprecated'],
    [...at(2, 'setup'), 'variable', ''],
    [...at(2, 'Set up'), 'string', 'text'],
    [...at(3, 'paragraph'), 'type', ''],
    [...at(3, 'text'), 'type', ''],
    [...at(3, 'go'), 'string', 'text'],
    [...at(3, 'link'), 'type', ''],
    [...at(3, '#setup'), 'string', 'link resolved'],
    [...at(4, 'card'), 'type', ''],
    [...at(4, 'Start'), 'string', 'text'],
    [...at(4, '#nowhere'), 'string', 'link'],
  ], 'the heading holds the old name "text", so its type is deprecated; #setup names its id, #nowhere names nothing');

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('an inline node with an old name is deprecated, and bad JSON or a file that is not a doc gets no tokens', () => {
  const doc = JSON.stringify([{ type: 'paragraph', content: [{ type: 'text', text: 'old' }] }]);
  assert.deepEqual(
    decode(semanticTokens(doc).data).map((t) => [t[3], t[4]]),
    [['type', ''], ['type', 'deprecated'], ['string', 'text']],
  );
  assert.deepEqual(semanticTokens('{ "blocks": ['), { data: [] });
  assert.deepEqual(semanticTokens('{ "name": "x", "version": "1" }'), { data: [] });
});
