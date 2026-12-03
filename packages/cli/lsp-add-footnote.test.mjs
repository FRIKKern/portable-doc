import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { frame, framer } from './lsp-core.js';
import { footnoteActions } from './lsp-add-footnote.js';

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
    kill: () => child.kill(),
  };
}

const laid = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
/** The range just after `needle` in `text`, as a cursor. */
function after(text, needle) {
  const lines = text.split('\n');
  const line = lines.findIndex((l) => l.includes(needle));
  const at = { line, character: lines[line].indexOf(needle) + needle.length };
  return { start: at, end: at };
}
/** `text` with the one edit of `action` for `uri` applied. */
function applied(text, action, uri) {
  const [change] = action.edit.changes[uri];
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  return text.slice(0, at(change.range.start)) + change.newText + text.slice(at(change.range.end));
}
function valid(text) {
  const doc = JSON.parse(text);
  const result = validate(doc);
  assert.ok(result.ok, JSON.stringify(result.errors));
  return doc;
}

const tides = {
  blocks: [
    { type: 'heading', level: 1, text: 'Tides' },
    para('Tides turn twice a day[1], the moon pulls them and the sun helps[2].'),
    { type: 'paragraph', content: [{ type: 'text', value: 'Read the tables[2] ' }, { type: 'code', value: 'list[1]' }] },
    { type: 'footnote', notes: [{ text: 'Near enough.' }, { text: 'Less than the moon.' }] },
  ],
};

test('lsp Add footnote here puts [2] between [1] and [2], renumbers the rest, and Remove this footnote undoes it', async () => {
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });
    const open = (uri, text) => lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
    const actions = async (uri, range) => (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range, context: { diagnostics: [] } })).result.filter((a) => a.kind === 'refactor.rewrite.footnote');

    const before = laid(tides);
    const uri = 'file:///tmp/portable-doc-add-footnote/tides.json';
    open(uri, before);
    const add = await actions(uri, after(before, 'pulls them'));
    assert.deepEqual(add.map((a) => a.title), ['Add footnote here'], 'off a marker there is nothing to remove');
    const added = applied(before, add[0], uri);
    assert.equal(added, laid(JSON.parse(added)), 'laid out as format writes it');
    assert.deepEqual(valid(added).blocks, [
      tides.blocks[0],
      para('Tides turn twice a day[1], the moon pulls them[2] and the sun helps[3].'),
      { type: 'paragraph', content: [{ type: 'text', value: 'Read the tables[3] ' }, { type: 'code', value: 'list[1]' }] },
      { type: 'footnote', notes: [{ text: 'Near enough.' }, { text: '…' }, { text: 'Less than the moon.' }] },
    ]);

    const uri2 = 'file:///tmp/portable-doc-add-footnote/added.json';
    open(uri2, added);
    const remove = await actions(uri2, after(added, 'pulls them['));
    assert.deepEqual(remove.map((a) => a.title), ['Remove this footnote'], 'inside a marker nothing is added');
    assert.equal(applied(added, remove[0], uri2), before, 'removing the new note gives the doc back as it was');

    const plain = laid({ blocks: [para('Slack water comes at the turn.'), para('See the chart [1].')] });
    const uri3 = 'file:///tmp/portable-doc-add-footnote/plain.json';
    open(uri3, plain);
    const first = await actions(uri3, after(plain, 'Slack water'));
    assert.deepEqual(first.map((a) => a.title), ['Add footnote here']);
    const made = valid(applied(plain, first[0], uri3));
    assert.deepEqual(made.blocks, [para('Slack water[1] comes at the turn.'), para('See the chart [1].'), { type: 'footnote', notes: [{ text: '…' }] }], 'a block is made at the end; a [1] with no note was no marker');

    assert.deepEqual(await actions(uri, after(before, '"type": "heading"')), [], 'outside a text value there is no footnote action');
    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    lsp.kill();
  }
});

test('Remove this footnote keeps a note another marker refers to; quickfix-only asks get nothing', () => {
  const text = laid(tides);
  const uri = 'file:///tmp/tides.json';
  const params = (needle, only) => ({ textDocument: { uri }, range: after(text, needle), context: { diagnostics: [], ...(only ? { only } : {}) } });
  const remove = footnoteActions(text, params('helps[')).find((a) => a.title === 'Remove this footnote');
  assert.deepEqual(valid(applied(text, remove, uri)).blocks, [tides.blocks[0], para('Tides turn twice a day[1], the moon pulls them and the sun helps.'), tides.blocks[2], tides.blocks[3]]);
  assert.deepEqual(footnoteActions(text, params('pulls them', ['quickfix'])), []);
  assert.equal(footnoteActions(text, params('pulls them', ['refactor'])).length, 1);
});
