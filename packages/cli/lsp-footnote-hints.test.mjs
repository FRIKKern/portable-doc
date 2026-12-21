import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { footnoteHints } from './lsp-footnotes.js';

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
    kill: () => child.kill(),
  };
}

const LONG = 'Tide tables are local to each harbour and shift with the season, so read the one for your coast.';
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "Tides turn twice a day[1] and the moon \\"pulls\\" them[2]." }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "A lost source[5]." }, { "type": "code", "value": "list[1]" }] },',
  '    { "type": "footnote", "notes": [',
  `      { "text": "${LONG}" },`,
  '      { "text": "The moon pulls harder than the sun." }',
  '    ] }',
  '  ]',
  '}',
];
const text = rows.join('\n');
const after = (line, marker) => ({ line, character: rows[line].indexOf(marker) + marker.length });
const on = (line, marker) => ({ line, character: rows[line].indexOf(marker) + 1 });
const whole = (line) => ({ start: { line, character: 6 }, end: { line, character: rows[line].length - (rows[line].endsWith(',') ? 1 : 0) } });

test('lsp hints each [n] marker with its note, goes from a marker to its note and lists a note\'s markers', { timeout: LSP_TIMEOUT_MS }, async () => {
  const uri = 'file:///tmp/portable-doc-footnotes/tides.json';
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });

    const range = (from, to) => ({ start: { line: from, character: 0 }, end: { line: to, character: rows[to].length } });
    const hints = (await lsp.ask('textDocument/inlayHint', { textDocument: { uri }, range: range(2, 2) })).result;
    assert.deepEqual(
      hints.map((h) => [h.position, h.label]),
      [
        [after(2, '[1]'), `${LONG.slice(0, 60)}…`],
        [after(2, '[2]'), 'The moon pulls harder than the sun.'],
      ],
      'the second marker sits after an escaped quote, and its hint still lands right after its ]',
    );
    const lost = (await lsp.ask('textDocument/inlayHint', { textDocument: { uri }, range: range(3, 3) })).result;
    assert.deepEqual(
      lost.map((h) => [h.position, h.label]),
      [[after(3, '[5]'), 'no note']],
      'a marker with no note says so, and code holds no marker',
    );

    const definition = (await lsp.ask('textDocument/definition', { textDocument: { uri }, position: on(2, '[2]') })).result;
    assert.deepEqual(definition, { uri, range: whole(6) });

    const refs = (await lsp.ask('textDocument/references', { textDocument: { uri }, position: { line: 5, character: 12 }, context: { includeDeclaration: false } })).result;
    assert.deepEqual(refs, [{ uri, range: { start: { line: 2, character: rows[2].indexOf('[1]') }, end: after(2, '[1]') } }]);

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    lsp.kill();
  }
});

test('a doc with no footnote block, or bad JSON, gets no footnote hints', { timeout: LSP_TIMEOUT_MS }, () => {
  const plain = JSON.stringify({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'See item [1].' }] }] });
  assert.deepEqual(footnoteHints(plain), []);
  assert.deepEqual(footnoteHints('{ "blocks": ['), []);
});
