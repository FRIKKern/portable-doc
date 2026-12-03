// portable-doc lsp's split quick fixes (lsp-split-paragraph.js), over the stdio server: a long-paragraph
// warning offers a split at the sentence boundary nearest the middle, a long-sentence warning a new
// paragraph after that sentence; both give two valid paragraphs, marks across the cut kept in each half.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-split/long.json';

/** portable-doc lsp as a child: open(text) for the diagnostics it then publishes, request(method, params) for its reply, stop() for its exit code. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let published = () => {};
  let id = 0;
  child.stdout.on('data', framer((m) => (m.id !== undefined ? replies.get(m.id)?.(m) : m.method === 'textDocument/publishDiagnostics' && m.params.uri === URI && published(m.params.diagnostics))));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    open: (text) => new Promise((resolve) => ((published = resolve), send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: 1, text } } }))),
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

const words = (value) => ({ type: 'text', value });
const bold = (value) => ({ type: 'strong', children: [words(value)] });
/** Sentence `i` of `n` words, the last ending in a full stop. */
const sentence = (i, n = 25) => `${['Part', ...Array.from({ length: n - 2 }, (_, j) => `w${i}x${j}`), 'done'].join(' ')}.`;
const docOf = (...blocks) => `${JSON.stringify({ blocks: [{ type: 'heading', level: 1, content: [words('Notes')] }, ...blocks] }, null, 2)}\n`;
const textOf = (nodes) => nodes.map((n) => n.value ?? textOf(n.children)).join('');

const fixesFor = async (lsp, text, code) => {
  const said = (await lsp.open(text)).filter((d) => d.code === code);
  assert.ok(said.length, `lint warns ${code}`);
  const reply = await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: said[0].range, context: { diagnostics: said, only: ['quickfix'] } });
  return reply.result;
};

test('a 200-word, eight-sentence paragraph splits after sentence 4: the first half keeps the id, a bold run across the cut is bold in both', async () => {
  const s = Array.from({ length: 8 }, (_, i) => sentence(i + 1));
  // Sentence 4's last two words and sentence 5's first two are one bold run.
  const [head4, tail4] = [s[3].split(' ').slice(0, -2).join(' '), s[3].split(' ').slice(-2).join(' ')];
  const [head5, tail5] = [s[4].split(' ').slice(0, 2).join(' '), s[4].split(' ').slice(2).join(' ')];
  const content = [words(`${s.slice(0, 3).join(' ')} ${head4} `), bold(`${tail4} ${head5}`), words(` ${tail5} ${s.slice(5).join(' ')}`)];
  const text = docOf({ type: 'paragraph', id: 'long', content });
  const lsp = client();
  const fixes = await fixesFor(lsp, text, 'long-paragraph');
  const fix = fixes.find((a) => a.title === 'Split after sentence 4 of 8');
  assert.ok(fix, `offered: ${fixes.map((a) => a.title)}`);
  assert.equal(fix.kind, 'quickfix');
  const doc = JSON.parse(apply(text, fix.edit));
  assert.ok(validate(doc).ok, 'the split doc validates');
  const [, first, second] = doc.blocks;
  assert.equal(doc.blocks.length, 3);
  assert.deepEqual([first.type, first.id, second.type, second.id], ['paragraph', 'long', 'paragraph', 'long-2']);
  assert.equal(textOf(first.content), s.slice(0, 4).join(' '));
  assert.equal(textOf(second.content), s.slice(4).join(' '));
  assert.deepEqual(first.content.at(-1), bold(tail4), 'the bold run ends the first half');
  assert.deepEqual(second.content[0], bold(head5), 'and starts the second');
  assert.equal(await lsp.stop(), 0);
});

test('a long sentence in a paragraph of several starts a new paragraph after it; a one-sentence paragraph gets no split', async () => {
  const lsp = client();
  const two = docOf({ type: 'paragraph', id: 'p', content: [words(`${sentence(1, 40)} ${sentence(2, 10)}`)] });
  const fix = (await fixesFor(lsp, two, 'long-sentence')).find((a) => a.title === 'Start a new paragraph after this sentence');
  assert.ok(fix, 'the long first sentence offers a new paragraph after it');
  const doc = JSON.parse(apply(two, fix.edit));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.slice(1).map((b) => [b.id, textOf(b.content)]), [['p', sentence(1, 40)], ['p-2', sentence(2, 10)]]);
  assert.equal(await lsp.stop(), 0);

  const again = client();
  const one = docOf({ type: 'paragraph', id: 'one', content: [words(sentence(1, 200))] });
  const said = (await again.open(one)).filter((d) => d.code === 'long-paragraph' || d.code === 'long-sentence');
  assert.equal(said.length, 2, 'both rules warn on it');
  const reply = await again.request('textDocument/codeAction', { textDocument: { uri: URI }, range: said[0].range, context: { diagnostics: said, only: ['quickfix'] } });
  assert.deepEqual(reply.result.filter((a) => /^Split|^Start a new paragraph/.test(a.title)), []);
  assert.equal(await again.stop(), 0);
});
