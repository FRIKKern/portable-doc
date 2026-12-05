// SPDX-License-Identifier: Apache-2.0
// diff --as-block: two files or two code blocks as a diff block, printed or inserted into a doc, and the
// lsp action Compare with next code block giving the same block. Fixtures are synthetic.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';
import { TITLE, diffBlockActions } from './lsp-diff-block.js';
import { lineStarts } from './lsp-text.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-diff-as-block-'));
const home = process.cwd();
before(() => process.chdir(tmp));
after(() => {
  process.chdir(home);
  fs.rmSync(tmp, { recursive: true, force: true });
});

const OLD = 'server:\n  port: 8080\n  host: localhost\n';
const NEW = 'server:\n  port: 9090\n  host: localhost\n';
const DIFF = ['@@ -1,3 +1,3 @@', ' server:', '-  port: 8080', '+  port: 9090', '   host: localhost', ''].join('\n');
const DOC = {
  title: 'Upgrade',
  blocks: [
    { id: 'intro', type: 'paragraph', text: 'Before and after.' },
    { id: 'old', type: 'code', lang: 'yaml', value: OLD },
    { id: 'new', type: 'code', lang: 'yaml', value: NEW },
    { id: 'end', type: 'paragraph', text: 'Restart the server.' },
  ],
};
const docText = `${JSON.stringify(DOC, null, 2)}\n`;

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** `text` with the one-range edits of an LSP workspace edit applied. */
function apply(text, edit) {
  const [[, edits]] = Object.entries(edit.changes);
  const starts = lineStarts(text);
  const at = (p) => starts[p.line] + p.character;
  return [...edits].sort((a, b) => at(b.range.start) - at(a.range.start)).reduce((t, e) => t.slice(0, at(e.range.start)) + e.newText + t.slice(at(e.range.end)), text);
}

test('two YAML files give a diff block with their + and - lines and language yaml, its tally on stderr', async () => {
  fs.writeFileSync('old.yaml', OLD);
  fs.writeFileSync('new.yml', NEW);
  const r = await call(['diff', '--as-block', 'old.yaml', 'new.yml']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { type: 'diff', diff: `--- old.yaml\n+++ new.yml\n${DIFF}`, lang: 'yaml' });
  assert.equal(r.stderr, 'diff block: +1 −1\n');
  const named = await call(['diff', '--as-block', 'old.yaml', 'new.yml', '--language', 'toml']);
  assert.equal(JSON.parse(named.stdout).lang, 'toml');
});

test('two code block ids in a doc give the same lines, named by their doc.json#id', async () => {
  fs.writeFileSync('upgrade.json', docText);
  const r = await call(['diff', '--as-block', 'upgrade.json#old', 'upgrade.json#new']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { type: 'diff', diff: `--- upgrade.json#old\n+++ upgrade.json#new\n${DIFF}`, lang: 'yaml' });
  const notCode = await call(['diff', '--as-block', 'upgrade.json#intro', 'upgrade.json#new']);
  assert.deepEqual([notCode.status, notCode.stdout, notCode.stderr], [2, '', 'upgrade.json#intro: a paragraph block, not a code block\n']);
});

test('--into inserts the block after --after and the doc validates; the lsp action inserts the same block', async () => {
  fs.writeFileSync('upgrade.json', docText);
  const r = await call(['diff', '--as-block', 'upgrade.json#old', 'upgrade.json#new', '--into', 'upgrade.json', '--after', 'new']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, 'upgrade.json: diff block: +1 −1, after new\n', '']);
  const written = JSON.parse(fs.readFileSync('upgrade.json', 'utf8'));
  assert.ok(validate(written).ok);
  assert.deepEqual(written.blocks.map((b) => b.id ?? b.type), ['intro', 'old', 'new', 'diff', 'end']);

  // The cursor on the "old" code block's line; the action needs nothing but the text and the uri.
  const uri = pathToFileURL(path.join(tmp, 'upgrade.json')).href;
  const line = docText.split('\n').findIndex((l) => l.includes('"id": "old"'));
  const actions = diffBlockActions(docText, { textDocument: { uri }, range: { start: { line, character: 6 }, end: { line, character: 6 } }, context: { diagnostics: [] } });
  assert.deepEqual(actions.map((a) => [a.title, a.kind]), [[TITLE, 'refactor.rewrite.diff']]);
  const edited = JSON.parse(apply(docText, actions[0].edit));
  assert.deepEqual(edited, written);
  // On the last code block there is no next one; a client asking only for quick fixes gets none.
  const last = docText.split('\n').findIndex((l) => l.includes('"id": "new"'));
  assert.deepEqual(diffBlockActions(docText, { textDocument: { uri }, range: { start: { line: last, character: 6 } } }), []);
  assert.deepEqual(diffBlockActions(docText, { textDocument: { uri }, range: { start: { line, character: 6 } }, context: { only: ['quickfix'] } }), []);
});

test('identical sides give an empty diff with a note; usage errors exit 2', async () => {
  fs.writeFileSync('same.yaml', OLD);
  fs.writeFileSync('again.yaml', OLD);
  const r = await call(['diff', '--as-block', 'same.yaml', 'again.yaml']);
  assert.deepEqual([r.status, JSON.parse(r.stdout), r.stderr], [0, { type: 'diff', diff: '', lang: 'yaml' }, 'the two sides are the same: an empty diff block\n']);
  for (const [args, message] of [
    [['diff', '--as-block', 'same.yaml', 'again.yaml', '--json'], '--as-block cannot go with --json'],
    [['diff', '--as-block', 'same.yaml', 'again.yaml', '--into', 'upgrade.json'], '--into needs --after <block-id>'],
    [['diff', 'same.yaml', 'again.yaml', '--language', 'yaml'], '--language goes with --as-block'],
  ]) {
    const bad = await call(args);
    assert.equal(bad.status, 2, args.join(' '));
    assert.ok(bad.stderr.includes(message), bad.stderr);
  }
  const outside = await call(['diff', '--as-block', path.join(os.tmpdir(), '..', 'x.yaml'), 'same.yaml']);
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /not a file inside this folder/);
});
