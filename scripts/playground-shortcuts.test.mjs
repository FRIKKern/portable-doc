// The playground editor's shortcuts: shortcutOf maps a key event to format, download or share.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shortcutOf } from './playground/editing.js';

const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });

test('Ctrl+S downloads elsewhere, Cmd+S downloads on a Mac', () => {
  assert.equal(shortcutOf(key('s', { ctrlKey: true })), 'download');
  assert.equal(shortcutOf(key('s', { metaKey: true }), true), 'download');
  assert.equal(shortcutOf(key('S', { ctrlKey: true })), 'download');
});

test('Ctrl+Shift+F formats and Ctrl+Shift+L shares, Cmd on a Mac', () => {
  assert.equal(shortcutOf(key('F', { ctrlKey: true, shiftKey: true })), 'format');
  assert.equal(shortcutOf(key('f', { metaKey: true, shiftKey: true }), true), 'format');
  assert.equal(shortcutOf(key('L', { ctrlKey: true, shiftKey: true })), 'share');
  assert.equal(shortcutOf(key('l', { metaKey: true, shiftKey: true }), true), 'share');
});

test('Alt, the other platform\'s key, a plain key or a bare Shift match nothing', () => {
  assert.equal(shortcutOf(key('s', { ctrlKey: true, altKey: true })), null);
  assert.equal(shortcutOf(key('s')), null);
  assert.equal(shortcutOf(key('s', { metaKey: true })), null);
  assert.equal(shortcutOf(key('s', { ctrlKey: true }), true), null);
  assert.equal(shortcutOf(key('F', { shiftKey: true })), null);
  assert.equal(shortcutOf(key('f', { ctrlKey: true })), null);
  assert.equal(shortcutOf(key('S', { ctrlKey: true, shiftKey: true })), null);
});
