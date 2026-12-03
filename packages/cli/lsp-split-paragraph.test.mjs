// portable-doc lsp's long-paragraph quick fixes (lsp-split-paragraph.js), over the stdio server: the
// paragraph splits at a sentence boundary into two valid paragraphs, the first keeping the block id,
// and a mark or link across the cut is carried into both halves.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-split/notes.json';
const SPLITS = /^(Split at sentence|Start a new paragraph)/;

/** portable-doc lsp as a child: actions(text, line) opens text and asks for the code actions on `line`; kill() ends it. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  let version = 0;
  return {
    init: () => request('initialize', { processId: null, rootUri: null, capabilities: {} }),
    actions: async (text, line) => {
      send({ method: version ? 'textDocument/didChange' : 'textDocument/didOpen', params: version ? { textDocument: { uri: URI, version: ++version }, contentChanges: [{ text }] } : { textDocument: { uri: URI, languageId: 'json', version: ++version, text } } });
      const reply = await request('textDocument/codeAction', { textDocument: { uri: URI }, range: { start: { line, character: 0 }, end: { line, character: 0 } }, context: { diagnostics: [] } });
      return reply.result.filter((a) => SPLITS.test(a.title));
    },
    kill: () => child.kill(),
  };
}

/** `text` with one workspace edit's change to URI applied. */
function apply(text, edit) {
  const [{ range, newText }] = edit.changes[URI];
  const starts = [0];
  for (const m of text.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = (p) => starts[p.line] + p.character;
  return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
}

const t = (value, extra = {}) => ({ type: 'text', value, ...extra });
const docOf = (...blocks) => ['{', '  "blocks": [', blocks.map((b) => `    ${JSON.stringify(b)}`).join(',\n'), '  ]', '}'].join('\n');
const sentence = (i, n) => `${Array.from({ length: n }, (_, j) => `s${i}w${j}`).join(' ')}.`;
const words = (nodes) => nodes.map((n) => n.value ?? words(n.children)).join('');
const head = { type: 'heading', level: 1, id: 'top', content: [t('Notes')] };

test('the quick fix splits a 200-word, eight-sentence paragraph after sentence 4 into two valid paragraphs, the bold run across the cut bold in both', async () => {
  const lsp = client();
  try {
    await lsp.init();
    const all = Array.from({ length: 8 }, (_, i) => sentence(i + 1, 25)).join(' ');
    const [from, to] = [all.indexOf('s4w20'), all.indexOf(' s5w2')];
    const content = [t(all.slice(0, from)), { type: 'strong', children: [t(all.slice(from, to))] }, t(all.slice(to))];
    const text = docOf(head, { type: 'paragraph', id: 'long', content });
    const actions = await lsp.actions(text, 3);
    assert.deepEqual(actions.map((a) => a.title), ['Split at sentence 4']);
    assert.equal(actions[0].kind, 'quickfix');
    const after = JSON.parse(apply(text, actions[0].edit));
    assert.ok(validate(after).ok);
    const [, one, two] = after.blocks;
    assert.equal(after.blocks.length, 3);
    assert.deepEqual([one.type, one.id, two.type, two.id], ['paragraph', 'long', 'paragraph', 'long-2']);
    const half = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => sentence(a + i, 25)).join(' ');
    assert.equal(words(one.content), half(1, 4));
    assert.equal(words(two.content), half(5, 8));
    assert.deepEqual(one.content.at(-1), { type: 'strong', children: [t(all.slice(from, all.indexOf(' s5w0')))] });
    assert.deepEqual(two.content[0], { type: 'strong', children: [t('s5w0 s5w1')] });
  } finally {
    lsp.kill();
  }
});

test('a long sentence in a paragraph of several gets Start a new paragraph after this sentence, a link across the cut kept on both sides; a one-sentence paragraph gets no split', async () => {
  const lsp = client();
  try {
    await lsp.init();
    const long = sentence(2, 40);
    const content = [t(`Short one here. ${long.slice(0, -'s2w39.'.length)}`), t('s2w39. Then', { marks: [{ type: 'link', href: 'https://example.com/' }] }), t(' a short tail ends.')];
    const text = docOf(head, { type: 'paragraph', id: 'mid', content });
    const actions = await lsp.actions(text, 3);
    assert.deepEqual(actions.map((a) => a.title), ['Start a new paragraph after this sentence']);
    const after = JSON.parse(apply(text, actions[0].edit));
    assert.ok(validate(after).ok);
    const [, one, two] = after.blocks;
    assert.equal(words(one.content), `Short one here. ${long}`);
    assert.equal(words(two.content), 'Then a short tail ends.');
    assert.deepEqual(one.content.at(-1).marks, [{ type: 'link', href: 'https://example.com/' }]);
    assert.deepEqual(two.content[0], t('Then', { marks: [{ type: 'link', href: 'https://example.com/' }] }));
    assert.equal(two.id, 'mid-2');

    const lone = docOf(head, { type: 'paragraph', id: 'one', content: [t(sentence(1, 200))] });
    assert.deepEqual(await lsp.actions(lone, 3), []);
  } finally {
    lsp.kill();
  }
});
