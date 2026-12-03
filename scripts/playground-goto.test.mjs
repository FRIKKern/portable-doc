// The playground's Go to palette lists every heading, block id and problem from what the panes
// already list, filters them by words in any order, folded as find folds them, and hands Enter's
// entry's block path to the jump the Outline and Lint panes use.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterGoto, gotoEntries, gotoKey, isGotoKey, MAX_ENTRIES } from './playground/goto.js';
import { headingsOf } from './playground/outline.js';
import { lintOf } from './playground/lint.js';
import { treeOf } from './playground/tree.js';

const DOC = {
  blocks: [
    { type: 'heading', level: 1, text: 'Guide' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', id: 'install-steps', text: 'Run the setup.' },
    { type: 'heading', level: 3, text: 'Instalación' },
    { type: 'image', id: 'diagram', src: 'https://example.com/a.png' },
  ],
};

const entriesOf = (doc, checks = []) => gotoEntries({ outline: headingsOf(doc), blocks: treeOf(doc).rows, checks, problems: lintOf(doc).list });
const brief = (list) => list.map(({ kind, label, path }) => [kind, label, path]);

test('the palette lists the headings, block ids and the lint problem, each with its kind', () => {
  const entries = entriesOf(DOC);
  assert.deepEqual(brief(entries), [
    ['heading', 'Guide', '/blocks/0'],
    ['heading', 'Install', '/blocks/1'],
    ['heading', 'Instalación', '/blocks/3'],
    ['id', '#install-steps', '/blocks/2'],
    ['id', '#diagram', '/blocks/4'],
    ['lint', 'the image has no alt text; say what it shows in alt', '/blocks/4'],
  ]);
  assert.equal(entries[1].detail, 'H2 #install');
  assert.equal(entries[2].detail, 'H3 #instalación');
  assert.equal(entries[5].detail, 'image-alt /blocks/4');
});

test('Check errors join the list, the doc itself named when the path is empty', () => {
  const entries = entriesOf(DOC, [{ path: '/blocks/4', text: 'src must be a string' }, { path: '', text: 'the doc needs blocks' }]);
  assert.deepEqual(brief(entries.filter((e) => e.kind === 'check')), [
    ['check', 'src must be a string', '/blocks/4'],
    ['check', 'the doc needs blocks', ''],
  ]);
  assert.equal(entries.find((e) => e.label === 'the doc needs blocks').detail, '(the doc)');
});

test('"inst" keeps the Install headings and the install id; words match in any order', () => {
  const entries = entriesOf(DOC);
  assert.deepEqual(brief(filterGoto(entries, 'inst')), [
    ['heading', 'Install', '/blocks/1'],
    ['heading', 'Instalación', '/blocks/3'],
    ['id', '#install-steps', '/blocks/2'],
  ]);
  assert.deepEqual(brief(filterGoto(entries, 'STEPS  install')), [['id', '#install-steps', '/blocks/2']]);
  assert.deepEqual(brief(filterGoto(entries, 'alt image')), [['lint', 'the image has no alt text; say what it shows in alt', '/blocks/4']]);
  assert.equal(filterGoto(entries, '  ').length, entries.length, 'a blank query keeps every entry');
  assert.deepEqual(filterGoto(entries, 'harbour'), []);
});

test('"Instalacion" matches "Instalación", accents and case folded as find folds them', () => {
  const entries = entriesOf(DOC);
  assert.deepEqual(brief(filterGoto(entries, 'Instalacion')), [['heading', 'Instalación', '/blocks/3']]);
  assert.deepEqual(brief(filterGoto(entries, 'INSTALACIÓN')), [['heading', 'Instalación', '/blocks/3']]);
});

test('Up and Down move and wrap, Enter returns the entry\'s block path, Escape closes', () => {
  const list = filterGoto(entriesOf(DOC), 'inst');
  assert.deepEqual(gotoKey('ArrowDown', 0, list), { index: 1 });
  assert.deepEqual(gotoKey('ArrowDown', 2, list), { index: 0 });
  assert.deepEqual(gotoKey('ArrowUp', 0, list), { index: 2 });
  assert.deepEqual(gotoKey('Enter', 2, list), { path: '/blocks/2' });
  assert.deepEqual(gotoKey('Escape', 0, list), { close: true });
  assert.equal(gotoKey('Enter', 0, []), null, 'Enter on an empty list does nothing');
  assert.equal(gotoKey('a', 0, list), null);
});

test('the list stops at MAX_ENTRIES', () => {
  const outline = Array.from({ length: MAX_ENTRIES + 500 }, (_, i) => ({ level: 2, text: `Part ${i}`, path: `/blocks/${i}`, id: null }));
  assert.equal(gotoEntries({ outline }).length, MAX_ENTRIES);
});

test('Ctrl+P opens it, Cmd+P on a Mac; Shift, Alt or the other platform\'s key do not', () => {
  const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
  assert.equal(isGotoKey(key('p', { ctrlKey: true })), true);
  assert.equal(isGotoKey(key('P', { metaKey: true }), true), true);
  assert.equal(isGotoKey(key('p', { metaKey: true })), false);
  assert.equal(isGotoKey(key('p', { ctrlKey: true, shiftKey: true })), false);
  assert.equal(isGotoKey(key('p', { ctrlKey: true, altKey: true })), false);
  assert.equal(isGotoKey(key('p')), false);
});
