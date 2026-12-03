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

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => m.id !== undefined && waiting.get(m.id)?.(m)));
  let id = 0;
  return {
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    send: (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params })),
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
  };
}

const words = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const heading = (value) => ({ type: 'heading', level: 2, content: [words(value)] });
const docText = (doc) => `${JSON.stringify(doc, null, 2)}\n`;

/** `text` with the edits applied, last first, parsed. */
function applied(text, edits) {
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  let out = text;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return JSON.parse(out);
}

const hrefs = (doc) => doc.blocks.flatMap((b) => (b.content ?? []).flatMap((n) => (n.marks ?? []).map((m) => m.href)));
const caps = { workspace: { workspaceEdit: { documentChanges: true, resourceOperations: ['create'] } } };

test('lsp Move section to new doc on the Install heading makes install.json, leaves a link and rewrites every #install link', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-move-section-')));
  const guide = { title: 'Guide', blocks: [heading('Intro'), para(words('See install', '#install')), heading('Install'), para(words('Run the installer.')), heading('Use it')] };
  const text = docText(guide);
  fs.writeFileSync(path.join(dir, 'guide.json'), text);
  fs.writeFileSync(path.join(dir, 'other.json'), docText({ blocks: [para(words('install', './guide.json#install')), para(words('use', './guide.json#use-it'))] }));
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: caps });
    lsp.send('initialized', {});
    lsp.send('textDocument/didOpen', { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text } });
    const line = text.split('\n').findIndex((l) => l.includes('"Install"'));
    const at = { start: { line, character: 0 }, end: { line, character: 0 } };
    const ask = (context) => lsp.ask('textDocument/codeAction', { textDocument: { uri: uri('guide.json') }, range: at, context: { diagnostics: [], ...context } }).then((r) => r.result.filter((a) => a.kind === 'refactor.move'));

    const [action, ...rest] = await ask({});
    assert.equal(rest.length, 0);
    assert.equal(action.title, 'Move section to new doc');
    const changes = action.edit.documentChanges;
    assert.deepEqual(changes[0], { kind: 'create', uri: uri('install.json') });
    const editsFor = (u) => changes.filter((c) => c.textDocument?.uri === u).flatMap((c) => c.edits);

    const made = applied('', editsFor(uri('install.json')));
    assert.deepEqual(made, { title: 'Install', blocks: [heading('Install'), para(words('Run the installer.'))] });
    const left = applied(text, editsFor(uri('guide.json')));
    assert.deepEqual(left.blocks.map((b) => b.type), ['heading', 'paragraph', 'paragraph', 'heading']);
    assert.deepEqual(hrefs(left), ['./install.json#install', './install.json']);
    assert.equal(left.blocks[2].content[0].value, 'Install');
    const other = applied(fs.readFileSync(path.join(dir, 'other.json'), 'utf8'), editsFor(uri('other.json')));
    assert.deepEqual(hrefs(other), ['./install.json#install', './guide.json#use-it']);
    for (const doc of [made, left, other]) assert.equal(validate(doc).ok, true);

    // An automatic request, on each cursor move, gets none; a name already there gets the next free one.
    assert.deepEqual(await ask({ triggerKind: 2 }), []);
    fs.writeFileSync(path.join(dir, 'install.json'), docText({ blocks: [] }));
    const [again] = await ask({ only: ['refactor'] });
    assert.deepEqual(again.edit.documentChanges[0], { kind: 'create', uri: uri('install-2.json') });
    await lsp.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
