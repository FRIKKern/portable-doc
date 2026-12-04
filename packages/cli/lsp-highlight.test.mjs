import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { READ, TEXT, documentHighlights } from './lsp-highlight.js';

const LINES = [
  '{',
  '  "meta": { "tags": ["ops/oncall", "news"] },',
  '  "blocks": [',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "see", "marks": [{ "type": "link", "href": "#setup" }] }] },',
  '    { "type": "heading", "level": 2, "text": "Setup" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "Plug it in[1] and wait[2]." }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "again", "marks": [{ "type": "link", "href": "#setup" }] }, { "type": "text", "value": " and[2]" }] },',
  '    { "type": "paragraph", "id": "limits", "content": [{ "type": "tag", "name": "ops" }, { "type": "code", "value": "[@smith2020, p. 4]" }] },',
  '    { "type": "paragraph", "content": [{ "type": "wikilink", "target": "#Setup" }, { "type": "text", "value": "more", "marks": [{ "type": "link", "href": "#limits" }] }, { "type": "code", "value": "[@smith2020; @lee]" }] },',
  '    { "type": "heading", "level": 2, "text": "Other" },',
  '    { "type": "footnote", "notes": [{ "text": "First." }, { "text": "Second." }] }',
  '  ]',
  '}',
  '',
];
const DOC = LINES.join('\n');
// The position `after` units into the n-th `needle` on `line`.
const at = (line, needle, after = 1, n = 1) => {
  let i = -1;
  for (let k = 0; k < n; k++) i = LINES[line].indexOf(needle, i + 1);
  assert.notEqual(i, -1, `${needle} on line ${line}`);
  return { line, character: i + after };
};
// Each highlight as "line:text kind", sorted, the text being what its range covers.
const shown = (list) =>
  list
    .map(({ range: { start, end }, kind }) => {
      assert.equal(start.line, end.line);
      return `${start.line}:${LINES[start.line].slice(start.character, end.character)} ${kind === TEXT ? 'Text' : kind === READ ? 'Read' : kind}`;
    })
    .sort();

const SETUP = ['3:"#setup" Read', '4:"Setup" Text', '6:"#setup" Read', '8:"#Setup" Read'];

test('on a #setup link: the Setup heading and every link to it, the wikilink too', () => {
  assert.deepEqual(shown(documentHighlights(DOC, at(3, '#setup', 2))), SETUP);
  assert.deepEqual(shown(documentHighlights(DOC, at(6, '#setup', 2))), SETUP);
});

test('on the heading, its text or anywhere in it: the same set', () => {
  assert.deepEqual(shown(documentHighlights(DOC, at(4, 'Setup', 2))), SETUP);
  assert.deepEqual(shown(documentHighlights(DOC, at(4, '"level"', 2))), SETUP);
});

test('on a block id or a link to it: the id and the link', () => {
  const want = ['7:"limits" Text', '8:"#limits" Read'];
  assert.deepEqual(shown(documentHighlights(DOC, at(7, '"limits"', 2))), want);
  assert.deepEqual(shown(documentHighlights(DOC, at(8, '#limits', 2))), want);
});

test('on [2] or note 2: both markers of note 2 and the note', () => {
  const want = ['10:{ "text": "Second." } Text', '5:[2] Read', '6:[2] Read'];
  assert.deepEqual(shown(documentHighlights(DOC, at(5, '[2]', 1))), want);
  assert.deepEqual(shown(documentHighlights(DOC, at(10, 'Second', 1))), want);
  assert.deepEqual(shown(documentHighlights(DOC, at(5, '[1]', 1))), ['10:{ "text": "First." } Text', '5:[1] Read']);
});

test('on a [@key]: every citation of that key, not the other keys', () => {
  const want = ['7:@smith2020 Read', '8:@smith2020 Read'];
  assert.deepEqual(shown(documentHighlights(DOC, at(7, 'smith2020', 2))), want);
  assert.deepEqual(shown(documentHighlights(DOC, at(8, '@smith2020', 0))), want);
  assert.deepEqual(shown(documentHighlights(DOC, at(8, '@lee', 2))), ['8:@lee Read']);
});

test('on a #tag: every use, the part under the cursor in a nested tag', () => {
  const want = ['1:ops Read', '7:ops Read'];
  assert.deepEqual(shown(documentHighlights(DOC, at(7, '"ops"', 2))), want);
  assert.deepEqual(shown(documentHighlights(DOC, at(1, 'ops/', 1))), want);
  assert.deepEqual(shown(documentHighlights(DOC, at(1, 'news', 1))), ['1:news Read']);
});

test('on plain text, a key or bad JSON: nothing', () => {
  assert.deepEqual(documentHighlights(DOC, at(5, 'Plug', 1)), []);
  assert.deepEqual(documentHighlights(DOC, at(0, '{', 0)), []);
  assert.deepEqual(documentHighlights(DOC, at(3, '"type"', 2)), []);
  assert.deepEqual(documentHighlights('{ "blocks": [', { line: 0, character: 3 }), []);
});

test('a 5,000-block doc answers within the budget', (t) => {
  const blocks = [];
  for (let i = 0; i < 1250; i++) {
    blocks.push(
      { type: 'heading', level: 2, text: `Part ${i}` },
      { type: 'paragraph', content: [{ type: 'text', value: 'to setup', marks: [{ type: 'link', href: '#setup' }] }] },
      { type: 'paragraph', content: [{ type: 'text', value: `note[${(i % 3) + 1}]` }, { type: 'tag', name: 'ops' }] },
      { type: 'paragraph', content: [{ type: 'code', value: '[@smith2020]' }] },
    );
  }
  blocks.push({ type: 'heading', level: 2, text: 'Setup' }, { type: 'footnote', notes: [{ text: 'a' }, { text: 'b' }, { text: 'c' }] });
  const rows = blocks.map((b) => JSON.stringify(b));
  const text = `{"blocks": [\n${rows.join(',\n')}\n]}\n`;
  const on = (row, needle, after) => ({ line: row + 1, character: rows[row].indexOf(needle) + after });
  const started = process.cpuUsage();
  const found = [
    documentHighlights(text, on(1, '#setup', 2)),
    documentHighlights(text, on(2, '[1]', 1)),
    documentHighlights(text, on(2, '"ops"', 2)),
    documentHighlights(text, on(3, 'smith', 1)),
    documentHighlights(text, on(5000, 'Setup', 1)),
  ];
  const { user, system } = process.cpuUsage(started);
  t.diagnostic(`5 calls on 5,000 blocks: ${Math.round((user + system) / 1000)} ms of CPU`);
  withinBudget(1000, user + system, '5 calls on 5,000 blocks');
  assert.deepEqual(
    found.map((f) => f.length),
    [1251, 418, 1250, 1250, 1251],
  );
});
