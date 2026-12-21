// portable-doc lsp's block refactors (lsp-convert.js), over the stdio server: each edit gives the block
// shape the apply_ops ops write, keeps the block id, is laid out as format writes it and validates.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-convert/notes.json';

/** portable-doc lsp as a child: request(method, params) for its reply, open(text), change(text), and stop() for its exit code. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  let version = 1;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version, text } } }),
    change: (text) => send({ method: 'textDocument/didChange', params: { textDocument: { uri: URI, version: ++version }, contentChanges: [{ text }] } }),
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

const words = [{ type: 'text', value: 'Bring rope.\n' }, { type: 'strong', children: [{ type: 'text', value: 'Bring fuel.\nPay' }] }, { type: 'text', value: ' the fee.' }];
const list = { type: 'list', id: 'kit', ordered: false, items: [[{ type: 'text', value: 'Rope' }], [{ type: 'text', value: 'Fuel' }]] };
const ROWS = [
  '{',
  '  "blocks": [',
  `    ${JSON.stringify({ type: 'paragraph', id: 'before', content: words })},`,
  `    ${JSON.stringify(list)},`,
  '    {',
  '      "type": "callout",',
  '      "id": "tide",',
  '      "tone": "warning",',
  '      "content": [{ "type": "text", "value": "Mind the tide." }],',
  '      "slots": { "body": [',
  '        { "type": "paragraph", "id": "low", "content": [{ "type": "text", "value": "Low water at noon." }] }',
  '      ] }',
  '    }',
  '  ]',
  '}',
];
const DOC = ROWS.join('\n');

test('lsp offers Make callout, Split into list, Make checklist, Make plain list and Unwrap callout on the block under the cursor, each edit valid and keeping the id', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  await lsp.request('initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.open(DOC);
  const actions = async (line, only) => {
    const reply = await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: { start: { line, character: 0 }, end: { line, character: 0 } }, context: { diagnostics: [], ...(only ? { only } : {}) } });
    return reply.result.filter((a) => a.kind === 'refactor.rewrite');
  };
  const pick = (list, title) => list.find((a) => a.title === title) ?? assert.fail(`no ${title} in ${list.map((a) => a.title).join(', ')}`);
  const valid = (text) => {
    const result = validate(JSON.parse(text));
    assert.ok(result.ok, JSON.stringify(result.errors));
    return JSON.parse(text);
  };

  const onParagraph = await actions(2);
  assert.deepEqual(onParagraph.map((a) => a.title), ['Make callout', 'Split into list']);
  const made = pick(onParagraph, 'Make callout');
  const callout = { type: 'callout', id: 'before', tone: 'info', content: words };
  assert.deepEqual(valid(apply(DOC, made.edit)).blocks[0], callout);
  assert.equal(made.edit.changes[URI][0].newText, JSON.stringify(callout, null, 2).replace(/\n/g, '\n    '), 'laid out as format writes it, at the block\'s indent');

  const split = valid(apply(DOC, pick(onParagraph, 'Split into list').edit)).blocks[0];
  assert.deepEqual(split, {
    type: 'list',
    id: 'before',
    ordered: false,
    items: [[{ type: 'text', value: 'Bring rope.' }], [{ type: 'strong', children: [{ type: 'text', value: 'Bring fuel.' }] }], [{ type: 'strong', children: [{ type: 'text', value: 'Pay' }] }, { type: 'text', value: ' the fee.' }]],
  });

  const onList = await actions(3);
  assert.deepEqual(onList.map((a) => a.title), ['Make checklist']);
  const checked = apply(DOC, onList[0].edit);
  assert.deepEqual(valid(checked).blocks[1], { ...list, task: true, items: [{ content: list.items[0], checked: false }, { content: list.items[1], checked: false }] });
  lsp.change(checked);
  const back = await actions(3);
  assert.deepEqual(back.map((a) => a.title), ['Make plain list']);
  assert.deepEqual(valid(apply(checked, back[0].edit)).blocks[1], list, 'the plain list is the one it started as');
  lsp.change(DOC);

  const inBody = await actions(10);
  assert.deepEqual(inBody.map((a) => a.title), ['Make callout'], 'the innermost block: the body paragraph, one line, so no Split into list');
  assert.deepEqual(valid(apply(DOC, inBody[0].edit)).blocks[2].slots.body[0].id, 'low');

  const onCallout = await actions(5);
  assert.deepEqual(onCallout.map((a) => a.title), ['Unwrap callout']);
  const unwrapped = valid(apply(DOC, onCallout[0].edit));
  assert.deepEqual(unwrapped.blocks.slice(2), [
    { type: 'paragraph', id: 'tide', content: [{ type: 'text', value: 'Mind the tide.' }] },
    { type: 'paragraph', id: 'low', content: [{ type: 'text', value: 'Low water at noon.' }] },
  ]);

  assert.deepEqual(await actions(2, ['quickfix']), [], 'not a quickfix');
  assert.equal((await actions(2, ['refactor'])).length, 2);
  assert.deepEqual(await actions(0), [], 'no block under the cursor');
  assert.equal(await lsp.stop(), 0);
});
