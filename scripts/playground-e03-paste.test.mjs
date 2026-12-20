// E03, Playground's new-document paste paths. Compare each import with a
// literal grid, since even two agreeing readers can lose the same empty cell
// or move a boundary without changing the concatenated text. This exercises
// enter(), not OS clipboard dispatch, mounted editor history or rendering.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enter } from './playground/ways-in.js';

const html = [
  '<table><thead><tr><th>Item</th><th>Cost</th></tr></thead><tbody>',
  '<tr><td><strong>Tent</strong></td><td>120</td></tr>',
  '<tr><td><em>Map</em></td><td></td></tr>',
  '</tbody></table>',
].join('');
const markdown = [
  '| Item | Cost |',
  '| --- | --- |',
  '| **Tent** | 120 |',
  '| *Map* | |',
].join('\n');

const table = {
  type: 'table',
  head: [[{ type: 'text', value: 'Item' }], [{ type: 'text', value: 'Cost' }]],
  rows: [
    [[{ type: 'strong', children: [{ type: 'text', value: 'Tent' }] }], [{ type: 'text', value: '120' }]],
    [[{ type: 'em', children: [{ type: 'text', value: 'Map' }] }], []],
  ],
};

function checkPaste(way, source, ...blocks) {
  const result = enter(way, source, '');
  assert.equal(result.entered, true, result.status);
  assert.equal(result.notes.source, source);
  assert.deepEqual(result.notes.notices, []);
  assert.deepEqual(JSON.parse(result.text), { blocks }, way);
}

test('E03 HTML paste preserves rich cells, the empty cell and a fresh block id', { timeout: 5000 }, () => {
  // A correct first block must not hide a truncated paste.
  checkPaste('html', html + '<p>After the table</p>', { ...table, id: 'pasted-1' },
    { type: 'paragraph', id: 'pasted-2', content: [{ type: 'text', value: 'After the table' }] });
});

test('E03 Markdown paste preserves the same grid and marks without adding an id', { timeout: 5000 }, () => {
  checkPaste('markdown', markdown, table);
});
