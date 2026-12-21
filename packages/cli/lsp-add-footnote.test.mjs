// portable-doc lsp's footnote actions (lsp-add-footnote.js), over the stdio server: Add footnote here between
// [1] and [2] makes a new [2] and renumbers the old [2] to [3] in text and notes; a doc with no footnote block
// gets one; Remove this footnote on [2] takes it and its note out and renumbers back. Each edit validates.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-add-footnote/tides.json';
const KIND = 'refactor.rewrite.footnote';

/** portable-doc lsp as a child: request(method, params) for its reply, open(text), change(text), stop() for its exit code and kill(). */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  let version = 1;
  child.stdout.on('data', framer((m) => m.id !== undefined && m.method === undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version, text } } }),
    change: (text) => send({ method: 'textDocument/didChange', params: { textDocument: { uri: URI, version: ++version }, contentChanges: [{ text }] } }),
    stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited),
    kill: () => child.kill(),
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

/** The position just after `words` in `text` (its first use). */
function after(text, words) {
  const offset = text.indexOf(words) + words.length;
  assert.ok(offset >= words.length, `no ${words} in the doc`);
  const lines = text.slice(0, offset).split('\n');
  return { line: lines.length - 1, character: lines.at(-1).length };
}

const laid = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const valid = (text) => {
  const doc = JSON.parse(text);
  const result = validate(doc);
  assert.ok(result.ok, JSON.stringify(result.errors));
  return doc;
};
const pick = (list, title) => list.find((a) => a.title === title) ?? assert.fail(`no ${title} in ${list.map((a) => a.title).join(', ')}`);

const NOTED = laid({
  blocks: [
    para('Tides turn[1] twice a day and the moon pulls them[2].'),
    { type: 'footnote', notes: [{ text: 'Twice, near enough.' }, { text: 'The moon pulls harder than the sun.' }] },
  ],
});
const BARE = laid({ blocks: [{ type: 'heading', level: 1, text: 'Tides' }, para('No notes yet.')] });

test('lsp adds a footnote at the cursor and renumbers the later markers and notes, and Remove this footnote renumbers back', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  try {
    await lsp.request('initialize', { processId: null, rootUri: null, capabilities: {} });
    const actions = async (position) => {
      const reply = await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: { start: position, end: position }, context: { diagnostics: [] } });
      return reply.result.filter((a) => a.kind === KIND);
    };

    lsp.open(NOTED);
    const between = await actions(after(NOTED, 'a day'));
    assert.deepEqual(between.map((a) => a.title), ['Add footnote here']);
    const added = apply(NOTED, pick(between, 'Add footnote here').edit);
    assert.equal(added, laid(JSON.parse(added)), 'the whole doc laid out as format writes it');
    const doc = valid(added);
    assert.equal(doc.blocks[0].content[0].value, 'Tides turn[1] twice a day[2] and the moon pulls them[3].', 'a new [2]; the old [2] is [3]');
    assert.deepEqual(doc.blocks[1].notes.map((n) => n.text), ['Twice, near enough.', '…', 'The moon pulls harder than the sun.'], 'its note is second');

    lsp.change(added);
    const onTwo = await actions(after(added, 'a day[2'));
    const removed = apply(added, pick(onTwo, 'Remove this footnote').edit);
    valid(removed);
    assert.equal(removed, NOTED, 'removing the new [2] gives the doc back, [3] renumbered to [2]');
    assert.deepEqual(await actions(after(added, 'near')), [], 'no footnote actions in a note\'s words');

    lsp.change(BARE);
    const bare = await actions(after(BARE, 'No notes'));
    const made = apply(BARE, pick(bare, 'Add footnote here').edit);
    const fresh = valid(made);
    assert.equal(fresh.blocks[1].content[0].value, 'No notes[1] yet.');
    assert.deepEqual(fresh.blocks.at(-1), { type: 'footnote', notes: [{ text: '…' }] }, 'a footnote block is made at the end');

    lsp.change(made);
    const removedAgain = apply(made, pick(await actions(after(made, 'No notes[')), 'Remove this footnote').edit);
    assert.equal(removedAgain, BARE, 'removing the only note takes its block out too');
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
  }
});
