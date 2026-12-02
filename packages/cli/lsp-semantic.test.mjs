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
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "go", "marks": [{ "type": "link", "href": "#setup" }] }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "no", "marks": [{ "type": "link", "href": "#nowhere" }] }] },',
  '    { "type": "paragraph", "text": "Old" }',
  '  ]',
  '}',
];

/** LSP's relative five-number tokens as { line, character, length, type, modifiers } with names from the legend. */
function decode(data, legend) {
  const out = [];
  let [line, character] = [0, 0];
  for (let i = 0; i < data.length; i += 5) {
    line += data[i];
    character = data[i] === 0 ? character + data[i + 1] : data[i + 1];
    const modifiers = legend.tokenModifiers.filter((_, bit) => data[i + 4] & (1 << bit));
    out.push({ line, character, length: data[i + 2], type: legend.tokenTypes[data[i + 3]], modifiers });
  }
  return out;
}

test('lsp colours a doc by meaning: types, ids, #links that resolve or not, text values and old names', async () => {
  const uri = 'file:///tmp/semantic.json';
  const bad = 'file:///tmp/bad.json';
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  const { legend, full } = init.result.capabilities.semanticTokensProvider;
  assert.equal(full, true);
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: rows.join('\n') } } });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: bad, languageId: 'json', version: 1, text: '{ "blocks": [{ "type": "paragraph", ' } } });

  const tokens = decode((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri } })).result.data, legend);
  const at = (line, quoted, from = 0) => {
    const character = rows[line].indexOf(quoted, from);
    const found = tokens.find((t) => t.line === line && t.character === character);
    assert.ok(found, `a token for ${quoted} on line ${line}`);
    assert.equal(found.length, quoted.length);
    return [found.type, found.modifiers];
  };
  assert.deepEqual(at(2, '"heading"'), ['type', []]);
  assert.deepEqual(at(2, '"setup"'), ['variable', []]);
  assert.deepEqual(at(2, '"text"', rows[2].indexOf('"content"')), ['type', []], 'an inline node\'s type');
  assert.deepEqual(at(2, '"Setup"'), ['string', ['text']]);
  assert.deepEqual(at(3, '"paragraph"'), ['type', []]);
  assert.deepEqual(at(3, '"#setup"'), ['string', ['link', 'resolved']], 'a #link to the heading\'s id resolves');
  assert.deepEqual(at(4, '"#nowhere"'), ['string', ['link']], 'a dead #link has no resolved modifier');
  assert.deepEqual(at(5, '"paragraph"'), ['type', ['deprecated']], 'a paragraph holding text, an old name, is deprecated');
  assert.deepEqual(at(5, '"Old"'), ['string', ['text']]);
  assert.equal(tokens.some((t) => t.line === 2 && t.character === rows[2].indexOf('2')), false, 'a level is left to the JSON colouring');
  for (let i = 1; i < tokens.length; i++) assert.ok(tokens[i].line > tokens[i - 1].line || tokens[i].character > tokens[i - 1].character, 'tokens come in order');

  assert.deepEqual((await lsp.ask('textDocument/semanticTokens/full', { textDocument: { uri: bad } })).result, { data: [] }, 'bad JSON gets no tokens');

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
