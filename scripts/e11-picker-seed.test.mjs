// E11. EMBED-CONTRACT requires a value attribute for both picker elements.
// Check what the real node view gives the host before upgrade. No chooser,
// network, user selection or mounted ProseMirror instance.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { buildPickerFieldNodeView } from '../packages/editor/src/canvas/field-picker-view.js';

test('E11 Studio seeds both picker elements with the stored value', { timeout: 5000 }, (t) => {
  const { window } = new JSDOM('<bp-paper-canvas><main></main></bp-paper-canvas>');
  globalThis.document = window.document;
  t.after(() => { delete globalThis.document; window.close(); });
  const element = document.querySelector('main');
  const editor = Object.assign(new EventEmitter(), { options: { element }, isEditable: true });
  const mount = t.mock.fn(buildPickerFieldNodeView);
  for (const [fieldType, selector, value] of [
    ['field-image', 'bp-media-picker', '/assets/cover.png'],
    ['field-reference', 'bp-reference-picker', 'author-7'],
  ]) {
    const node = { attrs: { bpType: fieldType, value } };
    const view = mount({ editor, node, fieldType, getPos: () => 0 });
    try {
      element.append(view.dom);
      assert.equal(view.dom.querySelector(selector).getAttribute('value'), value, selector);
    } finally {
      view.destroy();
    }
  }
  assert.equal(mount.mock.callCount(), 2);
});
