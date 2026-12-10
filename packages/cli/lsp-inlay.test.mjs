import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { inlayHints } from './lsp-inlay.js';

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

const para = (href) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "go", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "text": "Set up" },',
  `${para('#setup')},`,
  `${para('#nowhere')},`,
  '    { "type": "card", "title": "Start", "href": "#setup" },',
  '    { "type": "paragraph", "id": "alone", "text": "No link names this one" }',
  '  ]',
  '}',
];
const text = rows.join('\n');
const end = (line, value) => ({ line, character: rows[line].indexOf(`"${value}"`) + value.length + 2 });
const range = (from, to) => ({ start: { line: from, character: 0 }, end: { line: to, character: rows[to].length } });

test('lsp inlay hints name each #link target and count the links to each block id, inside the range asked', { timeout: LSP_TIMEOUT_MS }, async () => {
  const uri = 'file:///tmp/portable-doc-inlay/guide.json';
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  assert.equal(init.result.capabilities.inlayHintProvider, true);
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });

  const links = (await lsp.ask('textDocument/inlayHint', { textDocument: { uri }, range: range(3, 4) })).result;
  assert.deepEqual(
    links.map((h) => [h.position, h.label]),
    [
      [end(3, '#setup'), '→ Set up'],
      [end(4, '#nowhere'), '→ nothing'],
    ],
  );

  const id = (await lsp.ask('textDocument/inlayHint', { textDocument: { uri }, range: range(2, 2) })).result;
  assert.deepEqual(
    id.map((h) => [h.position, h.label]),
    [[end(2, 'setup'), '2 links']],
    'the paragraph link and the card href both name #setup',
  );

  const outside = (await lsp.ask('textDocument/inlayHint', { textDocument: { uri }, range: range(6, 8) })).result;
  assert.deepEqual(outside, [], 'a block id no link names gets no hint, and nothing else is in that range');

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('a #link to a block id that is not a heading shows its words, and bad JSON gets no hints', { timeout: LSP_TIMEOUT_MS }, () => {
  const doc = JSON.stringify({ blocks: [{ type: 'paragraph', id: 'note', text: 'Keep the keys dry' }, { type: 'paragraph', content: [{ type: 'text', value: 'x', marks: [{ type: 'link', href: '#note' }] }] }] });
  assert.deepEqual(
    inlayHints(doc).map((h) => h.label),
    ['1 link', '→ Keep the keys dry'],
  );
  assert.deepEqual(inlayHints('{ "blocks": [', undefined), []);
});

test('5,000 #links to one 200 kB paragraph are named once, under a CPU budget, each with the same label', { timeout: LSP_TIMEOUT_MS }, () => {
  const long = { type: 'paragraph', id: 'long', content: [{ type: 'text', value: 'word '.repeat(40_000) }] };
  const link = { type: 'paragraph', content: [{ type: 'text', value: 'x', marks: [{ type: 'link', href: '#long' }] }] };
  const doc = JSON.stringify({ blocks: [long, ...Array.from({ length: 5000 }, () => link)] });
  const hints = underBudget(2000, () => inlayHints(doc));
  const labels = hints.map((h) => h.label);
  assert.equal(labels[0], '5000 links');
  assert.equal(labels.length, 5001);
  assert.deepEqual(new Set(labels.slice(1)), new Set([labels[1]]));
  assert.match(labels[1], /^→ word word/);
});
