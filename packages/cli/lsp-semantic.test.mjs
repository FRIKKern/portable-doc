import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { frame, framer } from './lsp-core.js';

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

const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "content": [{ "type": "text", "value": "Set up" }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "go", "marks": [{ "type": "link", "href": "#setup" }] }] },',
  '    { "type": "card", "title": "Start", "href": "#nowhere" },',
  '    { "type": "heading", "level": 3, "text": "Old form" }',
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
    line += data[i];
    character = data[i] === 0 ? character + data[i + 1] : data[i + 1];
    const mods = legend.tokenModifiers.filter((_, n) => data[i + 4] & (1 << n));
    out.push([line, character, data[i + 2], legend.tokenTypes[data[i + 3]], mods]);
  }
  return out;
}

/** The token a quoted `value` on `line` should get: its place and length, quotes included. */
const at = (line, value, type, mods = [], from = 0) => [line, rows[line].indexOf(`"${value}"`, from), value.length + 2, type, mods];

test('lsp semantic tokens colour types, ids, links and text by meaning, and none for bad JSON', async () => {
  const uri = 'file:///tmp/portable-doc-semantic/guide.json';
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  const provider = init.result.capabilities.semanticTokensProvider;
  assert.equal(provider.full, true);
  const { legend } = provider;
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });

  const tokens = decode((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result.data, legend);
  const has = (token, why) => assert.ok(tokens.some((t) => JSON.stringify(t) === JSON.stringify(token)), `${why}: ${JSON.stringify(token)} in ${JSON.stringify(tokens)}`);
  has(at(2, 'heading', 'type'), 'a block type');
  has(at(2, 'setup', 'variable'), 'a block id');
  has(at(2, 'text', 'type'), 'an inline node type');
  has(at(2, 'Set up', 'string', ['text']), 'a text value');
  has(at(3, 'link', 'type'), 'a mark type');
  has(at(3, '#setup', 'string', ['link', 'resolved']), 'a #link that names a block');
  has(at(4, 'Start', 'string', ['text']), 'a title');
  has(at(4, '#nowhere', 'string', ['link']), 'a dead #link has no resolved modifier');
  has(at(5, 'heading', 'type', ['deprecated']), 'a heading holding text, an old name for content');
  has(at(5, 'Old form', 'string', ['text']), 'an old name\'s text is still text');
  assert.ok(!tokens.some((t) => t[0] === 2 && t[3] === 'type' && t[4].includes('deprecated')), 'a heading with content is not deprecated');
  assert.ok(!tokens.some((t) => t[0] === 2 && t[1] === rows[2].indexOf('2')), 'a level number is left to the JSON colouring');
  for (let i = 1; i < tokens.length; i++) assert.ok(tokens[i][0] > tokens[i - 1][0] || tokens[i][1] > tokens[i - 1][1], 'tokens come in order');

  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: '{ "blocks": [ { "type": "heading", ' }] } });
  assert.deepEqual((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result, { data: [] }, 'bad JSON gets no tokens');

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
