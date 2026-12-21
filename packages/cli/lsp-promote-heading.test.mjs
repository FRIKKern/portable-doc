import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { lint } from './lint-core.js';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-promote/guide.json';

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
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
    open(uri, text) {
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }));
    },
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
  };
}

const heading = (level, words, id) => ({ type: 'heading', level, text: words, ...(id ? { id } : {}) });
const para = (words) => ({ type: 'paragraph', content: [{ type: 'text', value: words }] });

/** `source` with the edits applied, last first, parsed. */
function applied(source, edits) {
  let out = source;
  const starts = [0, ...[...out.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return JSON.parse(out);
}

const guide = {
  title: 'Guide',
  blocks: [
    heading(1, 'Guide', 'guide'),
    heading(2, 'Install', 'install'),
    heading(3, 'Check', 'check'),
    heading(4, 'Steps', 'steps'),
    para('Run the checker.'),
    heading(2, 'Use', 'use'),
    heading(3, 'Basics', 'basics'),
    para('Open a doc.'),
    heading(3, 'Tips', 'tips'),
    heading(2, 'More', 'more'),
  ],
};
const TEXT = `${JSON.stringify(guide, null, 2)}\n`;
const lineOf = (needle) => TEXT.split('\n').findIndex((l) => l.includes(needle));
const jumps = (doc) => lint(doc.blocks).filter((p) => p.rule === 'heading-jump');
const levels = (doc) => doc.blocks.flatMap((b) => (b.type === 'heading' ? [[b.id, b.level]] : []));

test('Promote section and Demote section move a heading with its whole section, only when levels stay valid', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.open(URI, TEXT);
    const on = async (needle, only) => {
      const line = lineOf(needle);
      const res = await lsp.ask('textDocument/codeAction', { textDocument: { uri: URI }, range: { start: { line, character: 6 }, end: { line, character: 6 } }, context: { diagnostics: [], ...(only ? { only } : {}) } });
      return res.result.filter((a) => /^(Promote|Demote) section$/.test(a.title));
    };
    assert.deepEqual(jumps(guide), [], 'the doc starts with no jump');

    // Demote on the Use h2 (after an h4) gives an h3 with h4s under it, and no jump.
    const use = await on('"text": "Use"');
    const demote = use.find((a) => a.title === 'Demote section');
    assert.equal(demote?.kind, 'refactor.rewrite');
    const demoted = applied(TEXT, demote.edit.changes[URI]);
    assert.deepEqual(levels(demoted), [['guide', 1], ['install', 2], ['check', 3], ['steps', 4], ['use', 3], ['basics', 4], ['tips', 4], ['more', 2]]);
    assert.deepEqual(jumps(demoted), []);
    assert.equal(validate(demoted).ok, true);
    assert.deepEqual(demoted.blocks.filter((b) => b.type !== 'heading'), [para('Run the checker.'), para('Open a doc.')]);

    // Promote on the Check h3 under the Install h2 gives an h2 with its h4 as an h3; ids unchanged.
    const check = await on('"text": "Check"');
    const promote = check.find((a) => a.title === 'Promote section');
    assert.ok(promote, JSON.stringify(check.map((a) => a.title)));
    const promoted = applied(TEXT, promote.edit.changes[URI]);
    assert.deepEqual(levels(promoted), [['guide', 1], ['install', 2], ['check', 2], ['steps', 3], ['use', 2], ['basics', 3], ['tips', 3], ['more', 2]]);
    assert.deepEqual(jumps(promoted), []);
    assert.equal(promote.edit.changes[URI].length, 2, 'one edit per heading in the section');

    // Promote on the h1 is not offered (level 0); Demote on the Install h2 after the h1 would jump h1 to h3.
    assert.deepEqual((await on('"text": "Guide"')).map((a) => a.title), ['Demote section']);
    assert.deepEqual((await on('"text": "Install"')).map((a) => a.title), ['Promote section']);

    // A paragraph gets neither, nor does a request for quick fixes only.
    assert.deepEqual(await on('Run the checker.'), []);
    assert.deepEqual(await on('"text": "Use"', ['quickfix']), []);
  } finally {
    await lsp.close();
  }
});
