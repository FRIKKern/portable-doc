// E04 “Undo and redo across blocks and pastes”. Mounted editor with synthetic
// clipboard data and explicit history boundaries. No trusted keys, timing,
// persistent IDs, painted selection or GIF evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mount } from './lib/journey-canvas.mjs';
import { closeHistory } from '@tiptap/pm/history';

test('E04 split, rich paste and merge round-trip in order', { timeout: 5000 }, async (t) => {
  const canvas = await mount(t, ['NorthSouth', 'Keep'].map((value, i) => ({
    id: 'p-' + i, type: 'paragraph', content: [{ type: 'text', value }],
  })));
  const editor = canvas._editor;
  assert.ok(editor.view.dom.isConnected);
  let changes = 0;
  editor.on('transaction', ({ transaction }) => {
    if (transaction.docChanged) changes++;
  });
  const original = [['NorthSouth'], ['Keep']];
  const split = [['North'], ['South'], ['Keep']];
  const pasted = [['North'], [['Bold', 'bold'], 'South'], ['Keep']];
  const merged = [['North', ['Bold', 'bold'], 'South'], ['Keep']];
  function check(expected) {
    editor.state.doc.check();
    const actual = editor.getJSON().content.map((block) => {
      assert.equal(block.type, 'paragraph');
      return block.content.map(({ type, text, marks }) => {
        assert.equal(type, 'text');
        return marks ? [text, ...marks.map((m) => m.type)] : text;
      });
    });
    assert.deepEqual(actual, expected);
  }
  function step(action, expected) {
    const before = changes;
    assert.equal(action(), true);
    assert.ok(changes > before, 'real document-changing transaction');
    check(expected);
  }
  check(original);
  editor.commands.setTextSelection(6);
  step(() => editor.commands.splitBlock(), split);
  editor.view.dispatch(closeHistory(editor.state.tr));
  const paste = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(paste, 'clipboardData', { value: {
    types: ['text/html', 'text/plain'], files: [],
    getData: (type) => ({ 'text/html': '<strong>Bold</strong>', 'text/plain': 'Bold' })[type] ?? '',
  } });
  step(() => !editor.view.dom.dispatchEvent(paste), pasted);
  editor.view.dispatch(closeHistory(editor.state.tr));
  editor.commands.setTextSelection(8);
  step(() => editor.commands.joinBackward(), merged);
  // Exercise the host-facing commands too. A successful no-op must fail the
  // transaction guard, and a command wired backwards must fail the snapshots.
  for (const doc of [pasted, split, original]) step(() => canvas.undo(), doc);
  for (const doc of [split, pasted, merged]) step(() => canvas.redo(), doc);
});
