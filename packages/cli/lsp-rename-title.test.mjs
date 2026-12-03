import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => m.id !== undefined && waiting.has(m.id) && waiting.get(m.id)(m)));
  let id = 0;
  return {
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    kill: () => child.kill(),
    tell: (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params })),
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
  };
}

const text = (value) => ({ type: 'text', value });
const wiki = (target, alias) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, ...(alias ? { alias } : {}), children: [text(alias ?? target)] }] });
const save = (dir, name, doc) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);

/** The text of `file` with the WorkspaceEdit's edits for it applied, last first. */
function applied(file, edits) {
  let out = fs.readFileSync(file, 'utf8');
  const starts = [0, ...[...out.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return JSON.parse(out);
}

function workspace() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-rename-title-')));
  save(dir, 'release.json', { title: 'Release checklist', blocks: [{ type: 'heading', level: 1, content: [text('Release checklist')] }, { type: 'heading', level: 2, content: [text('Steps')] }] });
  save(dir, 'plan.json', { title: 'Plan', blocks: [wiki('Release checklist'), wiki('release checklist#Steps', 'the steps'), wiki('release'), wiki('Elsewhere')] });
  save(dir, 'notes.json', { title: 'Ideas', blocks: [wiki('Release checklist|the list')] });
  return dir;
}

test('rename on a title sets it, its h1 and every [[wikilink]] naming the doc by it; a title another doc has is refused', async () => {
  const dir = workspace();
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const own = fs.readFileSync(path.join(dir, 'release.json'), 'utf8');
  const lines = own.split('\n');
  const line = lines.findIndex((l) => l.includes('"title"'));
  const position = { line, character: lines[line].indexOf('Release') + 2 };
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    lsp.tell('textDocument/didOpen', { textDocument: { uri: uri('release.json'), languageId: 'json', version: 1, text: own } });

    const prepared = await lsp.ask('textDocument/prepareRename', { textDocument: { uri: uri('release.json') }, position });
    assert.equal(prepared.result.placeholder, 'Release checklist');
    assert.deepEqual(prepared.result.range, { start: { line, character: lines[line].indexOf('Release') }, end: { line, character: lines[line].indexOf('Release') + 'Release checklist'.length } });

    const { result } = await lsp.ask('textDocument/rename', { textDocument: { uri: uri('release.json') }, position, newName: 'Launch checklist' });
    assert.deepEqual(Object.keys(result.changes).sort(), [uri('notes.json'), uri('plan.json'), uri('release.json')]);
    const release = applied(path.join(dir, 'release.json'), result.changes[uri('release.json')]);
    assert.equal(release.title, 'Launch checklist');
    assert.equal(release.blocks[0].content[0].value, 'Launch checklist');
    assert.equal(release.blocks[1].content[0].value, 'Steps');
    const plan = applied(path.join(dir, 'plan.json'), result.changes[uri('plan.json')]);
    assert.deepEqual(plan.blocks.map((b) => b.content[0].target), ['Launch checklist', 'Launch checklist#Steps', 'release', 'Elsewhere']);
    assert.equal(plan.blocks[1].content[0].alias, 'the steps');
    const notes = applied(path.join(dir, 'notes.json'), result.changes[uri('notes.json')]);
    assert.equal(notes.blocks[0].content[0].target, 'Launch checklist|the list');

    // Another note's title, case ignored, and another note's file name are refused with a message.
    for (const taken of ['ideas', 'NOTES']) {
      const refused = await lsp.ask('textDocument/rename', { textDocument: { uri: uri('release.json') }, position, newName: taken });
      assert.equal(refused.result, undefined);
      assert.match(refused.error.message, /already has the title or file name/);
    }
    // Away from the title, rename is the block id rename as before, which refuses a place with no id.
    const away = await lsp.ask('textDocument/prepareRename', { textDocument: { uri: uri('release.json') }, position: { line: 0, character: 0 } });
    assert.equal(away.result, undefined);
    await lsp.close();
  } finally {
    lsp.kill();
  }
});
