// portable-doc lsp's link style actions (lsp-link-wikilink.js), over the stdio server: Convert to wikilink on a
// relative .json link and Convert to relative link on a [[wikilink]] that resolves, keeping the words, the #heading,
// the text around it and format's layout; a wikilink that resolves to nothing gets neither.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const TITLES = ['Convert to wikilink', 'Convert to relative link'];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-link-wiki-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const write = (name, doc) => fs.writeFileSync(path.join(dir, name), JSON.stringify(doc, null, 2));
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
write('setup.json', {
  title: 'Setup',
  blocks: [
    { type: 'paragraph', content: [text('Get the boat ready.')] },
    { type: 'heading', level: 2, content: [text('Install')] },
    { type: 'paragraph', content: [text('Fit the mooring line.')] },
  ],
});
// Two docs share the title Notes, so a link to one becomes a wikilink by its file name.
write('notes-a.json', { title: 'Notes', blocks: [{ type: 'paragraph', content: [text('First.')] }] });
write('notes-b.json', { title: 'Notes', blocks: [{ type: 'paragraph', content: [text('Second.')] }] });

const INDEX = {
  title: 'Index',
  blocks: [
    { type: 'paragraph', content: [text('Read '), text('the install steps', [{ type: 'strong' }, { type: 'link', href: './setup.json#install' }]), text(' first.')] },
    { type: 'paragraph', content: [text('See '), { type: 'wikilink', target: 'Setup#Install', children: [text('Setup#Install')] }, text('.')] },
    { type: 'paragraph', content: [text('Also '), { type: 'wikilink', target: 'Nowhere#Install', children: [text('Nowhere#Install')] }] },
    { type: 'paragraph', content: [{ type: 'link', href: './notes-b.json', children: [text('Notes')] }] },
  ],
};
const SOURCE = JSON.stringify(INDEX, null, 2);
const URI = pathToFileURL(path.join(dir, 'index.json')).href;

/** The code actions the stdio server offers on the line holding `needle` in SOURCE, opened as index.json. */
async function actionsAt(needle) {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    const replies = new Map();
    let id = 0;
    child.stdout.on('data', framer((m) => m.id !== undefined && m.method === undefined && replies.get(m.id)?.(m)));
    const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
    const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
    await request('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    send({ method: 'initialized', params: {} });
    send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: 1, text: SOURCE } } });
    const lines = SOURCE.split('\n');
    const line = lines.findIndex((l) => l.includes(needle));
    assert.ok(line >= 0, needle);
    const position = { line, character: lines[line].indexOf(needle) + 1 };
    const reply = await request('textDocument/codeAction', { textDocument: { uri: URI }, range: { start: position, end: position }, context: { diagnostics: [] } });
    return reply.result.filter((a) => TITLES.includes(a.title));
  } finally {
    child.kill();
  }
}

/** SOURCE with the one action's one edit applied. */
function applied(action) {
  const [edit, ...more] = action.edit.changes[URI];
  assert.equal(more.length, 0);
  const starts = [0];
  for (const m of SOURCE.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = (p) => starts[p.line] + p.character;
  return SOURCE.slice(0, at(edit.range.start)) + edit.newText + SOURCE.slice(at(edit.range.end));
}

/** INDEX with the inline nodes of block `b` from `from` (count `n`) replaced by `nodes`, laid out as format writes it. */
function expected(b, from, n, ...nodes) {
  const doc = structuredClone(INDEX);
  doc.blocks[b].content.splice(from, n, ...nodes);
  return JSON.stringify(doc, null, 2);
}

test('Convert to wikilink: a link to ./setup.json#install becomes [[Setup#Install|the install steps]], its other marks kept', async () => {
  const actions = await actionsAt('"href": "./setup.json#install"');
  assert.deepEqual(actions.map((a) => [a.title, a.kind]), [['Convert to wikilink', 'refactor.rewrite']]);
  const wiki = { type: 'wikilink', target: 'Setup#Install', alias: 'the install steps', children: [text('the install steps', [{ type: 'strong' }])] };
  assert.equal(applied(actions[0]), expected(0, 1, 1, wiki));
});

test('Convert to relative link: [[Setup#Install]] becomes a link to ./setup.json#install with the words Setup#Install', async () => {
  const actions = await actionsAt('"target": "Setup#Install"');
  assert.deepEqual(actions.map((a) => a.title), ['Convert to relative link']);
  assert.equal(applied(actions[0]), expected(1, 1, 1, text('Setup#Install', [{ type: 'link', href: './setup.json#install' }])));
});

test('a wikilink that resolves to no doc gets no action', async () => {
  assert.deepEqual(await actionsAt('"target": "Nowhere#Install"'), []);
});

test('a link to a doc whose title another doc has becomes a wikilink by its file name', async () => {
  const actions = await actionsAt('"href": "./notes-b.json"');
  assert.deepEqual(actions.map((a) => a.title), ['Convert to wikilink']);
  assert.equal(applied(actions[0]), expected(3, 0, 1, { type: 'wikilink', target: 'notes-b', alias: 'Notes', children: [text('Notes')] }));
});
