import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { linkHover } from './lsp-hover-link.js';
import { tocActions } from './lsp-toc-actions.js';

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const text = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
const quiet = { stdout: () => {}, stderr: () => {}, stdinIsTTY: false };

/** The position of the middle of `needle`'s first match in `body`. */
function inside(body, needle) {
  const at = body.indexOf(needle) + Math.floor(needle.length / 2);
  const before = body.slice(0, at);
  return { line: before.split('\n').length - 1, character: at - before.lastIndexOf('\n') - 1 };
}

/** `body` with one workspace edit's single change applied. */
function apply(body, edit) {
  const [{ range, newText }] = Object.values(edit.changes)[0];
  const starts = [0, ...[...body.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  return body.slice(0, at(range.start)) + newText + body.slice(at(range.end));
}

function withDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-hover-actions-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

const guide = {
  blocks: [
    { type: 'heading', level: 1, text: 'Guide' },
    link('#setup'),
    link('#nowhere'),
    link('./other.json#a'),
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'paragraph', text: 'Fill the tank before you leave the harbour.' },
    { type: 'heading', level: 2, text: 'No where' },
  ],
};

test('lsp hover on "#setup" shows the Setup heading, its level and its first words', () => {
  const body = text(guide);
  const hover = linkHover(body, inside(body, '"#setup"'), null);
  assert.match(hover.contents.value, /^\*\*Setup\*\* \(h2\)\n\nFill the tank before you leave the harbour\.$/);
  assert.equal(hover.range.start.line, inside(body, '"#setup"').line);
  assert.equal(linkHover(body, inside(body, '"Setup"'), null), null);
});

test('lsp hover on #nowhere says there is no such heading and names the closest anchor', () => {
  const body = text(guide);
  const hover = linkHover(body, inside(body, '"#nowhere"'), null);
  assert.equal(hover.contents.value, 'No such heading #nowhere; the closest is #no-where');
});

test('lsp hover on ./other.json#a reads other.json once and shows its heading', () =>
  withDir((dir) => {
    const other = path.join(dir, 'other.json');
    fs.writeFileSync(other, text({ blocks: [{ type: 'heading', level: 3, text: 'A' }, { type: 'paragraph', text: 'Alpha words.' }] }));
    const reads = [];
    const readFile = (file, enc) => (reads.push(file), fs.readFileSync(file, enc));
    const body = text(guide);
    const hover = linkHover(body, inside(body, './other.json#a'), path.join(dir, 'guide.json'), readFile);
    assert.deepEqual(reads, [other]);
    assert.equal(hover.contents.value, '**A** (h3) in ./other.json\n\nAlpha words.');
    assert.equal(linkHover(body, inside(body, './other.json#a'), path.join(dir, 'nested', 'guide.json'), readFile), null);
    assert.equal(reads.length, 1);
  }));

test('lsp code actions: Insert contents and Refresh contents each give what toc --write writes', () =>
  withDir(async (dir) => {
    const uri = 'file:///guide.json';
    const plain = text(guide);
    const stale = text({ blocks: [{ type: 'heading', level: 1, text: 'Guide' }, { type: 'toc', items: [{ text: 'Old', level: 1, anchor: 'old' }] }, { type: 'heading', level: 2, text: 'Setup' }] });
    for (const [body, title] of [[plain, 'Insert contents'], [stale, 'Refresh contents']]) {
      const actions = tocActions(body, { textDocument: { uri }, context: { diagnostics: [] } });
      assert.deepEqual(actions.map((a) => [a.title, a.kind]), [[title, 'source.toc']]);
      const file = path.join(dir, 'guide.json');
      fs.writeFileSync(file, body);
      assert.equal(await main(['toc', file, '--write'], quiet), 0);
      assert.equal(apply(body, actions[0].edit), fs.readFileSync(file, 'utf8'));
      assert.deepEqual(tocActions(fs.readFileSync(file, 'utf8'), { textDocument: { uri }, context: { diagnostics: [] } }), []);
    }
    assert.deepEqual(tocActions(stale, { textDocument: { uri }, context: { only: ['quickfix'] } }), []);
    assert.deepEqual(tocActions(text({ blocks: [{ type: 'paragraph', text: 'No headings.' }] }), { textDocument: { uri }, context: {} }), []);
  }));
