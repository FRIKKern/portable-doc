// The playground's Changes tab lists what changed between the doc the editor was opened with and
// the doc it holds now, block by block, as portable-doc diff finds it. changesOf is the pure helper
// the tab draws.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changesOf } from './playground/changes.js';

const OPENED = {
  title: 'Harbour notes',
  lang: 'en',
  blocks: [
    { type: 'heading', id: 'h', level: 1, text: 'Harbour notes' },
    { type: 'paragraph', id: 'p', text: 'The tide turns at noon.' },
    { type: 'paragraph', id: 'q', text: 'Boats leave at one.' },
  ],
};
const BASE = JSON.stringify(OPENED, null, 2);
const edited = (edit) => {
  const doc = structuredClone(OPENED);
  edit(doc);
  return doc;
};

test('one edited heading shows as one changed block', () => {
  const shown = changesOf(BASE, edited((doc) => (doc.blocks[0].text = 'Harbour log')));
  assert.equal(shown.summary, '0 added, 0 removed, 0 moved, 1 changed · 1 word added, 1 removed');
  assert.equal(shown.rows.length, 1);
  const [row] = shown.rows;
  assert.deepEqual([row.kind, row.sign, row.label, row.moved], ['changed', '~', 'heading h', null]);
  assert.deepEqual(row.fields, [
    {
      path: 'text',
      words: [
        { op: '=', text: 'Harbour ' },
        { op: '-', text: 'notes' },
        { op: '+', text: 'log' },
      ],
    },
  ]);
});

test('an unchanged doc says nothing changed', () => {
  assert.deepEqual(changesOf(BASE, structuredClone(OPENED)), { note: 'Nothing changed since this doc was opened.' });
  assert.deepEqual(changesOf(JSON.stringify(OPENED), OPENED), { note: 'Nothing changed since this doc was opened.' }, 'the JSON layout is not a change');
});

test('added, removed and moved blocks and other fields show as diff names them', () => {
  const shown = changesOf(
    BASE,
    edited((doc) => {
      doc.lang = 'nb';
      doc.blocks[0].level = 2;
      doc.blocks = [doc.blocks[2], doc.blocks[0], { type: 'paragraph', text: 'New.' }];
    }),
  );
  assert.equal(shown.summary, '1 added, 1 removed, 1 moved, 1 changed, doc keys changed · 1 word added, 5 removed');
  assert.deepEqual(
    shown.rows.map((row) => [row.sign, row.label, row.moved]),
    [
      ['~', 'doc', null],
      ['>', 'paragraph q', '[2] → [0]'],
      ['-', 'paragraph p', null],
      ['~', 'heading h', null],
      ['+', 'paragraph at [2]', null],
    ],
  );
  assert.deepEqual(shown.rows[0].fields, [{ path: 'lang', from: 'en', to: 'nb' }]);
  assert.deepEqual(shown.rows[3].fields, [{ path: 'level', from: '1', to: '2' }]);
});

test('no base, a base that is not a doc, and an editor without a doc each say so in one line', () => {
  assert.match(changesOf(null, OPENED).note, /^Nothing to compare: this doc was not opened from/);
  assert.match(changesOf('{ not json', OPENED).note, /^Nothing to compare: what this doc was opened from is not a doc/);
  assert.match(changesOf(BASE, undefined).note, /^Nothing to compare: the editor does not hold a doc/);
});

test('long unchanged text keeps only the words next to the change', () => {
  const long = `${'calm water '.repeat(20)}end`;
  const shown = changesOf(JSON.stringify({ blocks: [{ type: 'paragraph', id: 'p', text: long }] }), { blocks: [{ type: 'paragraph', id: 'p', text: `${long} now` }] });
  const [kept] = shown.rows[0].fields[0].words;
  assert.equal(kept.op, '=');
  assert.ok(kept.text.startsWith('…') && kept.text.length <= 31, kept.text);
});
