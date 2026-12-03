import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { semanticTokens } from './lsp-semantic.js';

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

const link = (href) => `{ "type": "paragraph", "content": [{ "type": "text", "value": "go", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "content": [{ "type": "text", "value": "Set up" }] },',
  `    ${link('#setup')},`,
  `    ${link('#nowhere')},`,
  '    { "type": "code", "code": "npm i" }',
  '  ]',
  '}',
];
const text = rows.join('\n');

/** The tokens of LSP's relative encoding as [line, character, length, type, modifiers] with names. */
function decode(data, legend) {
  const out = [];
  let line = 0;
  let character = 0;
  for (let i = 0; i < data.length; i += 5) {
    const [dl, dc, length, type, mods] = data.slice(i, i + 5);
    character = dl === 0 ? character + dc : dc;
    line += dl;
    const names = legend.tokenModifiers.filter((_, n) => mods & (1 << n));
    out.push([line, character, length, legend.tokenTypes[type], names.join(' ')]);
  }
  return out;
}

/** Where the JSON string `"value"` starts on row `line` (its `n`th one), and its length with the quotes. */
const at = (line, value, n = 0) => {
  let from = -1;
  for (let k = 0; k <= n; k++) from = rows[line].indexOf(`"${value}"`, from + 1);
  return [line, from, value.length + 2];
};

test('lsp semanticTokens/full colours types, ids, #links (resolved or not) and text values at their places', async () => {
  const uri = 'file:///tmp/portable-doc-semantic/guide.json';
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  const provider = init.result.capabilities.semanticTokensProvider;
  assert.equal(provider.full, true);
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });

  const tokens = decode((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result.data, provider.legend);
  assert.deepEqual(tokens, [
    [...at(2, 'heading'), 'type', ''],
    [...at(2, 'setup'), 'variable', ''],
    [...at(2, 'text'), 'type', ''],
    [...at(2, 'Set up'), 'string', 'text'],
    [...at(3, 'paragraph'), 'type', ''],
    [...at(3, 'text'), 'type', ''],
    [...at(3, 'go'), 'string', 'text'],
    [...at(3, 'link'), 'type', ''],
    [...at(3, '#setup'), 'string', 'link resolved'],
    [...at(4, 'paragraph'), 'type', ''],
    [...at(4, 'text'), 'type', ''],
    [...at(4, 'go'), 'string', 'text'],
    [...at(4, 'link'), 'type', ''],
    [...at(4, '#nowhere'), 'string', 'link'],
    [...at(5, 'code'), 'type', 'deprecated'],
  ], 'code.code is an old name upgrade moves to value; level and the code itself are left to JSON colouring');

  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: '{ "blocks": [' }] } });
  assert.deepEqual((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result, { data: [] }, 'bad JSON gets no tokens');

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('a bare blocks array is coloured too, and a file that is not a doc gets nothing', () => {
  const tokens = decode(semanticTokens('[{ "type": "image", "src": "a.png", "alt": "A boat" }]').data, { tokenTypes: ['type', 'variable', 'string'], tokenModifiers: ['deprecated', 'link', 'text', 'resolved'] });
  assert.deepEqual(tokens, [
    [0, 11, 7, 'type', ''],
    [0, 27, 7, 'string', 'link'],
    [0, 43, 8, 'string', 'text'],
  ]);
  assert.deepEqual(semanticTokens('{ "name": "not a doc" }'), { data: [] });
});
