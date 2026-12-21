// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp's Find all references (textDocument/references) on a heading, a block id and a doc's title, over the
// stdio server: every #link, ./doc.json#anchor link and [[wikilink]] to it across the workspace folder, each at its own
// place in the source, from the backlink index (lsp-backlinks.js); includeDeclaration adds the heading itself.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask(method, params) for its reply, next(match) for the next message that matches. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const seen = [];
  const waiting = [];
  const settle = () => {
    for (const w of [...waiting]) {
      const at = seen.findIndex(w.match);
      if (at !== -1) waiting.splice(waiting.indexOf(w), 1), w.resolve(seen.splice(at, 1)[0]);
    }
  };
  child.stdout.on('data', framer((m) => (seen.push(m), settle())));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  let id = 0;
  return {
    send,
    next,
    ask(method, params) {
      const n = ++id;
      send({ id: n, method, params });
      return next((m) => m.id === n && m.method === undefined);
    },
    exited,
    kill: () => child.kill(),
  };
}

const heading = (text) => JSON.stringify({ type: 'heading', level: 2, text });
const tip = JSON.stringify({ type: 'paragraph', id: 'tip', text: 'Keep it short.' });
const link = (text, href) => JSON.stringify({ type: 'paragraph', content: [{ type: 'text', value: text, marks: [{ type: 'link', href }] }] });
const wiki = (target) => JSON.stringify({ type: 'paragraph', content: [{ type: 'text', value: 'see ' }, { type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
// One block a line from line 2, so block N sits on line N + 2.
const doc = (title, ...blocks) => `{ "title": "${title}",\n  "blocks": [\n    ${blocks.join(',\n    ')}\n  ]\n}\n`;
const GUIDE = doc('Guide', heading('Setup'), tip, link('back to setup', '#setup'), heading('Unused'));
const INTRO = doc('Intro', link('setup', './guide.json#setup'), link('the tip', './guide.json#tip'));
const NOTES = doc('Notes', wiki('Guide#Setup'), wiki('Guide'));
const TEXTS = { 'guide.json': GUIDE, 'intro.json': INTRO, 'notes.json': NOTES };

/** [file, line, start, end] of the string `quoted` on line `line` of `name`: where its reference must point. */
const spot = (name, line, quoted) => {
  const row = TEXTS[name].split('\n')[line];
  const start = row.indexOf(JSON.stringify(quoted));
  assert.ok(start >= 0, `${quoted} is on line ${line} of ${name}`);
  return [name, line, start, start + JSON.stringify(quoted).length];
};
/** The position just inside the first `needle` on line `line` of guide.json. */
const at = (line, needle) => ({ line, character: GUIDE.split('\n')[line].indexOf(needle) + 2 });

test('lsp lists every link to a heading, a block id or the title across the folder, each with its source range', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-references-')));
  const lsp = client();
  try {
    for (const [name, text] of Object.entries(TEXTS)) fs.writeFileSync(path.join(dir, name), text);
    const uri = (name) => pathToFileURL(path.join(dir, name)).href;
    const guide = { textDocument: { uri: uri('guide.json') } };
    const refs = async (position, includeDeclaration = false) => {
      const reply = await lsp.ask('textDocument/references', { ...guide, position, context: { includeDeclaration } });
      return reply.result.map((r) => [path.basename(fileURLToPath(r.uri)), r.range.start.line, r.range.start.character, r.range.end.character]);
    };
    const sorted = (rows) => [...rows].sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);

    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    assert.equal(init.result.capabilities.referencesProvider, true);
    lsp.send({ method: 'initialized', params: {} });
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: GUIDE } } });

    // On the Setup heading's words: the #setup link beside it, ./guide.json#setup in intro and [[Guide#Setup]] in notes.
    const setup = [spot('guide.json', 4, '#setup'), spot('intro.json', 2, './guide.json#setup'), spot('notes.json', 2, 'Guide#Setup')];
    assert.deepEqual(sorted(await refs(at(2, 'Setup'))), setup);

    // includeDeclaration adds the heading itself, first: the whole heading block on line 2.
    const declared = await refs(at(2, 'Setup'), true);
    const row = GUIDE.split('\n')[2];
    assert.deepEqual(declared[0], ['guide.json', 2, row.indexOf('{'), row.lastIndexOf('}') + 1]);
    assert.deepEqual(sorted(declared.slice(1)), setup);

    // On a block's id: the links to that block.
    assert.deepEqual(await refs(at(3, '"tip"')), [spot('intro.json', 3, './guide.json#tip')]);

    // On the title: the links to the doc itself, here the [[Guide]] wikilink.
    assert.deepEqual(await refs(at(0, '"Guide"')), [spot('notes.json', 3, 'Guide')]);

    // A heading nobody links to has no references.
    assert.deepEqual(await refs(at(5, 'Unused')), []);

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
