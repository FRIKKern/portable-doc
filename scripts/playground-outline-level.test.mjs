// The playground Outline promotes or demotes a heading with every heading in its section, as one
// edit of the text, only when levels stay 1 to 6 and lint's heading-jump finds no new jump.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { lint } from '../packages/cli/lint-core.js';
import { sectionLevels } from '../packages/cli/section-level.js';
import { headingsOf } from './playground/outline.js';
import { sectionLevelsIn, shiftSection } from './playground/outline-level.js';
import { actionOf } from './playground/shortcuts.js';

const h = (level, id, text) => ({ type: 'heading', id, level, text });
const p = (id, text) => ({ type: 'paragraph', id, text });
const DOC = {
  title: 'Harbour notes',
  blocks: [
    h(1, 'top', 'Harbour'),
    h(2, 'tides', 'Tides'),
    p('t1', 'The tide turns at noon.'),
    h(2, 'fuel', 'Fuel'),
    p('f1', 'Diesel at the north pier.'),
    h(3, 'prices', 'Prices'),
    { type: 'callout', id: 'c', tone: 'info', slots: { body: [h(3, 'deep', 'Deep'), p('d', 'Ask first.')] } },
    h(3, 'hours', 'Hours'),
    h(2, 'moorings', 'Moorings'),
  ],
};
const TEXT = JSON.stringify(DOC, null, 2);
const jumps = (doc) => lint(doc.blocks).filter((x) => x.rule === 'heading-jump');
const idsOf = (doc) => JSON.stringify(doc, (k, v) => (k === 'level' || k === 'text' ? undefined : v));
const shifted = (text, path, by) => {
  const out = shiftSection(text, path, by);
  assert.equal(out.error, undefined, out.error);
  assert.equal(text.slice(0, out.start) + out.replacement + text.slice(out.end), out.text, 'one edit in place of start..end');
  return { ...out, doc: JSON.parse(out.text) };
};

test('demoting an h2 with h3 children gives an h3 and h4s, nested ones too, and no heading jump', () => {
  assert.deepEqual(jumps(DOC), []);
  const out = shifted(TEXT, '/blocks/3', 1);
  assert.deepEqual(out.changes.map((c) => [c.path, c.from, c.to]), [
    ['/blocks/3', 2, 3],
    ['/blocks/5', 3, 4],
    ['/blocks/6/slots/body/0', 3, 4],
    ['/blocks/7', 3, 4],
  ]);
  assert.deepEqual(headingsOf(out.doc).map((x) => x.level), [1, 2, 3, 4, 4, 4, 2]);
  assert.deepEqual(jumps(out.doc), []);
  assert.deepEqual(validate(out.doc), { ok: true });
  assert.equal(out.doc.blocks[8].level, 2, 'the next h2 section stays as it was');
});

test('ids, text and every other byte are unchanged', () => {
  const out = shifted(TEXT, '/blocks/3', 1);
  assert.equal(idsOf(out.doc), idsOf(DOC));
  assert.equal(out.text, JSON.stringify(out.doc, null, 2), 'the text keeps its layout');
  assert.equal(out.text.length, TEXT.length);
});

test('undo restores the levels: the one edit reversed, or a promote after the demote, gives the text back', () => {
  const out = shifted(TEXT, '/blocks/3', 1);
  const undone = out.text.slice(0, out.start) + TEXT.slice(out.start, out.end) + out.text.slice(out.start + out.replacement.length);
  assert.equal(undone, TEXT);
  assert.equal(shifted(out.text, '/blocks/3', -1).text, TEXT);
});

test('promoting an h1 is not offered, nor a demote past h6, nor one that would make a heading jump', () => {
  assert.match(sectionLevelsIn(DOC, '/blocks/0', -1).error, /an h1 has no level above it/);
  assert.match(shiftSection(TEXT, '/blocks/0', -1).error, /an h1 has no level above it/);
  // Demoting the h2 Tides leaves h1 followed by h3: a new jump.
  assert.match(sectionLevelsIn(DOC, '/blocks/1', 1).error, /heading jump at \/blocks\/1: h1 is followed by h3/);
  // Promoting the h2 Fuel makes it h1 and its h3s h2s: no jump.
  assert.equal(sectionLevelsIn(DOC, '/blocks/3', -1).error, undefined);
  const deep = [h(5, 'a', 'A'), h(6, 'b', 'B')];
  assert.match(sectionLevelsIn(deep, '/0', 1).error, /an h6 has no level below it/);
  assert.match(sectionLevelsIn(DOC, '/blocks/2', 1).error, /no heading sits there/);
  assert.match(shiftSection('{"blocks": [', '/blocks/0', 1).error, /does not parse/);
});

test('a heading keeps its form: h2 by name, a digit-string level, or no level at all', () => {
  const doc = [{ type: 'h2', id: 'a', text: 'A' }, { type: 'heading', id: 'b', level: '3', text: 'B' }, { type: 'heading', id: 'c', text: 'C' }];
  // c has no level, so it reads as h2 and starts its own section.
  const out = shifted(JSON.stringify(doc), '/0', 1);
  assert.deepEqual(out.doc, [{ type: 'h3', id: 'a', text: 'A' }, { type: 'heading', id: 'b', level: '4', text: 'B' }, { type: 'heading', id: 'c', text: 'C' }]);
  const lone = shifted(JSON.stringify([h(2, 'x', 'X'), doc[2]]), '/1', 1);
  assert.deepEqual(lone.doc[1], { type: 'heading', level: 3, id: 'c', text: 'C' });
});

test('the CLI helper reads /blocks paths, as the language server would give them', () => {
  assert.deepEqual(sectionLevels(DOC.blocks, '/blocks/7', -1).changes, [{ path: '/blocks/7', from: 3, to: 2 }]);
  assert.match(sectionLevels(DOC.blocks, '/blocks/5', 2).error, /one level at a time/);
});

test('Shift+Alt+Left and Shift+Alt+Right are the Outline\'s Promote and Demote', () => {
  const key = (k) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: true, altKey: true });
  assert.equal(actionOf('outline', key('ArrowLeft')), 'promote');
  assert.equal(actionOf('outline', key('ArrowRight'), true), 'demote');
});
