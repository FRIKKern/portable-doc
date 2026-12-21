import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { codeActions } from './lsp-actions.js';
import { frame, framer, lintOptions } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-actions/notes.json';

/** portable-doc lsp as a child: request(method, params) for its reply, open(text), and stop() for its exit code. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: 1, text } } }),
    change: (text) => send({ method: 'textDocument/didChange', params: { textDocument: { uri: URI, version: 2 }, contentChanges: [{ text }] } }),
    stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited),
  };
}

/** `text` with one workspace edit's change to URI applied. */
function apply(text, edit) {
  const [{ range, newText }] = edit.changes[URI];
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
}

const lines = (...rows) => rows.join('\n');
const doc = lines(
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Moorings" },',
  '    { "type": "heading", "level": 4, "text": "Fees" },',
  '    { "type": "paragraph", "content": [] },',
  '    { "type": "callout", "text": "Pay at the harbour office." }',
  '  ]',
  '}',
);
const atLine = (line) => ({ start: { line, character: 0 }, end: { line, character: 0 } });
const moorings = { type: 'heading', level: 2, text: 'Moorings' };
const callout = { type: 'callout', text: 'Pay at the harbour office.' };

test('lsp codeAction: a heading jump and an empty paragraph each get a quickfix on their block, and fixAll fixes both', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  const init = await lsp.request('initialize', { processId: null, rootUri: null, capabilities: {} });
  assert.deepEqual(init.result.capabilities.codeActionProvider.codeActionKinds, ['quickfix', 'source.fixAll']);
  assert.equal(init.result.capabilities.documentSymbolProvider, true);
  assert.ok(init.result.capabilities.completionProvider);
  lsp.open(doc);

  const jump = (await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: atLine(3), context: { diagnostics: [] } })).result;
  const quick = jump.filter((a) => a.kind === 'quickfix');
  assert.equal(quick.length, 1);
  assert.match(quick[0].title, /heading-jump/);
  const [change] = quick[0].edit.changes[URI];
  assert.deepEqual(change.range.start, { line: 3, character: 4 });
  assert.deepEqual(JSON.parse(change.newText), { type: 'heading', level: 3, text: 'Fees' });
  assert.deepEqual(JSON.parse(apply(doc, quick[0].edit)).blocks[1], { type: 'heading', level: 3, text: 'Fees' });

  const all = jump.filter((a) => a.kind === 'source.fixAll');
  assert.equal(all.length, 1);
  assert.deepEqual(JSON.parse(apply(doc, all[0].edit)), { blocks: [moorings, { type: 'heading', level: 3, text: 'Fees' }, callout] });

  const empty = (await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: atLine(4), context: { diagnostics: [], only: ['quickfix'] } })).result;
  assert.deepEqual(empty.map((a) => a.kind), ['quickfix']);
  assert.match(empty[0].title, /empty-paragraph/);
  assert.deepEqual(JSON.parse(apply(doc, empty[0].edit)).blocks, [moorings, { type: 'heading', level: 4, text: 'Fees' }, callout]);
  assert.equal(await lsp.stop(), 0);
});

test('lsp codeAction: a range over 4,000 empty paragraphs answers each quickfix within 1 s of CPU', { timeout: LSP_TIMEOUT_MS }, () => {
  const rows = Array.from({ length: 4000 }, (_, i) => `    { "type": "paragraph", "content": [] }${i < 3999 ? ',' : ''}`);
  const text = lines('{', '  "blocks": [', ...rows, '  ]', '}');
  const params = { textDocument: { uri: URI }, range: { start: { line: 0, character: 0 }, end: { line: 4004, character: 0 } }, context: { diagnostics: [], only: ['quickfix'] } };
  const before = process.cpuUsage();
  const actions = codeActions(text, params, lintOptions(undefined));
  const { user, system } = process.cpuUsage(before);
  assert.equal(actions.length, 4000);
  assert.ok(actions.every((a) => /empty-paragraph/.test(a.title)));
  assert.deepEqual(JSON.parse(apply(text, actions[1].edit)).blocks.length, 3999);
  withinBudget(1000, user + system, 'quickfixes over 4,000 empty paragraphs');
});

test('lsp completion: block types in a "type" value, a callout\'s missing fields at its keys', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  await lsp.request('initialize', { processId: null, rootUri: null, capabilities: {} });
  const typing = lines('{', '  "blocks": [', '    { "type": "ca" }', '  ]', '}');
  lsp.open(typing);
  const types = (await lsp.request('textDocument/completion', { textDocument: { uri: URI }, position: { line: 2, character: '    { "type": "ca'.length } })).result;
  const labels = types.items.map((i) => i.label);
  assert.ok(labels.includes('callout') && labels.includes('card'), labels.join(', '));
  assert.ok(labels.every((l) => l.startsWith('ca')), labels.join(', '));
  assert.equal(types.items.find((i) => i.label === 'callout').detail, 'widget');

  const row = '    { "type": "callout", "text": "Pay.", }';
  lsp.change(lines('{', '  "blocks": [', row, '  ]', '}'));
  const fields = (await lsp.request('textDocument/completion', { textDocument: { uri: URI }, position: { line: 2, character: row.indexOf(', }') + 2 } })).result;
  const names = fields.items.map((i) => i.label);
  assert.ok(names.includes('tone'), names.join(', '));
  assert.ok(!names.includes('text') && !names.includes('type'), names.join(', '));
  const required = fields.items.map((i) => /required/.test(i.detail));
  assert.deepEqual(required, [...required].sort((a, b) => b - a));
  assert.equal(await lsp.stop(), 0);
});

test('lsp documentSymbol: the headings nested by level, each at its block', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  await lsp.request('initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.open(
    lines(
      '{',
      '  "blocks": [',
      '    { "type": "heading", "level": 2, "text": "Moorings" },',
      '    { "type": "heading", "level": 3, "text": "Fees" },',
      '    { "type": "heading", "level": 2, "text": "Rates" }',
      '  ]',
      '}',
    ),
  );
  const symbols = (await lsp.request('textDocument/documentSymbol', { textDocument: { uri: URI } })).result;
  const shape = (s) => ({ name: s.name, line: s.range.start.line, children: s.children.map(shape) });
  assert.deepEqual(symbols.map(shape), [
    { name: 'Moorings', line: 2, children: [{ name: 'Fees', line: 3, children: [] }] },
    { name: 'Rates', line: 4, children: [] },
  ]);
  assert.deepEqual(symbols[0].range.end, { line: 2, character: '    { "type": "heading", "level": 2, "text": "Moorings" }'.length });
  assert.equal(await lsp.stop(), 0);
});
