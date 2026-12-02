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
  child.stdout.on('data', framer((m) => m.id !== undefined && waiting.get(m.id)?.(m)));
  let id = 0;
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    exited: new Promise((resolve) => child.on('exit', resolve)),
  };
}

const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "content": [{ "type": "text", "value": "Setup" }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "Go", "marks": [{ "type": "link", "href": "#setup" }] }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "Lost", "marks": [{ "type": "link", "href": "#nowhere" }] }] },',
  '    { "type": "paragraph", "text": "Old words" }',
  '  ]',
  '}',
];

/** LSP's relative token data as [line, character, length, type, modifiers] rows, named by the legend. */
function decode(data, legend) {
  const out = [];
  let [line, character] = [0, 0];
  for (let i = 0; i < data.length; i += 5) {
    line += data[i];
    character = data[i] === 0 ? character + data[i + 1] : data[i + 1];
    const modifiers = legend.tokenModifiers.filter((_, bit) => data[i + 4] & (1 << bit));
    out.push([line, character, data[i + 2], legend.tokenTypes[data[i + 3]], modifiers.join(' ')]);
  }
  return out;
}

// The token expected for the `nth` copy of `literal` on `line`.
const at = (line, literal, type, modifiers = '', nth = 0) => {
  let character = -1;
  for (let n = 0; n <= nth; n++) character = rows[line].indexOf(literal, character + 1);
  return [line, character, literal.length, type, modifiers];
};

test('lsp semanticTokens/full gives types, block ids, links (resolved or not) and text values their own tokens, and bad JSON none', async () => {
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  const { legend, full } = init.result.capabilities.semanticTokensProvider;
  assert.equal(full, true);
  lsp.send({ method: 'initialized', params: {} });
  const uri = 'file:///tmp/semantic.json';
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: rows.join('\n') } } });

  const tokens = decode((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result.data, legend);
  for (const expected of [
    at(2, '"heading"', 'type'),
    at(2, '"text"', 'type'),
    at(2, '"setup"', 'variable'),
    at(2, '"Setup"', 'string', 'text'),
    at(3, '"link"', 'type'),
    at(3, '"#setup"', 'string', 'link resolved'),
    at(4, '"#nowhere"', 'string', 'link'),
    at(4, '"Lost"', 'string', 'text'),
    // A paragraph's "text" is an old name upgrade moves to content.
    at(5, '"paragraph"', 'type', 'deprecated'),
    at(5, '"Old words"', 'string', 'text'),
  ])
    assert.deepEqual(
      tokens.find((t) => t[0] === expected[0] && t[1] === expected[1]),
      expected,
      `no token ${JSON.stringify(expected)} in ${JSON.stringify(tokens)}`,
    );
  // Current names only: no type but the old-named paragraph's is deprecated; "level" and the keys get no token.
  assert.deepEqual(
    tokens.filter((t) => t[4].includes('deprecated')).map((t) => t[0]),
    [5],
  );
  assert.equal(tokens.length, 16);

  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: '{ "blocks": [ { "type": "heading" ' }] } });
  assert.deepEqual((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result, { data: [] });

  await lsp.ask('shutdown');
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
