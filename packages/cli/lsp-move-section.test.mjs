import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validate } from '@portable-doc/validate';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const CAPS = { workspace: { workspaceEdit: { documentChanges: true, resourceOperations: ['create'] } } };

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
    tell: (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params })),
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
    kill: () => child.kill(),
  };
}

const text = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const head = (value) => ({ type: 'heading', level: 2, content: [text(value)] });
const docText = (blocks) => `${JSON.stringify({ title: 'Guide', blocks }, null, 2)}\n`;

/** `before` with `edits` (LSP TextEdits) applied, last first. */
function applied(before, edits) {
  let out = before;
  const starts = [0, ...[...out.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => (starts[p.line] ?? out.length) + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return out;
}

function workspace() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-move-section-')));
  const guide = docText([para(text('Read '), text('the install steps', '#install'), text('.')), head('Install'), para(text('Run the installer.')), head('Use'), para(text('Open it.'))]);
  fs.writeFileSync(path.join(dir, 'guide.json'), guide);
  fs.writeFileSync(path.join(dir, 'other.json'), docText([para(text('install', './guide.json#install')), para(text('use', './guide.json#use'))]));
  return { dir, guide };
}

test('Move section to new doc: the Install section goes to install.json, a link stays and every #install link follows', async () => {
  const { dir, guide } = workspace();
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: CAPS });
    lsp.tell('textDocument/didOpen', { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: guide } });
    const line = guide.split('\n').findIndex((l) => l.includes('"Install"'));
    const { result } = await lsp.ask('textDocument/codeAction', { textDocument: { uri: uri('guide.json') }, range: { start: { line, character: 4 }, end: { line, character: 4 } }, context: { diagnostics: [], only: ['refactor'] } });
    assert.equal(result.length, 1);
    const [action] = result;
    assert.equal(action.title, 'Move section to new doc install.json');
    assert.equal(action.kind, 'refactor.move');
    const changes = action.edit.documentChanges;
    assert.deepEqual(changes[0], { kind: 'create', uri: uri('install.json') });

    const byUri = new Map(changes.slice(1).map((c) => [c.textDocument.uri, c.edits]));
    assert.deepEqual([...byUri.keys()].sort(), [uri('guide.json'), uri('install.json'), uri('other.json')]);
    const install = JSON.parse(applied('', byUri.get(uri('install.json'))));
    assert.deepEqual(install, { title: 'Install', blocks: [head('Install'), para(text('Run the installer.'))] });
    const after = JSON.parse(applied(guide, byUri.get(uri('guide.json'))));
    assert.deepEqual(after.blocks, [para(text('Read '), text('the install steps', './install.json#install'), text('.')), para(text('Install', './install.json')), head('Use'), para(text('Open it.'))]);
    const otherText = fs.readFileSync(path.join(dir, 'other.json'), 'utf8');
    const other = JSON.parse(applied(otherText, byUri.get(uri('other.json'))));
    assert.equal(other.blocks[0].content[0].marks[0].href, './install.json#install');
    assert.equal(other.blocks[1].content[0].marks[0].href, './guide.json#use');
    // Each edit to a doc not open replaces one JSON string, so its layout stays.
    for (const e of byUri.get(uri('other.json'))) assert.equal(e.range.start.line, e.range.end.line);
    for (const d of [install, after, other]) assert.equal(validate(d).ok, true);
    // Nothing is written until the editor applies the edit.
    assert.equal(fs.existsSync(path.join(dir, 'install.json')), false);

    // A name taken picks the next free one, as -2, -3 go.
    fs.writeFileSync(path.join(dir, 'install.json'), docText([]));
    const again = await lsp.ask('textDocument/codeAction', { textDocument: { uri: uri('guide.json') }, range: { start: { line, character: 4 }, end: { line, character: 4 } }, context: { diagnostics: [] } });
    const move = again.result.find((a) => a.kind === 'refactor.move');
    assert.equal(move.title, 'Move section to new doc install-2.json');
    assert.deepEqual(move.edit.documentChanges[0], { kind: 'create', uri: uri('install-2.json') });

    // Off a heading, or asked only for quickfixes, there is no move.
    const para0 = guide.split('\n').findIndex((l) => l.includes('"Read "'));
    const off = await lsp.ask('textDocument/codeAction', { textDocument: { uri: uri('guide.json') }, range: { start: { line: para0, character: 4 }, end: { line: para0, character: 4 } }, context: { diagnostics: [] } });
    assert.equal(off.result.some((a) => a.kind === 'refactor.move'), false);
    const quick = await lsp.ask('textDocument/codeAction', { textDocument: { uri: uri('guide.json') }, range: { start: { line, character: 4 }, end: { line, character: 4 } }, context: { diagnostics: [], only: ['quickfix'] } });
    assert.equal(quick.result.some((a) => a.kind === 'refactor.move'), false);
    await lsp.close();
  } catch (error) {
    lsp.kill();
    throw error;
  }
});

test('an editor that cannot create files from an edit is offered no move', async () => {
  const { dir, guide } = workspace();
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
    lsp.tell('textDocument/didOpen', { textDocument: { uri, languageId: 'json', version: 1, text: guide } });
    const line = guide.split('\n').findIndex((l) => l.includes('"Install"'));
    const { result } = await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line, character: 4 }, end: { line, character: 4 } }, context: { diagnostics: [] } });
    assert.equal(result.some((a) => a.kind === 'refactor.move'), false);
    await lsp.close();
  } catch (error) {
    lsp.kill();
    throw error;
  }
});
