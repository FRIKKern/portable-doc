// The Render preview's Move item handles (scripts/playground/reorder.js): a list item moves with its
// nested items, a table body row moves by Space, ArrowDown, Space, Escape cancels, a head row gets no
// handle, each item keeps its JSON text and id, and the edit taken back gives the doc as it was.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { bodyRows, keyMove, moveInList, wireReorder } from './playground/reorder.js';
import { actionOf } from './playground/shortcuts.js';

const DOC = {
  blocks: [
    { type: 'list', id: 'steps', items: ['a', { id: 'item-b', content: [{ type: 'text', value: 'b', marks: ['strong'] }], children: [{ type: 'list', id: 'sub', items: ['b1', 'b2'] }] }, 'c'] },
    { type: 'table', id: 'prices', rows: [{ header: true, cells: ['Name', 'Price'] }, ['tea', 3], { id: 'row-cake', cells: ['cake', 5] }, ['jam', 2]] },
    { type: 'table', id: 'merged', rows: [['x', 'y'], ['z', 'w']], spans: [{ row: 0, col: 0, cols: 2 }] },
  ],
};
const TEXT = JSON.stringify(DOC, null, 2);
// The preview as the render draws it, each top-level block marked with its index.
const HTML = '<ul data-pg-block="0"><li><span>a</span></li><li><span><strong>b</strong></span><ul><li><span>b1</span></li><li><span>b2</span></li></ul></li><li><span>c</span></li></ul>'
  + '<table role="presentation" class="bp-table" data-pg-block="1"><thead><tr><th>Name</th><th>Price</th></tr></thead><tbody><tr><td>tea</td><td>3</td></tr><tr><td>cake</td><td>5</td></tr><tr><td>jam</td><td>2</td></tr></tbody></table>'
  + '<table role="presentation" class="bp-table" data-pg-block="2"><tbody><tr><td colspan="2">x</td></tr><tr><td>z</td><td>w</td></tr></tbody></table>';
const key = (k) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false });

test('moving the second item of a nested list to the end carries its children, its id and marks, byte for byte', () => {
  const moved = moveInList(TEXT, '/blocks/0/items', 1, 2);
  const items = JSON.parse(moved.text).blocks[0].items;
  assert.deepEqual(items, ['a', 'c', DOC.blocks[0].items[1]]);
  assert.equal(moved.path, '/blocks/0/items/2');
  assert.ok(moved.text.includes(JSON.stringify(DOC.blocks[0].items[1], null, 2).replace(/\n/g, '\n        ')), 'the item keeps its own text');
  assert.equal(moved.text, TEXT.slice(0, moved.start) + moved.replacement + TEXT.slice(moved.end), 'one edit');
  assert.equal(moveInList(moved.text, '/blocks/0/items', 2, 1).text, TEXT, 'moving it back gives the doc as it was');
  assert.match(moveInList(TEXT, '/blocks/0/items', 1, 9).error, /no longer there/);
});

test('Space, ArrowDown, Space on a row handle moves the row down one; Escape cancels', () => {
  const spot = { index: 1, first: 1, end: 4 };
  let step = keyMove(null, actionOf('move', key(' ')), spot);
  assert.match(step.say, /Picked up item 1 of 3/);
  step = keyMove(step.held, actionOf('move', key('ArrowDown')), spot);
  assert.equal(step.say, 'Item at 2 of 3.');
  step = keyMove(step.held, actionOf('move', key(' ')), spot);
  assert.deepEqual(step.move, { from: 1, to: 2 });
  assert.equal(step.held, null);
  step = keyMove(keyMove(null, 'grab', spot).held, 'down', spot);
  step = keyMove(step.held, actionOf('move', key('Escape')), spot);
  assert.equal(step.move, undefined);
  assert.equal(step.held, null);
  assert.match(step.say, /cancelled/);
  assert.match(keyMove({ from: 1, at: 1 }, 'up', spot).say, /already first/, 'the head row is no place to go');
  const rows = JSON.parse(moveInList(TEXT, '/blocks/1/rows', 1, 2).text).blocks[1].rows;
  assert.deepEqual(rows, [DOC.blocks[1].rows[0], DOC.blocks[1].rows[2], ['tea', 3], ['jam', 2]], 'the row id is kept');
});

test('a head row, and the rows of a table with spans, get no handle', () => {
  assert.deepEqual(bodyRows(DOC.blocks[1]), { first: 1, end: 4 });
  assert.equal(bodyRows(DOC.blocks[2]), null);
  assert.deepEqual(bodyRows({ type: 'table', head: ['A'], rows: [{ header: true, cells: ['x'] }] }), { first: 0, end: 1 });
});

test('the preview gets named handles; keys on a handle move through onMove, and taking the handles off leaves the render as it was', () => {
  const { window } = new JSDOM(`<div id="panel">${HTML}</div>`);
  const panel = window.document.getElementById('panel');
  const calls = [];
  const said = [];
  const off = wireReorder(panel, DOC, { onMove: (...args) => calls.push(args) && null, say: (words) => said.push(words) });
  const handles = [...panel.querySelectorAll('button.pg-move')];
  assert.deepEqual(handles.map((b) => `${b.dataset.pgList}/${b.dataset.pgIndex}`), ['/blocks/0/items/0', '/blocks/0/items/1', '/blocks/0/items/1/children/0/items/0', '/blocks/0/items/1/children/0/items/1', '/blocks/0/items/2', '/blocks/1/rows/1', '/blocks/1/rows/2', '/blocks/1/rows/3']);
  assert.ok(handles.every((b) => b.getAttribute('aria-label') === 'Move item' && b.getAttribute('aria-roledescription') === 'drag handle'));
  assert.equal(panel.querySelector('thead .pg-move'), null, 'no handle on the head row');
  const tea = handles[5];
  for (const k of [' ', 'ArrowDown', ' ']) tea.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  assert.deepEqual(calls, [['/blocks/1/rows', 1, 2]]);
  assert.equal(said.at(-1), 'Moved item to 2 of 3.');
  off();
  assert.equal(panel.innerHTML, HTML);
});
