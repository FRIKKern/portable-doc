// The playground's one shortcuts table: no keys twice in a pane, every key handler reads it,
// the Shortcuts panel's groups come from it, and ? in a text field types a ? instead of opening the panel.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { actionOf, comboOf, duplicatesIn, keysFor, pageActionOf, PANES, shortcutGroups, SHORTCUTS } from './playground/shortcuts.js';

const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });

test('the table lists each keys once per pane, and every row names a known pane, an action and what it does', () => {
  assert.deepEqual(duplicatesIn(), []);
  const panes = new Set(PANES.map(([pane]) => pane));
  for (const row of SHORTCUTS) {
    assert.ok(panes.has(row.pane), `${row.keys}: unknown pane ${row.pane}`);
    assert.ok(row.action && row.does, `${row.pane}: ${row.keys} needs an action and its words`);
  }
});

test('two rows with the same keys in the same pane are caught; the same keys in two panes are fine', () => {
  const twice = [...SHORTCUTS, { pane: 'editor', keys: 'Mod+S', action: 'save', does: 'Saves' }];
  assert.deepEqual(duplicatesIn(twice), ['editor: Mod+S']);
  assert.deepEqual(duplicatesIn([{ pane: 'editor', keys: 'Tab' }, { pane: 'table', keys: 'Tab' }]), []);
});

test('a key event reads as the table writes keys, Mod being Cmd on a Mac and Ctrl elsewhere', () => {
  assert.equal(comboOf(key('f', { ctrlKey: true, shiftKey: true })), 'Mod+Shift+F');
  assert.equal(comboOf(key('F', { metaKey: true, shiftKey: true }), true), 'Mod+Shift+F');
  assert.equal(comboOf(key('s', { metaKey: true })), null, 'Cmd is not Mod off a Mac');
  assert.equal(comboOf(key('s', { ctrlKey: true }), true), null, 'Ctrl is not Mod on a Mac');
  assert.equal(comboOf(key('?', { shiftKey: true })), '?', 'Shift makes the ? and is not part of it');
  assert.equal(comboOf(key('ArrowUp', { altKey: true })), 'Alt+ArrowUp');
  assert.equal(comboOf(key('Tab', { shiftKey: true })), 'Shift+Tab');
  assert.equal(comboOf(key('Shift', { shiftKey: true })), 'Shift');
  assert.equal(actionOf('editor', key('s', { ctrlKey: true })), 'download');
  assert.equal(actionOf('outline', key('ArrowDown', { altKey: true }), true), 'down');
  assert.equal(actionOf('table', key('Tab', { shiftKey: true })), 'previous-cell');
  assert.equal(actionOf('editor', key('ArrowDown', { altKey: true })), null, 'a row works only in its own pane');
});

test('? opens the panel outside a text field; in a text field it types a ? and opens nothing', () => {
  const press = (target) => ({ ...key('?', { shiftKey: true }), target });
  assert.equal(pageActionOf(press({ tagName: 'BODY' })), 'shortcuts');
  assert.equal(pageActionOf(press({ tagName: 'BUTTON' })), 'shortcuts');
  assert.equal(pageActionOf(press({ tagName: 'INPUT', type: 'checkbox' })), 'shortcuts');
  assert.equal(pageActionOf(press({ tagName: 'TEXTAREA' })), null);
  assert.equal(pageActionOf(press({ tagName: 'INPUT', type: 'text' })), null);
  assert.equal(pageActionOf(press({ tagName: 'INPUT' })), null);
  assert.equal(pageActionOf(press({ tagName: 'SELECT' })), null);
  assert.equal(pageActionOf(press({ tagName: 'DIV', isContentEditable: true })), null);
});

test("the panel's groups are the table's panes in order, each row once, in the reader's platform's keys", () => {
  for (const mac of [false, true]) {
    const groups = shortcutGroups(mac);
    assert.deepEqual(groups.map((group) => group.pane), PANES.map(([pane]) => pane).filter((pane) => SHORTCUTS.some((row) => row.pane === pane)));
    assert.deepEqual(groups.flatMap((group) => group.rows.map((row) => row.does)), PANES.flatMap(([pane]) => SHORTCUTS.filter((row) => row.pane === pane).map((row) => row.does)));
  }
  assert.equal(keysFor('Mod+Shift+F', true), 'Cmd+Shift+F');
  assert.equal(keysFor('Mod+Shift+F'), 'Ctrl+Shift+F');
  assert.equal(keysFor('Alt+ArrowUp', true), 'Option+↑');
  assert.equal(keysFor('Alt+ArrowUp'), 'Alt+↑');
  assert.deepEqual(shortcutGroups(false, [{ pane: 'outline', keys: 'Home', does: 'Goes home' }]), [{ pane: 'outline', label: 'Outline', rows: [{ keys: 'Home', does: 'Goes home' }] }]);
});

test('every key handler in the playground reads the table: no file but shortcuts.js reads a key or a modifier itself', () => {
  const dir = new URL('./playground/', import.meta.url);
  const own = /\b(?:e|ev|event|evt)\.(?:key|code|keyCode|which|ctrlKey|metaKey|altKey|shiftKey)\b/;
  const actions = new Set(SHORTCUTS.map((row) => `${row.pane}:${row.action}`));
  let asked = 0;
  for (const name of fs.readdirSync(dir).filter((file) => /\.(js|jsx|mjs)$/.test(file) && file !== 'shortcuts.js')) {
    const source = fs.readFileSync(new URL(name, dir), 'utf8');
    source.split('\n').forEach((line, at) => {
      assert.doesNotMatch(line, own, `${name}:${at + 1} reads the key itself; add a row to SHORTCUTS and ask actionOf`);
    });
    for (const [, pane] of source.matchAll(/actionOf\('([a-z]+)'/g)) {
      asked += 1;
      assert.ok(PANES.some(([known]) => known === pane), `${name} asks actionOf for an unknown pane ${pane}`);
    }
    for (const [, pane, action] of source.matchAll(/actionOf\('([a-z]+)'[^)]*\)\s*[!=]==\s*'([a-z-]+)'/g)) {
      assert.ok(actions.has(`${pane}:${action}`), `${name} waits for ${pane}:${action}, which no row has`);
    }
  }
  assert.ok(asked >= 6, `only ${asked} handlers ask the table`);
});
