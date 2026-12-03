// The playground's Go to palette: the list of headings, block ids and problems built from the rows the
// page already has, filtered by words in any order, folded as Find folds them, and the path Enter selects.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headingsOf } from './playground/outline.js';
import { treeOf } from './playground/tree.js';
import { filterEntries, filtersLive, gotoEntries, MAX_ENTRIES, pathOf, stepIndex } from './playground/goto.js';
import { actionOf, comboOf } from './playground/shortcuts.js';

const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Instalación' },
    { type: 'paragraph', id: 'install-steps', text: 'Run the installer.' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'heading', level: 2, text: 'Usage', id: 'use' },
    { type: 'paragraph', id: 'notes', text: 'More.' },
  ],
};
// One Check-tab row, as checkTabOf gives them.
const rows = [{ check: 'lint', rule: 'empty-link', path: '/blocks/4', message: 'A link has no address', part: 2, section: 'Usage' }];
const entriesOf = (d = doc) => gotoEntries({ outline: headingsOf(d), tree: treeOf(d), rows }).list;

test('three headings, two ids and a lint problem are listed with their kinds, levels and anchors', () => {
  const list = entriesOf();
  assert.deepEqual(
    list.map(({ kind, label, detail, path }) => [kind, label, detail, path]),
    [
      ['heading', 'Instalación', 'h1 #instalación', '/blocks/0'],
      ['heading', 'Install', 'h2 #install', '/blocks/2'],
      ['heading', 'Usage', 'h2 #use', '/blocks/3'],
      ['id', '#install-steps', 'paragraph', '/blocks/1'],
      ['id', '#use', 'heading', '/blocks/3'],
      ['id', '#notes', 'paragraph', '/blocks/4'],
      ['problem', 'A link has no address', 'lint empty-link', '/blocks/4'],
    ],
  );
});

test('"inst" keeps the Install heading and the install id; words match in any order', () => {
  const list = entriesOf();
  assert.deepEqual(filterEntries(list, 'inst').map((e) => e.label), ['Instalación', 'Install', '#install-steps']);
  assert.deepEqual(filterEntries(list, 'steps INST').map((e) => e.label), ['#install-steps']);
  assert.deepEqual(filterEntries(list, 'problem link').map((e) => e.kind), ['problem']);
  assert.equal(filterEntries(list, '   ').length, list.length, 'blank keeps every entry');
  assert.deepEqual(filterEntries(list, 'nowhere'), []);
});

test('"Instalacion" matches "Instalación", and the accent typed matches too', () => {
  const list = entriesOf();
  assert.deepEqual(filterEntries(list, 'Instalacion').map((e) => e.label), ['Instalación']);
  assert.deepEqual(filterEntries(list, 'INSTALACIÓN').map((e) => e.label), ['Instalación']);
});

test('Enter on an entry returns its block path; Up and Down wrap round', () => {
  const shown = filterEntries(entriesOf(), 'inst');
  assert.equal(pathOf(shown, 2), '/blocks/1');
  assert.equal(pathOf(shown, 0), '/blocks/0');
  assert.equal(pathOf([], 0), null);
  assert.equal(stepIndex(0, -1, 3), 2);
  assert.equal(stepIndex(2, 1, 3), 0);
  assert.equal(stepIndex(0, 1, 0), 0);
  const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
  assert.equal(actionOf('goto', key('Enter')), 'pick');
  assert.equal(actionOf('goto', key('Escape')), 'close');
  assert.equal(actionOf('everywhere', key('p', { ctrlKey: true })), 'goto');
  assert.equal(actionOf('everywhere', key('p', { metaKey: true }), true), 'goto');
  assert.equal(comboOf(key('p', { metaKey: true })), null, 'Cmd+P is not Go to off a Mac');
});

test(`at most ${MAX_ENTRIES} entries are listed and the rest counted; a doc past the editor's cap filters on Enter`, () => {
  const blocks = Array.from({ length: 1500 }, (_, i) => ({ type: 'heading', level: 2, text: `Part ${i}`, id: `p${i}` }));
  const big = { blocks };
  const { list, more } = gotoEntries({ outline: headingsOf(big), tree: treeOf(big, Infinity), rows: [] });
  assert.deepEqual([list.length, more], [MAX_ENTRIES, 1000]);
  assert.equal(filtersLive(doc), true);
  assert.equal(filtersLive(undefined), true);
  assert.equal(filtersLive({ blocks: [{ type: 'paragraph', text: 'x'.repeat(2_100_000) }] }), false);
});
