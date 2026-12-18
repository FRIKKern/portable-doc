import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { retag, tagRows, tagsOf } from './tags-core.js';

const tag = (name) => ({ type: 'tag', name });
const text = (value) => ({ type: 'text', value });

/** `inner` wrapped in `levels` lists, so it sits that deep in the doc. */
function deep(inner, levels) {
  let v = inner;
  for (let d = 0; d < levels; d++) v = [v];
  return v;
}

test('tags far down the doc are found in one step each, not one per level above them', () => {
  const levels = MAX_VALUE_DEPTH - 10;
  const doc = { blocks: deep(Array.from({ length: 100_000 }, (_, i) => tag(`t${i % 3}`)), levels) };
  const found = underBudget(250, () => [...tagsOf(doc)]);
  assert.equal(found.length, 100_000);
  assert.equal(found[7].at, `/blocks${'/0'.repeat(levels)}/7`);
  assert.equal(found[7].tag, 't1');
  assert.equal(found[7].index, 7);
  const rows = tagRows([{ file: 'a.json', doc }]);
  assert.deepEqual(rows.map((r) => [r.tag, r.count, r.docs]), [['t0', 33_334, ['a.json']], ['t1', 33_333, ['a.json']], ['t2', 33_333, ['a.json']]]);
});

test('the depth limit still stops the walk: a tag at MAX_VALUE_DEPTH is not read', () => {
  assert.equal([...tagsOf({ blocks: deep([tag('in')], MAX_VALUE_DEPTH - 1) })].length, 1);
  assert.equal([...tagsOf({ blocks: deep([tag('out')], MAX_VALUE_DEPTH) })].length, 0);
});

test('removing a tag used many times in one paragraph takes each list once', () => {
  const children = [];
  for (let i = 0; i < 60_000; i++) children.push(text('a'), tag('old'), tag('keep'));
  const doc = { blocks: [{ type: 'paragraph', children }] };
  const changes = underBudget(250, () => retag(doc, 'old', null));
  assert.equal(changes.length, 60_000);
  assert.deepEqual(changes[0], { at: '/blocks/0/children/1', before: '#old', after: null });
  assert.deepEqual(changes.at(-1), { at: `/blocks/0/children/${3 * 60_000 - 2}`, before: '#old', after: null });
  assert.equal(children.length, 120_000);
  assert.deepEqual(children.slice(0, 4), [text('a'), tag('keep'), text('a'), tag('keep')]);
  assert.ok(children.every((c, i) => (i % 2 ? c.name === 'keep' : c.type === 'text')));
});

test('a long meta.tags list is renamed with each tag kept once', () => {
  const tags = [];
  for (let i = 0; i < 60_000; i++) tags.push(`area/${i}`, `area/${i}`);
  const doc = { blocks: [], meta: { tags } };
  const changes = underBudget(250, () => retag(doc, 'area', 'zone'));
  assert.equal(changes.length, 120_000);
  assert.deepEqual(changes[1], { at: '/meta/tags', before: 'area/0', after: 'zone/0' });
  assert.equal(doc.meta.tags.length, 60_000);
  assert.deepEqual(doc.meta.tags.slice(0, 3), ['zone/0', 'zone/1', 'zone/2']);
});

test('removing keeps a list as one splice per tag would leave it: holes, shared lists, frozen lists', () => {
  // A hole stays a hole, shifted down past the removed tags.
  const holes = [tag('x'), , text('a'), , tag('x'), text('b')];
  assert.deepEqual(retag({ blocks: holes }, 'x', null).map((c) => c.at), ['/blocks/0', '/blocks/4']);
  assert.equal(holes.length, 4);
  assert.deepEqual(Object.keys(holes), ['1', '3']);

  // A list reached twice is spliced twice, as before: the second pass takes the items now at those indexes.
  const shared = [tag('x'), text('a'), tag('x'), text('b'), text('c')];
  const changes = retag({ blocks: [shared, shared] }, 'x', null);
  assert.deepEqual(changes.map((c) => c.at), ['/blocks/0/0', '/blocks/0/2', '/blocks/1/0', '/blocks/1/2']);
  assert.deepEqual(shared, [text('b')]);

  // A frozen list throws the same TypeError as a splice on it.
  assert.throws(() => retag({ blocks: Object.freeze([tag('x'), text('a')]) }, 'x', null), TypeError);

  // meta.tags keeps the first of equal tags, NaN included, and anything that is not a string as it is.
  const meta = { blocks: [], meta: { tags: ['x/a', 'y', 'x/a', NaN, NaN, 3, 'y'] } };
  retag(meta, 'x', 'y');
  assert.deepEqual(meta.meta.tags, ['y/a', 'y', NaN, 3]);
});
