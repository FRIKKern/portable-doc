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

const para = (words, href) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "${words}", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "content": [{ "type": "text", "value": "Set up" }] },',
  `${para('go', '#setup')},`,
  `${para('gone', '#nowhere')},`,
  '    { "type": "paragraph", "text": "Old words" }',
  '  ]',
  '}',
];
const text = rows.join('\n');

/** The relative five-number encoding read back as [line, character, length, type, modifiers names]. */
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
/** The token expected over the JSON string "value" on a line, quotes included. */
const token = (line, value, type, mods = []) => [line, rows[line].indexOf(`"${value}"`), value.length + 2, type, mods];

test('lsp semantic tokens mark types, ids, links (resolved or dead) and text values, and an old field name deprecates its type', async () => {
  const uri = 'file:///tmp/portable-doc-semantic/guide.json';
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  const provider = init.result.capabilities.semanticTokensProvider;
  assert.equal(provider.full, true);
  assert.deepEqual(provider.legend.tokenTypes, ['type', 'variable', 'string']);
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });

  const { data } = (await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result;
  assert.deepEqual(decode(data, provider.legend), [
    token(2, 'heading', 'type'),
    token(2, 'setup', 'variable'),
    token(2, 'text', 'type'),
    token(2, 'Set up', 'string', ['text']),
    token(3, 'paragraph', 'type'),
    token(3, 'text', 'type'),
    token(3, 'go', 'string', ['text']),
    token(3, 'link', 'type'),
    token(3, '#setup', 'string', ['link', 'resolved']),
    token(4, 'paragraph', 'type'),
    token(4, 'text', 'type'),
    token(4, 'gone', 'string', ['text']),
    token(4, 'link', 'type'),
    token(4, '#nowhere', 'string', ['link']),
    token(5, 'paragraph', 'type', ['deprecated']),
    token(5, 'Old words', 'string', ['text']),
  ]);

  const bad = 'file:///tmp/portable-doc-semantic/bad.json';
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: bad, languageId: 'json', version: 1, text: '{ "blocks": [ { "type": "paragraph", ' } } });
  assert.deepEqual((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri: bad } })).result, { data: [] }, 'bad JSON gets no tokens');

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('an old inline field name deprecates its node type, and a file that is not a doc gets no tokens', () => {
  const doc = '{"blocks":[{"type":"paragraph","content":[{"type":"text","text":"x"}]}]}';
  const { data } = semanticTokens(doc);
  // paragraph, then the text node's type (deprecated: inline:text.text is an old name), then "x".
  assert.deepEqual([data[3], data[4], data[8], data[9], data[13], data[14]], [0, 0, 0, 1, 2, 4]);
  assert.deepEqual(semanticTokens('{"name":"not a doc"}'), { data: [] });
});
