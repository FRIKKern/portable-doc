// The playground's Lint tab Fix button: lintFixOf runs `portable-doc lint --fix` (fixDoc) on a copy
// of the doc and lists each fix with its path, before and after; a fixed doc that would not validate
// is not given, and a doc lint --fix cannot repair has no fix to run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixDoc } from '../packages/cli/lint-fix.js';
import { lintFixOf, lintOf } from './playground/lint.js';

const text = (value) => [{ type: 'text', value }];
const blocks = () => [
  { type: 'heading', level: 2, content: text('Tides') },
  { type: 'heading', level: 4, content: text('Spring tides') },
  { type: 'paragraph', content: [] },
  { type: 'paragraph', content: text('High water twice a day.') },
];

test('an h2 then h4 and an empty paragraph give two fixed rows and a doc lint finds clean of both, as lintFix gives it', () => {
  const doc = { blocks: blocks() };
  const fixed = lintFixOf(doc);
  assert.equal(fixed.error, undefined);
  assert.deepEqual(fixed.fixes, [
    { rule: 'heading-jump', path: '/blocks/1', before: 'h4', after: 'h3' },
    { rule: 'empty-paragraph', path: '/blocks/2', before: 'empty paragraph', after: 'removed' },
  ]);
  const rules = new Set(lintOf(fixed.doc).list.map((p) => p.rule));
  assert.ok(!rules.has('heading-jump') && !rules.has('empty-paragraph'), [...rules].join(', '));
  const cli = { blocks: blocks() };
  fixDoc(cli.blocks);
  assert.deepEqual(fixed.doc, cli, 'the same doc as lint --fix');
  assert.deepEqual(doc, { blocks: blocks() }, 'the doc it was given is left as it was');
});

test('a bare blocks array gives /N paths and a fixed array', () => {
  const fixed = lintFixOf(blocks());
  assert.deepEqual(fixed.fixes.map((f) => f.path), ['/1', '/2']);
  assert.ok(Array.isArray(fixed.doc));
  assert.equal(fixed.doc.length, 3);
});

test('a doc with only an image-alt problem has no fix to run', () => {
  const doc = { blocks: [{ type: 'image', src: '/img/harbour.jpg' }] };
  assert.deepEqual(lintOf(doc).list.map((p) => p.rule), ['image-alt']);
  const fixed = lintFixOf(doc);
  assert.deepEqual(fixed.fixes, []);
  assert.equal(fixed.error, undefined);
  assert.equal(fixed.doc, doc);
});

test('a fixed doc that would not validate is not given, and the error says why', () => {
  const doc = { blocks: [...blocks(), { type: 'paragraph', id: 'a', content: text('One.') }, { type: 'paragraph', id: 'a', content: text('Two.') }] };
  const fixed = lintFixOf(doc);
  assert.deepEqual(fixed.fixes, []);
  assert.equal(fixed.doc, doc);
  assert.match(fixed.error, /^the fixed doc would not validate \(.+: .*already used.*\), so it is left as it is$/);
});

test('a doc lintFixOf cannot read has nothing to fix', () => {
  for (const odd of [undefined, null, 'not a doc', { blocks: 'x' }]) assert.deepEqual(lintFixOf(odd), { doc: odd, fixes: [] });
});
