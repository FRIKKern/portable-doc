// portable-doc lsp's split quick fixes (lsp-split-paragraph.js), over the stdio server: a long paragraph
// splits at the sentence boundary nearest its middle into two valid paragraphs, the first keeping the id,
// with a mark across the cut in both halves; a long sentence starts a new paragraph; one sentence gets none.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-split/notes.json';

/** portable-doc lsp as a child: request(method, params) for its reply, open(text), and stop() for its exit code. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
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

const text = (value) => ({ type: 'text', value });
// Eight sentences of 25 words each: 200 words, over long-paragraph's 150, no sentence over long-sentence's 35.
const sentence = (n) => `Step ${n} ${Array(22).fill('rope').join(' ')} tied.`;
const before = `${[1, 2, 3].map(sentence).join(' ')} Step 4 rope rope`;
const bold = `${sentence(4).slice('Step 4 rope rope'.length)} Step 5 rope`;
const after = `${sentence(5).slice('Step 5 rope'.length)} ${[6, 7, 8].map(sentence).join(' ')}`;
const LONG = { type: 'paragraph', id: 'walk', content: [text(before), { type: 'strong', children: [text(bold)] }, text(after)] };
// One sentence of 160 words: long-paragraph and long-sentence both flag it, and there is no boundary to cut at.
const ONE = { type: 'paragraph', id: 'one', content: [text(`${Array(159).fill('rope').join(' ')} end.`)] };
// A 40-word sentence and then a short one, under long-paragraph's 150.
const RUN = { type: 'paragraph', id: 'run', content: [text(`${Array(39).fill('rope').join(' ')} end. Then rest.`)] };
const DOC = ['{', '  "blocks": [', `    ${JSON.stringify(LONG)},`, `    ${JSON.stringify(ONE)},`, `    ${JSON.stringify(RUN)}`, '  ]', '}'].join('\n');

test('lsp splits a long paragraph after the sentence nearest its middle, a long sentence into a new paragraph, and leaves one sentence alone', async () => {
  const lsp = client();
  try {
    await lsp.request('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.open(DOC);
    const actions = async (line) => {
      const reply = await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: { start: { line, character: 0 }, end: { line, character: 0 } }, context: { diagnostics: [], only: ['quickfix'] } });
      return reply.result.filter((a) => a.kind === 'quickfix.split');
    };
    const valid = (out) => {
      const result = validate(JSON.parse(out));
      assert.ok(result.ok, JSON.stringify(result.errors));
      return JSON.parse(out).blocks;
    };

    const onLong = await actions(2);
    assert.deepEqual(onLong.map((a) => a.title), ['Split after sentence 4']);
    const split = valid(apply(DOC, onLong[0].edit));
    assert.equal(split.length, 4);
    assert.deepEqual(split[0], { type: 'paragraph', id: 'walk', content: [text(before), { type: 'strong', children: [text(bold.slice(0, -' Step 5 rope'.length))] }] });
    assert.deepEqual(split[1], { type: 'paragraph', id: 'walk-2', content: [{ type: 'strong', children: [text('Step 5 rope')] }, text(after)] });
    assert.deepEqual(split.slice(2), [ONE, RUN]);

    assert.deepEqual(await actions(3), []);

    const onRun = await actions(4);
    assert.deepEqual(onRun.map((a) => a.title), ['Start a new paragraph after this sentence']);
    const started = valid(apply(DOC, onRun[0].edit));
    assert.deepEqual(started.slice(2), [{ ...RUN, content: [text(`${Array(39).fill('rope').join(' ')} end.`)] }, { type: 'paragraph', id: 'run-2', content: [text('Then rest.')] }]);
  } finally {
    assert.equal(await lsp.stop(), 0);
  }
});
