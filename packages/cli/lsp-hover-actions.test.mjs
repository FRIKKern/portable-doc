import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { main } from './index.js';
import { linkHover, readLinkedDoc } from './lsp-hover-link.js';
import { tocActions } from './lsp-toc-actions.js';

const para = (text, href) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "${text}", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const docText = (...rows) => ['{', '  "blocks": [', rows.join(',\n'), '  ]', '}', ''].join('\n');
// The position just inside the quoted address `href` in `text`.
const on = (text, href) => {
  const lines = text.split('\n');
  const line = lines.findIndex((l) => l.includes(`"${href}"`));
  return { line, character: lines[line].indexOf(`"${href}"`) + 2 };
};
const withDir = (fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-hover-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
};

const setup = docText(
  '    { "type": "heading", "level": 1, "text": "Guide" }',
  para('See setup', '#setup'),
  '    { "type": "heading", "level": 2, "text": "Setup" }',
  '    { "type": "paragraph", "text": "Unpack the box and plug the cable into the wall." }',
  '    { "type": "heading", "level": 2, "text": "Nowere" }',
  para('Lost', '#nowhere'),
);

test('hover on "#setup" shows the Setup heading, its level and its first words', () => {
  const h = linkHover(setup, on(setup, '#setup'), null);
  assert.equal(h.contents.value, 'Setup · heading level 2\n\nUnpack the box and plug the cable into the wall.');
  assert.deepEqual(h.range.start, { line: 3, character: on(setup, '#setup').character - 1 });
  assert.equal(linkHover(setup, { line: 2, character: 4 }, null), null);
});

test('hover on #nowhere says no such heading and names the closest anchor', () => {
  assert.equal(linkHover(setup, on(setup, '#nowhere'), null).contents.value, 'no such heading "#nowhere"; the closest is "#nowere"');
});

test('hover on ./other.json#a reads other.json once and shows its heading', () =>
  withDir((dir) => {
    fs.writeFileSync(path.join(dir, 'other.json'), JSON.stringify({ blocks: [{ type: 'heading', level: 3, text: 'A' }, { type: 'paragraph', text: 'Words under a.' }] }));
    const text = docText(para('Other', './other.json#a'), para('Gone', './gone.json#a'));
    const file = path.join(dir, 'doc.json');
    const reads = [];
    const read = (f) => (reads.push(f), readLinkedDoc(f));
    assert.equal(linkHover(text, on(text, './other.json#a'), file, read).contents.value, 'A · heading level 3\n\nWords under a.');
    assert.deepEqual(reads, [path.join(dir, 'other.json')]);
    assert.equal(linkHover(text, on(text, './gone.json#a'), file, read), null);
    assert.equal(reads.length, 1, 'a missing file is never read');
  }));

const io = () => {
  const r = { stdout: '', stderr: '' };
  return { r, io: { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false } };
};
const ask = (text, uri) => tocActions(text, { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, context: { diagnostics: [] } });

test('a doc with a stale toc offers Refresh contents whose edit equals toc --write', () =>
  withDir(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const text = docText('    { "type": "heading", "level": 1, "text": "Guide" }', '    { "type": "toc", "items": [] }', '    { "type": "heading", "level": 2, "text": "Use" }');
    fs.writeFileSync(file, text);
    const uri = pathToFileURL(file).href;
    const [action, more] = ask(text, uri);
    assert.equal(more, undefined);
    assert.equal(action.title, 'Refresh contents');
    assert.equal(action.kind, 'source.toc');
    const [change] = action.edit.changes[uri];
    assert.deepEqual(change.range, { start: { line: 0, character: 0 }, end: { line: 7, character: 0 } });
    const { r, io: out } = io();
    assert.equal(await main(['toc', file, '--write'], out), 0, r.stderr);
    const written = fs.readFileSync(file, 'utf8');
    assert.equal(change.newText, written);
    assert.deepEqual(ask(written, uri), [], 'a current toc offers nothing');
  }));

test('a doc with headings and no toc offers Insert contents after its first heading; one without headings offers nothing', () => {
  const text = docText('    { "type": "heading", "level": 1, "text": "Guide" }', '    { "type": "paragraph", "text": "Hello." }');
  const [action] = ask(text, 'file:///guide.json');
  assert.equal(action.title, 'Insert contents');
  assert.deepEqual(JSON.parse(action.edit.changes['file:///guide.json'][0].newText).blocks[1], { type: 'toc', items: [{ text: 'Guide', level: 1, anchor: 'guide' }] });
  assert.deepEqual(ask(docText('    { "type": "paragraph", "text": "Hello." }'), 'file:///plain.json'), []);
  assert.deepEqual(tocActions(text, { textDocument: { uri: 'file:///guide.json' }, context: { only: ['quickfix'] } }), []);
});
