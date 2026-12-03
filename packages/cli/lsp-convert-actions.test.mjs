import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { frame, framer } from './lsp-core.js';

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

const marked = { type: 'text', value: 'Moor at the ', marks: ['strong'] };
const blocks = [
  { id: 'p1', type: 'paragraph', content: [marked, { type: 'text', value: 'east pier.' }] },
  { id: 'p2', type: 'paragraph', content: [{ type: 'text', value: 'Ropes\nFenders\n' }, { type: 'hardBreak' }, { type: 'text', value: 'Fuel' }] },
  { id: 'l1', type: 'list', items: [[{ type: 'text', value: 'Pay fees' }], 'Check lines'] },
  { id: 'c1', type: 'callout', tone: 'warning', content: [{ type: 'text', value: 'Tide is low.' }], slots: { body: [{ id: 'p3', type: 'paragraph', text: 'Wait an hour.' }] } },
];
const doc = `{\n  "blocks": [\n${blocks.map((b) => `    ${JSON.stringify(b)}`).join(',\n')}\n  ]\n}\n`;
const atLine = (line) => ({ start: { line, character: 6 }, end: { line, character: 6 } });

test('lsp refactors: Make callout, Split into list, Make checklist, Make plain list and Unwrap callout keep the id and validate', async () => {
  const lsp = client();
  try {
    await lsp.request('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.open(doc);
    const refactors = async (line, text = doc) => {
      if (text !== doc) lsp.open(text);
      return (await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: atLine(line), context: { diagnostics: [], only: ['refactor'] } })).result;
    };
    const take = (actions, title) => {
      const action = actions.find((a) => a.title === title);
      assert.ok(action, `${title} among ${actions.map((a) => a.title)}`);
      assert.equal(action.kind, 'refactor.rewrite');
      return action;
    };
    const result = (action, text = doc) => {
      const after = JSON.parse(apply(text, action.edit));
      assert.deepEqual(validate(after), { ok: true });
      return after.blocks;
    };

    const one = await refactors(2);
    assert.deepEqual(one.map((a) => a.title), ['Make callout'], 'one line: no list');
    const callout = result(take(one, 'Make callout'))[0];
    assert.deepEqual(callout, { id: 'p1', type: 'callout', tone: 'info', content: blocks[0].content });
    assert.match(take(one, 'Make callout').edit.changes[URI][0].newText, /^\{\n {6}"id": "p1",\n {6}"type": "callout"/, 'laid out as format writes it, at the block indent');

    const split = result(take(await refactors(3), 'Split into list'))[1];
    assert.deepEqual(split, { id: 'p2', type: 'list', items: [[{ type: 'text', value: 'Ropes' }], [{ type: 'text', value: 'Fenders' }], [{ type: 'text', value: 'Fuel' }]] });

    const checklist = result(take(await refactors(4), 'Make checklist'))[2];
    assert.deepEqual(checklist, { id: 'l1', type: 'list', task: true, items: [{ content: [{ type: 'text', value: 'Pay fees' }], checked: false }, { text: 'Check lines', checked: false }] });

    const taskDoc = apply(doc, take(await refactors(4), 'Make checklist').edit);
    const taskLine = taskDoc.split('\n').findIndex((l) => l.includes('"id": "l1"'));
    const plain = result(take(await refactors(taskLine, taskDoc), 'Make plain list'), taskDoc)[2];
    assert.deepEqual(plain, { id: 'l1', type: 'list', items: [[{ type: 'text', value: 'Pay fees' }], [{ type: 'text', value: 'Check lines' }]] });

    lsp.open(doc);
    const unwrapped = result(take(await refactors(5), 'Unwrap callout'));
    assert.deepEqual(unwrapped.slice(3), [{ id: 'c1', type: 'paragraph', content: [{ type: 'text', value: 'Tide is low.' }] }, { id: 'p3', type: 'paragraph', text: 'Wait an hour.' }]);

    assert.deepEqual(await refactors(0), [], 'no block under the cursor');
    const quick = (await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: atLine(2), context: { diagnostics: [], only: ['quickfix'] } })).result;
    assert.deepEqual(quick.filter((a) => a.kind === 'refactor.rewrite'), [], 'not offered when only quickfixes are asked for');
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
  }
});
