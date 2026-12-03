import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: request(method, params) for its reply, send(message), and stop() for its exit code. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return { request, send, stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited) };
}

const tag = (name) => ({ type: 'tag', name });
const para = (...content) => ({ type: 'paragraph', content });
// The open doc: meta.tags `tags` (raw JSON), a paragraph with a #ops tag node, and a text value `value`.
const docText = (tags, value) =>
  ['{', `  "meta": { "title": "On call", "tags": ${tags} },`, '  "blocks": [', '    { "type": "paragraph", "content": [{ "type": "text", "value": "Call " }, { "type": "tag", "name": "ops" }] },', `    { "type": "paragraph", "content": [{ "type": "text", "value": "${value}" }] }`, '  ]', '}'].join('\n');

test('lsp completes #tags and meta tags from the folder with counts, nested after their parent, and hovers a tag with its docs and similar tags', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-tags-')));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify({ blocks: [para(tag('ops'))] }));
  fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ meta: { tags: ['ops', 'ops/oncall'] }, blocks: [] }));
  fs.writeFileSync(path.join(dir, 'd.json'), JSON.stringify({ meta: { tags: ['Ops'] }, blocks: [para(tag('Ops'))] }));
  const file = path.join(dir, 'a.json');
  const uri = pathToFileURL(file).href;
  fs.writeFileSync(file, docText('["ops"]', 'ask'));

  const lsp = client();
  await lsp.request('initialize', { processId: null, workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'docs' }], capabilities: {} });
  let version = 1;
  const edit = (text) => {
    lsp.send({ method: version === 1 ? 'textDocument/didOpen' : 'textDocument/didChange', params: version === 1 ? { textDocument: { uri, languageId: 'json', version, text } } : { textDocument: { uri, version }, contentChanges: [{ text }] } });
    version++;
  };
  // The position just after `typed`, the first time it occurs in `text`.
  const after = (text, typed) => {
    const lines = text.slice(0, text.indexOf(typed) + typed.length).split('\n');
    return { line: lines.length - 1, character: lines.at(-1).length };
  };
  const complete = async (text, typed) => (edit(text), (await lsp.request('textDocument/completion', { textDocument: { uri }, position: after(text, typed) })).result);
  const hover = async (text, typed) => (edit(text), (await lsp.request('textDocument/hover', { textDocument: { uri }, position: after(text, typed) })).result);
  const listed = (r) => r.items.map((i) => [i.label, i.detail]);
  const all = [
    ['ops', '3 docs'],
    ['ops/oncall', '1 doc'],
    ['Ops', '1 doc'],
  ];

  const inText = docText('["ops"]', 'ask #');
  const hash = await complete(inText, 'ask #');
  assert.deepEqual(listed(hash), all);
  assert.deepEqual(hash.items[0].textEdit, { range: { start: after(inText, 'ask #'), end: after(inText, 'ask #') }, newText: 'ops' });
  assert.deepEqual(listed(await complete(docText('["ops"]', 'ask #ops/'), 'ask #ops/')), [['ops/oncall', '1 doc']]);
  assert.equal(await complete(docText('["ops"]', 'ask'), '"ask'), null);

  const inMeta = docText('["ops", ""]', 'ask');
  const meta = await complete(inMeta, '"ops", "');
  assert.deepEqual(listed(meta), all);
  assert.deepEqual(meta.items[2].textEdit.newText, 'Ops');
  const bare = await complete(docText('[ "ops"]', 'ask'), '"tags": [');
  assert.deepEqual(listed(bare), all);
  assert.equal(bare.items[0].textEdit.newText, '"ops"');

  const node = await hover(docText('["ops"]', 'ask'), '"name": "o');
  const value = node.contents.value;
  assert.match(value, /^\*\*#ops\*\* is used in 3 docs:/);
  for (const doc of ['a.json', 'b.json', 'c.json']) assert.ok(value.includes(`- [${doc}](<${pathToFileURL(path.join(dir, doc)).href}>)`), value);
  assert.ok(!value.includes('d.json'), value);
  assert.match(value, /\n\nalso used: Ops$/);
  assert.deepEqual(node.range.start, { line: 3, character: '    { "type": "paragraph", "content": [{ "type": "text", "value": "Call " }, { "type": "tag", "name": '.length });

  const entry = (await hover(docText('["ops"]', 'ask'), '"tags": ["o')).contents.value;
  assert.match(entry, /is used in 3 docs:[\s\S]*also used: Ops$/);

  assert.equal(await lsp.stop(), 0);
  fs.rmSync(dir, { recursive: true, force: true });
});
