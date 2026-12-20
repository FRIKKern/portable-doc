// E11, Studio image and reference fields. Mount the synced node views in jsdom,
// send the picker components' public events and diff each transaction through
// the canvas projector. The editor shim models two one-position atoms only.
// No real chooser, network, ProseMirror dispatch, card media or visual proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { register } from 'node:module';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { buildPickerFieldNodeView } from '../packages/editor/src/canvas/field-picker-view.js';

// The root install omits TipTap. Resolve the codec's toFieldNumber re-export
// at its defining module so importing it doesn't register the field extension.
function resolve(name, context, next) {
  if (name === './field-node.js' && context.parentURL?.endsWith('/canvas/run-structured-codecs.js')) {
    return next('./field-values.js', context);
  }
  return next(name, context);
}

test('E11 Studio picker changes patch only the selected field', { timeout: 5000 }, async (t) => {
  register('data:text/javascript,' + encodeURIComponent('export ' + resolve.toString()));
  const { runToOps, runToTiptap } = await import('../packages/editor/src/canvas/run-convert.js');
  const { window } = new JSDOM('<bp-paper-canvas data-dataset="studio"><main></main></bp-paper-canvas>');
  globalThis.document = window.document;
  t.after(() => { delete globalThis.document; window.close(); });
  const checkWrites = (fault) => exercise(t, window, runToTiptap, runToOps, fault);
  checkWrites();
  assert.throws(() => checkWrites('missed first selection'), /first reference selection/);
  assert.throws(() => checkWrites('duplicate write'), /repeated reference selection/);
});

function exercise(t, window, runToTiptap, runToOps, fault) {
  const element = document.createElement('section');
  document.querySelector('main').append(element);
  const blocks = [
    { id: 'cover', type: 'field-image', label: 'Cover', value: '/media/old.png' },
    { id: 'author', type: 'field-reference', label: 'Author', value: 'author-a', refType: 'person', dataset: 'people' },
  ];
  const doc = runToTiptap(blocks);
  const mount = t.mock.fn(buildPickerFieldNodeView);
  const diff = t.mock.fn(runToOps);
  const editor = Object.assign(new EventEmitter(), {
    options: { element }, isEditable: true,
    state: { doc: { nodeAt: (pos) => doc.content[pos] } },
    chain: () => ({
      command: (apply) => ({
        run() {
          const previous = blocks.map((block, i) => ({ ...block, value: doc.content[i].attrs.value }));
          apply({ tr: { setNodeMarkup(pos, _type, attrs) { doc.content[pos].attrs = attrs; } } });
          diff(previous, doc);
        },
      }),
    }),
  });
  const pickers = doc.content.map((node, pos) => {
    const view = mount({ node, editor, getPos: () => pos, fieldType: node.attrs.bpType });
    element.append(view.dom);
    t.after(() => view.destroy());
    return view.dom.querySelector(pos === 0 ? 'bp-media-picker' : 'bp-reference-picker');
  });
  assert.equal(mount.mock.callCount(), 2);
  assert.equal(pickers[0].getAttribute('dataset'), 'studio');
  assert.equal(pickers[1].getAttribute('dataset'), 'people');
  assert.equal(pickers[1].getAttribute('ref-type'), 'person');

  const pick = (pos, value) => pickers[pos].dispatchEvent(
    new window.CustomEvent('bp-change', { bubbles: true, detail: { value } }),
  );
  pick(0, '/media/new.png');
  assert.equal(diff.mock.callCount(), 1, 'image selection');
  // Drop the first event, or replay the repeat against stale editor state.
  if (fault === 'missed first selection') {
    pickers[1].addEventListener('bp-change', (e) => e.stopImmediatePropagation(), { capture: true, once: true });
  }
  pick(1, 'author-b');
  assert.equal(diff.mock.callCount(), 2, 'first reference selection');
  if (fault === 'duplicate write') doc.content[1].attrs.value = 'author-a';
  pick(1, 'author-b');
  assert.equal(diff.mock.callCount(), 2, 'repeated reference selection');
  pick(0, null);
  assert.equal(diff.mock.callCount(), 3);
  assert.deepEqual(diff.mock.calls.map(({ result }) => result), [
    [{ op: 'patch-block', id: 'cover', patch: { value: '/media/new.png' } }],
    [{ op: 'patch-block', id: 'author', patch: { value: 'author-b' } }],
    [{ op: 'patch-block', id: 'cover', patch: { value: '' } }],
  ]);
}
