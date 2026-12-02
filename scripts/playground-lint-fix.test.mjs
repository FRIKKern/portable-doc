// The playground's Lint tab Fix button: fixOf repairs what `portable-doc lint --fix` repairs, with
// the same fixDoc, lists each change as a row, keeps the editor's layout, and leaves a doc as it is
// when there is nothing to fix or the fixed doc would not validate.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixDoc } from '../packages/cli/lint-fix.js';
import { canFix, fixOf, lintOf } from './playground/lint.js';

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const blocks = [heading(2, 'Tides'), heading(4, 'Spring tides'), { type: 'paragraph', content: [] }, { type: 'paragraph', content: [{ type: 'text', value: 'High water.' }] }];

test('an h2 then h4 and an empty paragraph give two fixed rows and a doc lint is clean of both, as lint --fix gives', () => {
  const text = JSON.stringify({ blocks }, null, 2);
  assert.ok(canFix(lintOf({ blocks }).list), 'the tab shows Fix');
  const fixed = fixOf(text);
  assert.equal(fixed.error, undefined);
  assert.deepEqual(fixed.rows, [
    { rule: 'heading-jump', path: '/blocks/1', before: 'h4', after: 'h3' },
    { rule: 'empty-paragraph', path: '/blocks/2', before: 'empty paragraph', after: 'removed' },
  ]);
  assert.deepEqual(fixed.doc.blocks, fixDoc(structuredClone(blocks)).blocks, 'the same doc as lint --fix');
  assert.deepEqual(JSON.parse(fixed.text), fixed.doc);
  assert.equal(fixed.text, `${JSON.stringify(fixed.doc, null, 2)}`, 'laid out as the editor had it');
  assert.deepEqual(fixed.left, lintOf(fixed.doc));
  assert.ok(!fixed.left.list.some((p) => p.rule === 'heading-jump' || p.rule === 'empty-paragraph'), JSON.stringify(fixed.left.list));
});

test('a bare blocks array gives /N paths, and one-line JSON stays one line', () => {
  const fixed = fixOf(JSON.stringify(blocks));
  assert.deepEqual(fixed.rows.map((row) => row.path), ['/1', '/2']);
  assert.ok(!fixed.text.includes('\n'));
});

test('a doc with only an image-alt problem has no fix to run', () => {
  const doc = { blocks: [{ type: 'image', src: '/img/harbour.jpg' }] };
  assert.deepEqual(lintOf(doc).list.map((p) => p.rule), ['image-alt']);
  assert.equal(canFix(lintOf(doc).list), false, 'the tab shows no Fix');
  assert.deepEqual(fixOf(JSON.stringify(doc)), { error: 'lint --fix finds nothing to fix' });
});

test('a fixed doc that would not validate, a doc a rewrite would change, or JSON that does not parse is not fixed, and says why', () => {
  const invalid = fixOf(JSON.stringify({ blocks: [...blocks, { type: 'divider', locked: 'yes' }] }));
  assert.match(invalid.error, /^the fixed doc would not validate \(wrong_field_type at \/blocks\/3\/locked: /);
  assert.equal(invalid.text, undefined);
  assert.match(fixOf(`{"blocks": ${JSON.stringify(blocks)}, "blocks": []}`).error, /^a rewrite would change a value at line 1, column /);
  assert.deepEqual(fixOf('{"blocks": ['), { error: 'the JSON does not parse' });
  assert.deepEqual(fixOf('{"type": "paragraph"}'), { error: 'the doc has no blocks list' });
});
