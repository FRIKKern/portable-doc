import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { linkCompleter } from './lsp-complete-links.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: send, ask and close. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => m.id !== undefined && waiting.get(m.id)?.(m)));
  let id = 0;
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      const reply = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return reply;
    },
    close: () => child.kill(),
  };
}

const href = (h) => `{ "type": "paragraph", "content": [{ "type": "text", "value": "#go", "marks": [{ "type": "link", "href": "${h}" }] }] }`;
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Setup steps" },',
  `    ${href('#')},`,
  `    ${href('./')},`,
  `    ${href('./guide.json#')},`,
  `    ${href('gu')},`,
  `    { "type": "paragraph", "id": "tail", "text": "#" }`,
  '  ]',
  '}',
];
// The place just after `words` in row `line`.
const after = (line, words) => ({ line, character: rows[line].indexOf(words) + words.length });

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-complete-links-'));
  const guide = { blocks: [{ type: 'heading', level: 2, text: 'Install it' }, { type: 'heading', level: 3, text: 'Next' }, { type: 'paragraph', id: 'faq', text: 'Asked' }] };
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(guide));
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'deep.json'), '{ "blocks": [] }');
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{}');
  return dir;
}

test('lsp completes link addresses in an href: own #anchors, sibling docs, another doc\'s anchors; nothing new outside an href', async () => {
  const dir = folder();
  const uri = pathToFileURL(path.join(dir, 'main.json')).href;
  const lsp = client();
  try {
    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    assert.ok(init.result.capabilities.completionProvider.triggerCharacters.includes('#'));
    lsp.send({ method: 'initialized', params: {} });
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: rows.join('\n') } } });
    const complete = async (position) => (await lsp.ask('textDocument/completion', { textDocument: { uri }, position })).result;
    const pairs = (r) => r.items.map((i) => [i.label, i.detail]);

    const own = await complete(after(3, '"href": "#'));
    assert.deepEqual(pairs(own), [
      ['#setup-steps', 'Setup steps'],
      ['#tail', 'paragraph id'],
    ]);
    assert.deepEqual(own.items[0].textEdit, { range: { start: after(3, '"href": "'), end: after(3, '"href": "#') }, newText: '#setup-steps' });

    assert.deepEqual(pairs(await complete(after(4, '"href": "./'))), [
      ['./guide.json', 'doc'],
      ['./sub/deep.json', 'doc'],
    ]);
    assert.deepEqual(pairs(await complete(after(5, '"href": "./guide.json#'))), [
      ['./guide.json#install-it', 'Install it'],
      ['./guide.json#next', 'Next'],
      ['./guide.json#faq', 'paragraph id'],
    ]);
    assert.deepEqual(pairs(await complete(after(6, '"href": "gu'))), [['guide.json', 'doc']]);

    // A '#' in a text value or a heading's text is not an address.
    assert.equal(await complete(after(3, '"value": "#')), null);
    assert.equal(await complete(after(7, '"text": "#')), null);
  } finally {
    lsp.close();
  }
});

test('link completion: ../ paths from a doc in a subfolder, anchors of an unclosed href, and none for a web address', () => {
  const dir = folder();
  const links = linkCompleter(() => [dir]);
  const deep = path.join(dir, 'sub', 'deep.json');
  assert.deepEqual(
    links.items('../', '', 0, deep).map((i) => i.label),
    ['../guide.json'],
  );
  const text = '{ "blocks": [{ "type": "heading", "level": 1, "text": "Top" }, { "type": "paragraph", "content": [{ "type": "text", "value": "x", "marks": [{ "type": "link", "href": "#';
  const open = `${text} }] }] }] }`;
  assert.deepEqual(
    links.items('#', open, text.length, deep).map((i) => i.label),
    ['#top'],
  );
  assert.equal(links.items('https://', '', 0, deep), null);
  assert.deepEqual(links.items('./missing.json#', '', 0, deep), []);
});
