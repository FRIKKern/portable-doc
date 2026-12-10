import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response, notes the notifications. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  const notes = [];
  child.stdout.on('data', framer((m) => (m.id !== undefined && waiting.has(m.id) ? waiting.get(m.id)(m) : notes.push(m))));
  let id = 0;
  return {
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    notes,
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
  };
}

const text = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const wiki = (target) => para({ type: 'wikilink', target, children: [text(target)] });
const write = (dir, name, blocks) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), `${JSON.stringify({ blocks }, null, 2)}\n`);
};

/** The text of `file` with the WorkspaceEdit's edits for it applied, last first. */
function applied(file, edits) {
  let out = fs.readFileSync(file, 'utf8');
  const starts = [0, ...[...out.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return JSON.parse(out);
}

function workspace() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-rename-file-')));
  write(dir, 'guide/setup.json', [{ type: 'heading', level: 2, text: 'Ports' }, para(text('See the intro', './intro.json'))]);
  write(dir, 'guide/intro.json', [para(text('ports', './setup.json#ports')), para(text('elsewhere', 'https://example.com/setup.json'))]);
  write(dir, 'notes/todo.json', [para(text('setup', '../guide/setup.json')), wiki('setup'), wiki('intro')]);
  return dir;
}

test('willRenameFiles rewrites the relative links and file-name wikilinks to a renamed doc, #anchors kept', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = workspace();
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  assert.deepEqual(init.result.capabilities.workspace.fileOperations.willRename.filters[0], { scheme: 'file', pattern: { glob: '**/*.json', matches: 'file' } });

  const { result } = await lsp.ask('workspace/willRenameFiles', { files: [{ oldUri: uri('guide/setup.json'), newUri: uri('guide/install.json') }] });
  assert.deepEqual(Object.keys(result.changes).sort(), [uri('guide/intro.json'), uri('notes/todo.json')]);
  const intro = applied(path.join(dir, 'guide/intro.json'), result.changes[uri('guide/intro.json')]);
  assert.equal(intro.blocks[0].content[0].marks[0].href, './install.json#ports');
  assert.equal(intro.blocks[1].content[0].marks[0].href, 'https://example.com/setup.json');
  const todo = applied(path.join(dir, 'notes/todo.json'), result.changes[uri('notes/todo.json')]);
  assert.equal(todo.blocks[0].content[0].marks[0].href, '../guide/install.json');
  assert.equal(todo.blocks[1].content[0].target, 'install');
  assert.equal(todo.blocks[2].content[0].target, 'intro');
  // Each edit replaces one JSON string, so the layout around it stays.
  for (const e of result.changes[uri('notes/todo.json')]) assert.equal(e.range.start.line, e.range.end.line);

  // A doc nothing links to gets no edit.
  const none = await lsp.ask('workspace/willRenameFiles', { files: [{ oldUri: uri('notes/todo.json'), newUri: uri('notes/done.json') }] });
  assert.equal(none.result, null);
  await lsp.close();
});

test('willRenameFiles for a folder rewrites the links into and out of every doc under it', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = workspace();
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const lsp = client();
  await lsp.ask('initialize', { processId: null, workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'docs' }], capabilities: {} });
  const { result } = await lsp.ask('workspace/willRenameFiles', { files: [{ oldUri: uri('guide'), newUri: uri('manual/guide') }] });
  assert.deepEqual(Object.keys(result.changes), [uri('notes/todo.json')]);
  const todo = applied(path.join(dir, 'notes/todo.json'), result.changes[uri('notes/todo.json')]);
  assert.equal(todo.blocks[0].content[0].marks[0].href, '../manual/guide/setup.json');
  // A file name that did not change keeps its wikilink.
  assert.equal(todo.blocks[1].content[0].target, 'setup');
  // Links between docs that moved together still name each other, so those docs get no edit.
  await lsp.close();
});
