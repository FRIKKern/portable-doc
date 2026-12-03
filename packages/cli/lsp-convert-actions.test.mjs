import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { frame, framer } from './lsp-core.js';
import { convertActions } from './lsp-convert.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-convert/notes.json';

/** portable-doc lsp as a child: request(method, params) for its reply, open(text), and stop() for its exit code. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: 1, text } } }),
    kill: () => child.kill(),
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

const words = (value) => [{ type: 'text', value }];
const blocks = [
  { id: 'p1', type: 'paragraph', content: [{ type: 'text', value: 'Check the ropes.', marks: ['strong'] }] },
  { id: 'p2', type: 'paragraph', content: [...words('Pay the fee.'), { type: 'hardBreak' }, ...words('Book a slot.'), { type: 'hardBreak' }, ...words('Leave a key.')] },
  { id: 'l1', type: 'list', items: [words('Fenders'), words('Lines')] },
  { id: 'c1', type: 'callout', tone: 'warning', content: words('Mind the tide.'), slots: { body: [{ id: 'b1', type: 'paragraph', content: words('It turns at noon.') }] } },
];
const doc = `{\n  "blocks": [\n${blocks.map((b) => `    ${JSON.stringify(b)}`).join(',\n')}\n  ]\n}\n`;
// The cursor at the middle of block line `n` (line 2 is the first block).
const at = (n) => ({ start: { line: n + 2, character: 10 }, end: { line: n + 2, character: 10 } });

test('lsp refactors: Make callout, Split into list, Make checklist and Unwrap callout give valid blocks that keep their ids', async () => {
  const lsp = client();
  try {
    await lsp.request('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.open(doc);
    const actions = async (n) => (await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: at(n), context: { diagnostics: [], only: ['refactor'] } })).result;
    const pick = (list, title) => list.find((a) => a.title === title);

    const p1 = await actions(0);
    assert.deepEqual(p1.map((a) => [a.title, a.kind]), [['Make callout', 'refactor.rewrite']], 'one line: no Split into list');
    const callout = JSON.parse(apply(doc, p1[0].edit));
    assert.deepEqual(validate(callout), { ok: true });
    assert.deepEqual(callout.blocks[0], { type: 'callout', id: 'p1', tone: 'info', content: blocks[0].content });
    assert.deepEqual(callout.blocks.slice(1), blocks.slice(1));

    const split = pick(await actions(1), 'Split into list');
    const listed = JSON.parse(apply(doc, split.edit));
    assert.deepEqual(validate(listed), { ok: true });
    assert.deepEqual(listed.blocks[1], { type: 'list', id: 'p2', items: [words('Pay the fee.'), words('Book a slot.'), words('Leave a key.')] });

    const check = pick(await actions(2), 'Make checklist');
    const checked = JSON.parse(apply(doc, check.edit));
    assert.deepEqual(validate(checked), { ok: true });
    assert.deepEqual(checked.blocks[2], { id: 'l1', type: 'list', task: true, items: [{ content: words('Fenders'), checked: false }, { content: words('Lines'), checked: false }] });

    const unwrap = pick(await actions(3), 'Unwrap callout');
    const unwrapped = JSON.parse(apply(doc, unwrap.edit));
    assert.deepEqual(validate(unwrapped), { ok: true });
    assert.deepEqual(unwrapped.blocks.slice(3), [{ type: 'paragraph', id: 'c1', content: words('Mind the tide.') }, blocks[3].slots.body[0]]);

    assert.deepEqual(await (await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: at(0), context: { diagnostics: [], only: ['quickfix'] } })).result, [], 'refactors only when asked for');
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
  }
});

test('lsp refactors: Make plain list undoes Make checklist, and a newline in a text node splits too', () => {
  const params = (line) => ({ textDocument: { uri: URI }, range: { start: { line, character: 6 }, end: { line, character: 6 } }, context: { diagnostics: [] } });
  const task = { blocks: [{ id: 't', type: 'list', task: true, items: [{ content: words('Fenders'), checked: true }, { text: 'Lines', checked: false }] }] };
  const text = JSON.stringify(task, null, 2);
  const [plain] = convertActions(text, params(4));
  assert.equal(plain.title, 'Make plain list');
  assert.deepEqual(JSON.parse(apply(text, plain.edit)).blocks[0], { id: 't', type: 'list', items: [words('Fenders'), words('Lines')] });

  const lines = JSON.stringify({ blocks: [{ id: 'n', type: 'paragraph', text: 'One\nTwo' }] }, null, 2);
  const split = convertActions(lines, params(4)).find((a) => a.title === 'Split into list');
  const after = JSON.parse(apply(lines, split.edit));
  assert.deepEqual(validate(after), { ok: true });
  assert.deepEqual(after.blocks[0], { type: 'list', id: 'n', items: [words('One'), words('Two')] });
});

test('lsp refactors: none is offered that would lose the block id or give a doc that does not validate', () => {
  // A callout whose body block has its own id: the callout's id would be lost, so no Unwrap callout.
  const text = JSON.stringify({ blocks: [{ id: 'c', type: 'callout', slots: { body: [{ id: 'b', type: 'paragraph', text: 'x' }] } }] }, null, 2);
  assert.deepEqual(convertActions(text, { textDocument: { uri: URI }, range: { start: { line: 4, character: 6 } }, context: {} }), []);
  // A duplicate id elsewhere already fails validate, so nothing is offered on that doc.
  const dup = JSON.stringify({ blocks: [{ id: 'a', type: 'paragraph', text: 'x' }, { id: 'a', type: 'paragraph', text: 'y' }] }, null, 2);
  assert.deepEqual(convertActions(dup, { textDocument: { uri: URI }, range: { start: { line: 4, character: 6 } }, context: {} }), []);
});
