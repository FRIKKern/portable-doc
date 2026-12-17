// portable-doc lsp's list sort (lsp-sort-list.js), over the stdio server: Sort items A to Z and Z to A
// fold case and accents as find does, compare numbers by value, move each item whole (nested list,
// marks, checked state) and keep an ordered list's start; a one-item list gets neither.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-sort-list/glossary.json';
const KIND = 'refactor.rewrite.list';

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
    stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited),
  };
}

/** `text` with one workspace edit's change to URI applied. */
function apply(text, edit) {
  const [{ range, newText }] = edit.changes[URI];
  const starts = [0];
  for (const m of text.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = (p) => starts[p.line] + p.character;
  return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
}

const words = (value) => [{ type: 'text', value }];
const NESTED = { type: 'list', items: ['child one', 'child two'] };
const LIST = {
  type: 'list',
  ordered: true,
  start: 4,
  task: true,
  items: [
    { content: words('item 10'), checked: true },
    { content: [{ type: 'strong', children: words('Ärlig') }], checked: false },
    { text: 'beta', checked: true, children: [NESTED] },
    { content: words('item 2'), checked: false },
  ],
};
const ONE = { type: 'list', items: ['alone'] };
const DOC = `${JSON.stringify({ blocks: [{ type: 'heading', level: 1, content: words('Glossary') }, LIST, ONE] }, null, 2)}\n`;

/** The cursor on the first line holding `needle`, at it. */
function at(text, needle) {
  const lines = text.split('\n');
  const line = lines.findIndex((l) => l.includes(needle));
  assert.ok(line >= 0, `no line holds ${needle}`);
  const position = { line, character: lines[line].indexOf(needle) };
  return { range: { start: position, end: position } };
}

const label = (item) => item.text ?? item.content.map((n) => n.value ?? n.children.map((c) => c.value).join('')).join('');

test('Sort items A to Z and Z to A fold accents, compare numbers by value and move each item whole', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  lsp.open(DOC);
  const actions = async (needle) => {
    const reply = await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, ...at(DOC, needle), context: { diagnostics: [] } });
    return reply.result.filter((a) => a.kind === KIND);
  };
  const sorted = (action) => {
    const doc = JSON.parse(apply(DOC, action.edit));
    assert.ok(validate(doc).ok, `${action.title} gives a doc that validates`);
    return doc.blocks[1];
  };

  const onItem = await actions('item 10');
  assert.deepEqual(onItem.map((a) => a.title), ['Sort items A to Z', 'Sort items Z to A']);

  const up = sorted(onItem[0]);
  assert.deepEqual(up.items.map(label), ['Ärlig', 'beta', 'item 2', 'item 10']);
  assert.deepEqual(up.items.map((i) => i.checked), [false, true, false, true], 'checked states move with their items');
  assert.deepEqual(up.items[1].children, [NESTED], 'the item with a nested list keeps it');
  assert.equal(up.items[0].content[0].type, 'strong', 'marks move with their item');
  assert.equal(up.start, 4, 'the ordered list keeps its start');
  assert.equal(up.ordered, true);
  assert.equal(up.task, true);
  const newText = onItem[0].edit.changes[URI][0].newText;
  assert.equal(newText, JSON.stringify(up, null, 2).replace(/\n/g, '\n    '), 'laid out as format writes it');

  const down = sorted(onItem[1]);
  assert.deepEqual(down.items.map(label), ['item 10', 'item 2', 'beta', 'Ärlig']);
  assert.deepEqual(down.items.map((i) => i.checked), [true, false, true, false]);

  const onChild = await actions('child one');
  assert.equal(onChild.length, 2, 'the nested list under the cursor is sorted on its own');
  const nested = sorted(onChild[1]).items[2].children[0];
  assert.deepEqual(nested.items, ['child two', 'child one']);

  assert.deepEqual(await actions('alone'), [], 'a one-item list gets no sort');
  assert.equal(await lsp.stop(), 0);
});
