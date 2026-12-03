// The playground's Go to palette (Ctrl+P, Cmd+P on a Mac) lists every heading, block id and problem
// the page already computes, filters them by words in any order with accents and case folded as Find
// folds them, and Enter on an entry gives its block path for the editor to select.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headingsOf } from './playground/outline.js';
import { treeOf } from './playground/tree.js';
import { lintOf } from './playground/lint.js';
import { filterEntries, gotoEntries, MAX_ENTRIES, opensGoto, paletteKey } from './playground/goto.js';

const guide = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Overview' },
    { type: 'paragraph', id: 'intro', text: 'What it is.' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', id: 'install-steps', text: 'Run the setup.' },
    { type: 'heading', level: 3, text: 'Instalación' },
    { type: 'paragraph', text: '' },
  ],
};

const entriesOf = (doc, checks = []) => gotoEntries({ outline: headingsOf(doc), blocks: treeOf(doc).rows, checks, problems: lintOf(doc).list });
const shown = (list) => list.map((e) => `${e.kind} ${e.label}`);

test('three headings, two ids and a lint problem are listed with their kinds', () => {
  const entries = entriesOf(guide);
  assert.deepEqual(shown(entries.filter((e) => e.kind !== 'problem')), ['heading Overview', 'heading Install', 'heading Instalación', 'id intro', 'id install-steps']);
  assert.deepEqual(entries.slice(0, 3).map((e) => e.detail), ['h2 #overview', 'h2 #install', 'h3 #instalación']);
  assert.deepEqual(entries.slice(3, 5).map((e) => e.path), ['/blocks/1', '/blocks/3']);
  const problem = entries.find((e) => e.kind === 'problem' && e.label === 'empty-paragraph');
  assert.equal(problem?.path, '/blocks/5', 'the empty paragraph is listed as a problem at its block');
  const withError = entriesOf(guide, [{ path: '/blocks/1/text', text: 'text must be a string', code: 'type' }]);
  assert.deepEqual(withError.filter((e) => e.kind === 'error').map((e) => [e.label, e.path]), [['text must be a string', '/blocks/1/text']]);
});

test('filtering folds case and accents and takes words in any order', () => {
  const entries = entriesOf(guide);
  const inst = shown(filterEntries(entries, 'inst'));
  assert.ok(inst.includes('heading Install') && inst.includes('id install-steps'), inst.join(', '));
  assert.ok(!inst.includes('heading Overview') && !inst.includes('id intro'), inst.join(', '));
  assert.deepEqual(shown(filterEntries(entries, 'Instalacion')), ['heading Instalación']);
  assert.deepEqual(shown(filterEntries(entries, 'INSTALACIÓN')), ['heading Instalación']);
  assert.deepEqual(shown(filterEntries(entries, 'steps id')), ['id install-steps'], 'words in any order, the kind a word too');
  assert.equal(filterEntries(entries, '   ').length, entries.length, 'blank words list everything');
  assert.deepEqual(filterEntries(entries, 'nowhere'), []);
});

test('Up and Down move and wrap, Enter returns the block path, Escape closes', () => {
  const list = filterEntries(entriesOf(guide), 'inst');
  const at = list.findIndex((e) => e.label === 'install-steps');
  assert.deepEqual(paletteKey(list, at, 'Enter'), { close: true, path: '/blocks/3' });
  assert.deepEqual(paletteKey(list, 0, 'Enter'), { close: true, path: list[0].path });
  assert.deepEqual(paletteKey(list, 0, 'ArrowDown'), { index: 1 });
  assert.deepEqual(paletteKey(list, 0, 'ArrowUp'), { index: list.length - 1 });
  assert.deepEqual(paletteKey(list, list.length - 1, 'ArrowDown'), { index: 0 });
  assert.deepEqual(paletteKey(list, 0, 'Escape'), { close: true });
  assert.deepEqual(paletteKey([], 0, 'Enter'), { index: 0 }, 'Enter with nothing listed stays open');
  assert.equal(paletteKey(list, 0, 'a'), null);
});

test('Ctrl+P opens it, Cmd+P on a Mac; Shift, Alt or the other modifier do not', () => {
  assert.equal(opensGoto({ key: 'p', ctrlKey: true }), true);
  assert.equal(opensGoto({ key: 'P', metaKey: true }, true), true);
  assert.equal(opensGoto({ key: 'p', metaKey: true }), false);
  assert.equal(opensGoto({ key: 'p', ctrlKey: true }, true), false);
  assert.equal(opensGoto({ key: 'p', ctrlKey: true, shiftKey: true }), false);
  assert.equal(opensGoto({ key: 'p', ctrlKey: true, altKey: true }), false);
  assert.equal(opensGoto({ key: 'o', ctrlKey: true }), false);
});

test('at most MAX_ENTRIES entries are listed', () => {
  const outline = Array.from({ length: MAX_ENTRIES + 5 }, (_, i) => ({ level: 2, text: `Part ${i}`, path: `/blocks/${i}`, id: null }));
  assert.equal(gotoEntries({ outline }).length, MAX_ENTRIES);
});
