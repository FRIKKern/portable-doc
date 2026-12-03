import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { frame, framer, server } from './lsp-core.js';
import { linkHover } from './lsp-hover-links.js';
import { tocActions } from './lsp-toc-actions.js';
import { lineStarts, offsetAt } from './lsp-text.js';
import { run as toc } from './commands/toc.js';
import { jsonText } from './shared.js';

const para = (value, marks) => ({ type: 'paragraph', content: [{ type: 'text', value, ...(marks ? { marks } : {}) }] });
const linked = (href) => para('see', [{ type: 'link', href }]);
const words = 'Run the installer once and pick a folder for the docs to live in before you start';

/** The position of the first `needle` in `text`, a character past its first one. */
function at(text, needle) {
  const offset = text.indexOf(needle) + 1;
  const starts = lineStarts(text);
  let line = 0;
  while (starts[line + 1] !== undefined && starts[line + 1] <= offset) line++;
  return { line, character: offset - starts[line] };
}

/** `text` with an action's edits for `uri` made, last first so earlier offsets hold. */
function applied(text, action, uri) {
  const starts = lineStarts(text);
  const edits = action.edit.changes[uri].map((e) => ({ from: offsetAt(text, starts, e.range.start), to: offsetAt(text, starts, e.range.end), newText: e.newText }));
  for (const e of edits.sort((a, b) => b.from - a.from)) text = text.slice(0, e.from) + e.newText + text.slice(e.to);
  return text;
}

/** What `portable-doc toc <file> --write` writes for `text`. */
async function tocWrite(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-toc-'));
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, text);
  assert.equal(await toc([file, '--write'], { stdout: () => {}, stderr: () => {} }), 0);
  return fs.readFileSync(file, 'utf8');
}

test('hover on "#setup" shows the Setup heading, its level and the first words of its section', () => {
  const text = jsonText({ blocks: [{ type: 'heading', level: 1, text: 'Guide' }, linked('#setup'), { type: 'heading', level: 2, text: 'Setup' }, para(`${words} ${words}`), { type: 'heading', level: 2, text: 'Next' }, para('not this')] });
  const h = linkHover(text, at(text, '"#setup"'), null);
  assert.match(h.contents.value, /^\*\*Setup\*\* · h2\n\nRun the installer once/);
  assert.equal(h.contents.value.split('\n\n')[1].replace(/…$/, '').split(' ').length, 30);
  assert.doesNotMatch(h.contents.value, /not this/);
  assert.equal(linkHover(text, at(text, '"Guide"'), null), null);
});

test('hover on ./other.json#a reads other.json once and shows its heading', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-hover-'));
  const other = path.join(dir, 'other.json');
  fs.writeFileSync(other, jsonText({ blocks: [{ type: 'heading', level: 3, text: 'A', id: 'a' }, para('The words under a')] }));
  const text = jsonText({ blocks: [linked('./other.json#a')] });
  const read = mock.method(fs, 'readFileSync');
  t.after(() => read.mock.restore());
  const h = linkHover(text, at(text, '"./other.json#a"'), path.join(dir, 'doc.json'));
  assert.equal(read.mock.calls.filter((c) => path.resolve(String(c.arguments[0])) === other).length, 1);
  assert.equal(h.contents.value, '**A** · h3 in ./other.json\n\nThe words under a');
  // A missing file is not read and gets no hover.
  const gone = jsonText({ blocks: [linked('./gone.json#a')] });
  assert.equal(linkHover(gone, at(gone, '"./gone.json#a"'), path.join(dir, 'doc.json')), null);
});

test('hover on #nowhere says no such heading and names the closest anchor', () => {
  const text = jsonText({ blocks: [{ type: 'heading', level: 2, text: 'Now here' }, { type: 'heading', level: 2, text: 'Elsewhere' }, linked('#nowhere')] });
  assert.equal(linkHover(text, at(text, '"#nowhere"'), null).contents.value, 'no such heading `#nowhere`; the closest is `#now-here`');
});

test('a doc with a stale toc offers Refresh contents whose edit equals toc --write', async () => {
  const uri = 'file:///doc.json';
  const text = jsonText({ blocks: [{ type: 'heading', level: 1, text: 'Guide' }, { type: 'toc', items: [{ text: 'Old', level: 1, anchor: 'old' }] }, { type: 'heading', level: 2, text: 'Setup' }] });
  const [action, ...rest] = tocActions(text, { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } } });
  assert.equal(rest.length, 0);
  assert.equal(action.title, 'Refresh contents');
  const done = applied(text, action, uri);
  assert.equal(done, await tocWrite(text));
  assert.deepEqual(tocActions(done, { textDocument: { uri } }), []);
});

test('a doc with headings and no toc offers Insert contents whose edit equals toc --write; one with none offers nothing', async () => {
  const uri = 'file:///doc.json';
  for (const blocks of [[{ type: 'heading', level: 1, text: 'Guide' }, para('Hi'), { type: 'heading', level: 2, text: 'Setup' }], [para('Hi'), { type: 'section', blocks: [{ type: 'heading', level: 2, text: 'Inner' }] }]]) {
    const text = jsonText({ blocks });
    const [action] = tocActions(text, { textDocument: { uri } });
    assert.equal(action.title, 'Insert contents');
    assert.equal(applied(text, action, uri), await tocWrite(text));
  }
  assert.deepEqual(tocActions(jsonText({ blocks: [para('Hi')] }), { textDocument: { uri } }), []);
  assert.deepEqual(tocActions(jsonText({ blocks: [{ type: 'heading', level: 1, text: 'Guide' }] }), { textDocument: { uri }, context: { only: ['quickfix'] } }), []);
});

test('the server routes link hovers and contents actions', () => {
  const seen = [];
  const s = server((out) => framer((m) => seen.push(m))(Buffer.from(out)), 'test');
  const send = (m) => s.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  const uri = pathToFileURL(path.join(os.tmpdir(), 'pd-hover-server.json')).href;
  const text = jsonText({ blocks: [{ type: 'heading', level: 1, text: 'Guide' }, linked('#guide')] });
  send({ id: 1, method: 'initialize', params: { capabilities: {} } });
  send({ method: 'textDocument/didOpen', params: { textDocument: { uri, text } } });
  send({ id: 2, method: 'textDocument/hover', params: { textDocument: { uri }, position: at(text, '"#guide"') } });
  assert.equal(seen.find((m) => m.id === 2).result.contents.value, '**Guide** · h1\n\nsee');
  send({ id: 3, method: 'textDocument/codeAction', params: { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, context: { diagnostics: [] } } });
  assert.deepEqual(seen.find((m) => m.id === 3).result.map((a) => a.title), ['Insert contents']);
});
