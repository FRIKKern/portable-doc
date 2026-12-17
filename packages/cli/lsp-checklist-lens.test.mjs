// portable-doc lsp's checklists (lsp-checklist.js), over the stdio server: a lens "N of M done" above each
// checklist, none on a plain list, and Check all, Uncheck all and Check this item, each edit laid out as format writes it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-checklist/release.json';

/** portable-doc lsp as a child: request(method, params) for its reply, open(text), stop() for its exit code and kill(). */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && m.method === undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: 1, text } } }),
    stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited),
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

const item = (text, checked) => `      { "text": "${text}"${checked === undefined ? '' : `, "checked": ${checked}`} }`;
const ROWS = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Release" },',
  '    {',
  '      "type": "list",',
  '      "task": true,',
  '      "items": [',
  `${item('Tag the build', true)},`,
  `${item('Write the notes', true)},`,
  `${item('Run the smoke test', true)},`,
  `${item('Post the news')},`,
  `${item('Close the milestone', false)}`,
  '      ]',
  '    },',
  '    { "type": "list", "items": ["Plain", "List"] }',
  '  ]',
  '}',
];
const DOC = ROWS.join('\n');
const FOURTH = 10;

test('lsp lenses a checklist "3 of 5 done" and offers Check all, Uncheck all and Check this item; a plain list gets neither', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  try {
    await lsp.request('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.open(DOC);

    const lenses = (await lsp.request('textDocument/codeLens', { textDocument: { uri: URI } })).result;
    const done = lenses.filter((l) => / done$/.test(l.command.title));
    assert.deepEqual(done.map((l) => [l.command.title, l.range.start.line]), [['3 of 5 done', 3]], 'one lens, on the checklist\'s line; none on the plain list');

    const actions = async (line) => {
      const reply = await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, range: { start: { line, character: 0 }, end: { line, character: 0 } }, context: { diagnostics: [] } });
      return reply.result.filter((a) => a.kind === 'refactor.rewrite.checklist');
    };
    const valid = (text) => {
      const doc = JSON.parse(text);
      const result = validate(doc);
      assert.ok(result.ok, JSON.stringify(result.errors));
      return doc;
    };
    const pick = (list, title) => list.find((a) => a.title === title) ?? assert.fail(`no ${title} in ${list.map((a) => a.title).join(', ')}`);

    const onFourth = await actions(FOURTH);
    assert.deepEqual(onFourth.map((a) => a.title), ['Check all', 'Uncheck all', 'Check this item']);

    const all = valid(apply(DOC, pick(onFourth, 'Check all').edit)).blocks[1];
    assert.deepEqual(all.items.map((i) => i.checked), [true, true, true, true, true], 'Check all sets all five');
    assert.equal(all.task, true);
    const listText = pick(onFourth, 'Check all').edit.changes[URI][0].newText;
    assert.equal(listText, JSON.stringify(all, null, 2).replace(/\n/g, '\n    '), 'laid out as format writes it, at the list\'s indent');

    const none = valid(apply(DOC, pick(onFourth, 'Uncheck all').edit)).blocks[1];
    assert.deepEqual(none.items.map((i) => i.checked), [false, false, false, false, false]);

    const one = valid(apply(DOC, pick(onFourth, 'Check this item').edit));
    assert.deepEqual(one.blocks[1].items.map((i) => i.checked), [true, true, true, true, false], 'only the fourth is checked');
    assert.deepEqual(one.blocks[1].items[3], { text: 'Post the news', checked: true });
    assert.deepEqual(one.blocks[2], { type: 'list', items: ['Plain', 'List'] }, 'the plain list is untouched');

    assert.deepEqual((await actions(FOURTH - 1)).map((a) => a.title), ['Check all', 'Uncheck all'], 'a checked item gets no Check this item');
    assert.deepEqual(await actions(14), [], 'a plain list gets no checklist actions');
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
  }
});
