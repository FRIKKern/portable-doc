import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) resolves to the reply. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => waiting.get(m.id)?.(m)));
  let id = 0;
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      const reply = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return reply;
    },
    exited: new Promise((resolve) => child.on('exit', resolve)),
  };
}

const para = (text, href) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "${text}", "marks": [{ "type": "link", "href": "${href}" }] }] },`;
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "text": "Set up" },',
  para('first', '#setup'),
  para('again', '#setup'),
  para('lost', '#nowhere'),
  '    { "type": "heading", "level": 2, "text": "Later" }',
  '  ]',
  '}',
];
// Just after the JSON string `value` on row `line`.
const after = (line, value) => ({ line, character: rows[line].indexOf(JSON.stringify(value)) + JSON.stringify(value).length });
const lines = (from, to) => ({ start: { line: from, character: 0 }, end: { line: to, character: rows[to].length } });

test('lsp inlay hints name each #link target heading, or nothing, and count the links to each block id, only inside the range', async () => {
  const uri = 'file:///docs/guide.json';
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  assert.equal(init.result.capabilities.inlayHintProvider, true);
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: rows.join('\n') } } });
  const hints = async (range) => (await lsp.ask('textDocument/inlayHint', { textDocument: { uri }, range })).result.map((h) => [h.position, h.label]);

  assert.deepEqual(await hints(lines(4, 5)), [
    [after(4, '#setup'), '→ Set up'],
    [after(5, '#nowhere'), '→ nothing'],
  ]);
  assert.deepEqual(await hints(lines(2, 2)), [[after(2, 'setup'), '2 links']]);
  assert.deepEqual(await hints(lines(6, 8)), []);
  assert.deepEqual(await hints(lines(0, 8)), [
    [after(2, 'setup'), '2 links'],
    [after(3, '#setup'), '→ Set up'],
    [after(4, '#setup'), '→ Set up'],
    [after(5, '#nowhere'), '→ nothing'],
  ]);

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
