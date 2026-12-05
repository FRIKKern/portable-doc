// The playground's command palette (Ctrl+Shift+P, Cmd+Shift+P on a Mac): one actions table the toolbar,
// the Theme menu and the palette read; the palette ranks it by what is typed, the actions run last first,
// and Enter runs the picked one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { ACTIONS, actionAt, DOWNLOAD_TABS, keysOfAction, rankActions, recentActions, rememberAction, RECENT_ACTIONS_KEY, runAction, THEME_ROWS } from './playground/actions.js';
import { actionOf, SHORTCUTS } from './playground/shortcuts.js';

const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
const memory = () => {
  const kept = new Map();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
};

test('the palette lists every action of the table, each with a place and its keys from the shortcuts table', () => {
  const listed = rankActions(ACTIONS, '');
  assert.deepEqual(listed.map((row) => row.id), ACTIONS.map((row) => row.id));
  assert.equal(new Set(ACTIONS.map((row) => row.id)).size, ACTIONS.length, 'ids are unique');
  for (const row of ACTIONS) {
    assert.ok(row.name && row.where, `${row.id} has a name and a place`);
    if (row.shortcut) assert.ok(SHORTCUTS.some((r) => `${r.pane}:${r.action}` === row.shortcut), `${row.id}'s ${row.shortcut} is a SHORTCUTS row`);
  }
  const format = ACTIONS.find((row) => row.id === 'format');
  assert.equal(keysOfAction(format), 'Ctrl+Shift+F');
  assert.equal(keysOfAction(format, true), 'Cmd+Shift+F');
  assert.equal(keysOfAction(ACTIONS.find((row) => row.id === 'type-first')), '');
  for (const [tab] of DOWNLOAD_TABS) assert.ok(ACTIONS.some((row) => row.id === `download:${tab}`), `a download row for ${tab}`);
  for (const [theme] of THEME_ROWS) assert.ok(ACTIONS.some((row) => row.id === `theme:${theme}`), `a row for the ${theme} theme`);
  for (const id of ['fix-all', 'contents', 'scroll-sync', 'paste-markdown', 'shortcuts']) assert.ok(ACTIONS.some((row) => row.id === id), id);
});

test('Ctrl+Shift+P (Cmd+Shift+P on a Mac) opens it, and Ctrl+P is still Go to', () => {
  assert.equal(actionOf('everywhere', key('P', { ctrlKey: true, shiftKey: true })), 'commands');
  assert.equal(actionOf('everywhere', key('P', { metaKey: true, shiftKey: true }), true), 'commands');
  assert.equal(actionOf('everywhere', key('p', { ctrlKey: true })), 'goto');
  assert.equal(actionOf('commands', key('Enter')), 'pick');
  assert.equal(actionOf('commands', key('Escape')), 'close');
});

test('"down md" ranks Download as Markdown first, and Enter runs it', () => {
  const shown = rankActions(ACTIONS, 'down md');
  assert.equal(shown[0].name, 'Download as Markdown');
  const calls = [];
  const run = { download: (tab) => calls.push(['download', tab]), theme: (id) => calls.push(['theme', id]), format: () => calls.push(['format']) };
  runAction(actionAt(shown, 0), run);
  runAction('theme:dark', run);
  runAction('format', run);
  runAction('download', run);
  assert.deepEqual(calls, [['download', 'markdown'], ['theme', 'dark'], ['format'], ['download', undefined]]);
  assert.equal(actionAt(shown, shown.length), null);
  assert.deepEqual(rankActions(ACTIONS, 'zzqx'), []);
  assert.equal(rankActions(ACTIONS, 'FORMAT')[0].id, 'format', 'case does not matter');
});

test('a recently used action comes first next time, and a throwing store is ignored', () => {
  const storage = memory();
  assert.deepEqual(recentActions(storage), []);
  rememberAction(storage, 'share');
  const recent = rememberAction(storage, 'download:markdown');
  assert.deepEqual(recent, ['download:markdown', 'share']);
  assert.deepEqual(recentActions(storage), recent);
  assert.deepEqual(rankActions(ACTIONS, '', recent).slice(0, 2).map((row) => row.id), ['download:markdown', 'share']);
  assert.equal(rankActions(ACTIONS, 'download', recent)[0].id, 'download:markdown', 'a tie goes to the one run last');
  for (let i = 0; i < 9; i += 1) rememberAction(storage, `theme:${i}`);
  assert.equal(recentActions(storage).length, 5, 'only the last five are kept');
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  assert.deepEqual(recentActions(throwing), []);
  assert.deepEqual(rememberAction(throwing, 'format'), ['format']);
  const bad = memory();
  bad.setItem(RECENT_ACTIONS_KEY, '{not json');
  assert.deepEqual(recentActions(bad), []);
  assert.deepEqual(recentActions(null), []);
});

test("every toolbar button is drawn from the actions table, and every bar row is on the toolbar", () => {
  const main = fs.readFileSync(new URL('./playground/main.jsx', import.meta.url), 'utf8');
  const start = main.indexOf('role="toolbar" aria-label="Playground"');
  const toolbar = main.slice(start, main.indexOf('\n      </div>\n', start));
  assert.ok(start > 0 && toolbar.includes('{bar('), 'the toolbar is found');
  const loose = toolbar.split('\n').filter((line) => line.includes('<button') && !line.includes('onClick={undoReplace}'));
  assert.deepEqual(loose, [], 'a toolbar button not drawn by bar(id)');
  const drawn = [...toolbar.matchAll(/\{bar\('([a-z-]+)'/g)].map((m) => m[1]);
  assert.deepEqual(drawn, ACTIONS.filter((row) => row.bar).map((row) => row.id));
  assert.ok(toolbar.includes('THEME_ROWS.map('), 'the Theme menu reads its options from the table');
});
