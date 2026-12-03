import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { footnoteHints } from './lsp-footnotes.js';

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

const LONG = 'Second note, long enough that its hint stops well before the end of these words';
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "As \\"shown\\" [1] and again [2]." }] },',
  '    { "type": "paragraph", "text": "A stray [5] here." },',
  '    { "type": "code", "code": "list[1]" },',
  '    {',
  '      "type": "footnote",',
  '      "notes": [',
  '        { "text": "First note." },',
  `        { "text": "${LONG}" }`,
  '      ]',
  '    }',
  '  ]',
  '}',
];
const text = rows.join('\n');
const after = (line, marker) => ({ line, character: rows[line].indexOf(marker) + marker.length });
const on = (line, marker) => ({ line, character: rows[line].indexOf(marker) + 1 });
const whole = (line) => ({ start: { line, character: rows[line].indexOf('{') }, end: { line, character: rows[line].lastIndexOf('}') + 1 } });
const range = (from, to) => ({ start: { line: from, character: 0 }, end: { line: to, character: rows[to].length } });

test('lsp hints each [n] marker with its note, jumps from a marker to its note and lists a note\'s markers', async () => {
  const uri = 'file:///tmp/portable-doc-footnotes/notes.json';
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });

  const hints = (await lsp.ask('textDocument/inlayHint', { textDocument: { uri }, range: range(2, 2) })).result;
  assert.deepEqual(
    hints.map((h) => [h.position, h.label]),
    [
      [after(2, '[1]'), 'First note.'],
      [after(2, '[2]'), `${LONG.slice(0, 60)}…`],
    ],
    'the escaped quotes before [1] do not shift its place',
  );

  const stray = (await lsp.ask('textDocument/inlayHint', { textDocument: { uri }, range: range(3, 4) })).result;
  assert.deepEqual(stray.map((h) => [h.position, h.label]), [[after(3, '[5]'), 'no note']], 'a code block\'s [1] is not a marker');

  const definition = (await lsp.ask('textDocument/definition', { textDocument: { uri }, position: on(2, '[2]') })).result;
  assert.deepEqual(definition, { uri, range: whole(9) });
  assert.equal((await lsp.ask('textDocument/definition', { textDocument: { uri }, position: on(3, '[5]') })).result, null);

  const refs = (await lsp.ask('textDocument/references', { textDocument: { uri }, position: { line: 8, character: 12 }, context: { includeDeclaration: false } })).result;
  assert.deepEqual(refs, [{ uri, range: { start: { line: 2, character: rows[2].indexOf('[1]') }, end: after(2, '[1]') } }]);

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('a doc with no footnote block, or bad JSON, gets no footnote hints', () => {
  assert.deepEqual(footnoteHints(JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Step [1] of 3' }] })), []);
  assert.deepEqual(footnoteHints('{ "blocks": ['), []);
});
