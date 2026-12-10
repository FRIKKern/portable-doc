import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const LABELS = ['paragraph', 'heading', 'list', 'checklist', 'callout', 'code', 'table', 'image', 'figure', 'toc', 'divider'];

/** portable-doc lsp as a child: request(method, params) for its reply, send(message), and stop() for its exit code. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return { request, send, stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited) };
}

/** A snippet's text with each tab stop filled by its placeholder (a choice by its first) and its escapes undone. */
const filled = (snippet) =>
  snippet
    .replace(/\$\{\d+\|([^,|]*)[^}]*\}/g, '$1')
    .replace(/\$\{\d+:((?:[^\\}]|\\.)*)\}/g, '$1')
    .replace(/\\([\\$}])/g, '$1');

/** The text with the edit's single-line range replaced by `newText`. */
function applied(text, { range, newText }) {
  const lines = text.split('\n');
  const line = lines[range.start.line];
  lines[range.start.line] = line.slice(0, range.start.character) + newText + line.slice(range.end.character);
  return lines.join('\n');
}

test('lsp offers block snippets at a new element of a blocks array, each valid once filled, and none outside one', { timeout: LSP_TIMEOUT_MS }, async () => {
  const uri = 'file:///tmp/portable-doc-lsp-block-snippets/notes.json';
  const lsp = client();
  await lsp.request('initialize', { processId: null, capabilities: {} });
  let version = 1;
  const at = async (lines, line, character) => {
    const text = lines.join('\n');
    lsp.send({ method: version === 1 ? 'textDocument/didOpen' : 'textDocument/didChange', params: version === 1 ? { textDocument: { uri, languageId: 'json', version, text } } : { textDocument: { uri, version }, contentChanges: [{ text }] } });
    version++;
    return { text, result: (await lsp.request('textDocument/completion', { textDocument: { uri }, position: { line, character } })).result };
  };

  const doc = ['{', '  "blocks": [', '    { "type": "paragraph", "text": "One" },', '    ', '  ]', '}'];
  const top = await at(doc, 3, 4);
  assert.deepEqual(top.result.items.map((i) => i.label), LABELS);
  for (const item of top.result.items) {
    assert.equal(item.kind, 15, item.label);
    assert.equal(item.insertTextFormat, 2, item.label);
    assert.deepEqual(item.textEdit.range, { start: { line: 3, character: 4 }, end: { line: 3, character: 4 } }, item.label);
    const parsed = JSON.parse(filled(applied(top.text, item.textEdit)));
    assert.ok(validate(parsed).ok, `${item.label} validates once filled`);
    const block = parsed.blocks[1];
    assert.equal(block.type, item.label === 'checklist' ? 'list' : item.label);
    if (!['toc', 'divider'].includes(item.label)) assert.match(item.textEdit.newText, /\$\{1[:|]/, `${item.label} has a tab stop`);
  }
  const by = Object.fromEntries(top.result.items.map((i) => [i.label, i.textEdit.newText]));
  assert.match(by.heading, /"level": \$\{1:2\}/);
  assert.match(by.callout, /"tone": "\$\{1\|info,[a-z,]+\|\}"/);
  assert.match(by.table, /"rows": \[\n {8}\[\n {10}"\$\{2:Cell\}"/, 'laid out as format writes it, indented to the line');
  assert.equal(JSON.parse(filled(by.checklist)).task, true);

  const typed = await at(['{', '  "blocks": [', '    cal', '  ]', '}'], 2, 7);
  assert.deepEqual(typed.result.items[0].textEdit.range, { start: { line: 2, character: 4 }, end: { line: 2, character: 7 } });

  const brace = await at(['{', '  "blocks": [', '    {}', '  ]', '}'], 2, 5);
  assert.deepEqual(brace.result.items.map((i) => i.label), LABELS);
  assert.ok(validate(JSON.parse(filled(applied(brace.text, brace.result.items[4].textEdit)))).ok, 'a callout replaces the {} typed');

  const body = ['{', '  "blocks": [', '    { "type": "callout", "slots": { "body": [', '      ', '    ] } }', '  ]', '}'];
  const inside = await at(body, 3, 6);
  assert.deepEqual(inside.result.items.map((i) => i.label), LABELS);
  for (const item of inside.result.items) assert.ok(validate(JSON.parse(filled(applied(inside.text, item.textEdit)))).ok, `${item.label} validates in a callout body`);

  const snippets = (r) => (r?.items ?? []).filter((i) => i.kind === 15);
  const list = ['{', '  "blocks": [', '    { "type": "list", "items": [', '      ', '    ] }', '  ]', '}'];
  assert.deepEqual(snippets((await at(list, 3, 6)).result), [], 'not in a list of items');
  const tags = ['{', '  "tags": [', '    ', '  ],', '  "blocks": []', '}'];
  assert.deepEqual(snippets((await at(tags, 2, 4)).result), [], 'not in an array that holds no blocks');
  const key = ['{', '  "blocks": [', '    { "type": "paragraph", ', '  ]', '}'];
  assert.deepEqual(snippets((await at(key, 2, 27)).result), [], 'not at a key of a block');
  assert.equal(await lsp.stop(), 0);
});
