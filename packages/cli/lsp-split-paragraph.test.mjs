// portable-doc lsp's split quick fixes (lsp-split-paragraph.js), over the stdio server: a long paragraph
// splits at the sentence boundary nearest its middle into two valid paragraphs, the first keeping the id
// and a mark across the cut carried into both; a long sentence starts a new paragraph after it; a
// paragraph of one sentence gets no split.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-split/notes.json';

/** portable-doc lsp as a child: request(method, params) for its reply, open(text), and stop() for its exit code. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: 1, text } } }),
    stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited),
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

/** The split actions the server offers on the whole of `text`. */
async function splits(text) {
  const c = client();
  await c.request('initialize', { capabilities: {} });
  c.open(text);
  const { result } = await c.request('textDocument/codeAction', { textDocument: { uri: URI }, range: { start: { line: 0, character: 0 }, end: { line: text.split('\n').length, character: 0 } }, context: { diagnostics: [], only: ['quickfix'] } });
  assert.equal(await c.stop(), 0);
  return result.filter((a) => /^(Split at sentence|Start a new paragraph)/.test(a.title));
}

// Sentence i of n words: "s<i>w0 s<i>w1 … s<i>w<n-1>."
const sentence = (i, n = 25) => `${Array.from({ length: n }, (_, k) => `s${i}w${k}`).join(' ')}.`;
const docOf = (paragraph) => `${JSON.stringify({ blocks: [{ type: 'heading', level: 1, content: [{ type: 'text', value: 'Notes' }] }, paragraph] }, null, 2)}\n`;
const marked = (nodes, type) => nodes.some((n) => n.type === type || (Array.isArray(n.children) && marked(n.children, type)));

test('a 200-word paragraph of eight sentences splits after sentence 4, the bold run across the cut bold in both halves', { timeout: LSP_TIMEOUT_MS }, async () => {
  const words = sentence(4).split(' ');
  const s5 = sentence(5).split(' ');
  const content = [
    { type: 'text', value: `${[1, 2, 3].map((i) => sentence(i)).join(' ')} ${words.slice(0, 20).join(' ')} ` },
    { type: 'strong', children: [{ type: 'text', value: `${words.slice(20).join(' ')} ${s5.slice(0, 5).join(' ')}` }] },
    { type: 'text', value: ` ${s5.slice(5).join(' ')} ${[6, 7, 8].map((i) => sentence(i)).join(' ')}` },
  ];
  const text = docOf({ type: 'paragraph', id: 'long', content });
  const actions = await splits(text);
  assert.deepEqual(actions.map((a) => a.title), ['Split at sentence 4: a new paragraph after it']);
  const doc = JSON.parse(apply(text, actions[0].edit));
  assert.ok(validate(doc).ok);
  const [, one, two] = doc.blocks;
  assert.equal(doc.blocks.length, 3);
  assert.deepEqual([one.type, one.id, two.type, two.id], ['paragraph', 'long', 'paragraph', 'long-2']);
  assert.equal(toPlainText([one]).trim(), [1, 2, 3, 4].map((i) => sentence(i)).join(' '));
  assert.equal(toPlainText([two]).trim(), [5, 6, 7, 8].map((i) => sentence(i)).join(' '));
  assert.ok(marked(one.content, 'strong') && marked(two.content, 'strong'));
  assert.deepEqual(one.content.at(-1), { type: 'strong', children: [{ type: 'text', value: words.slice(20).join(' ') }] });
  assert.deepEqual(two.content[0], { type: 'strong', children: [{ type: 'text', value: s5.slice(0, 5).join(' ') }] });
});

test('a long sentence in a paragraph of three starts a new paragraph after it', { timeout: LSP_TIMEOUT_MS }, async () => {
  const text = docOf({ type: 'paragraph', content: [{ type: 'text', value: [sentence(1, 10), sentence(2, 40), sentence(3, 10)].join(' ') }] });
  const actions = await splits(text);
  assert.deepEqual(actions.map((a) => a.title), ['Start a new paragraph after this sentence']);
  const doc = JSON.parse(apply(text, actions[0].edit));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.slice(1).map((b) => toPlainText([b]).trim()), [`${sentence(1, 10)} ${sentence(2, 40)}`, sentence(3, 10)]);
  assert.ok(doc.blocks.slice(1).every((b) => !Object.hasOwn(b, 'id')));
});

test('a paragraph of one long sentence gets no split', { timeout: LSP_TIMEOUT_MS }, async () => {
  const text = docOf({ type: 'paragraph', id: 'one', content: [{ type: 'text', value: sentence(1, 160) }] });
  assert.deepEqual(await splits(text), []);
});
