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
  // retag edits the doc, so each run gets a new one; so do the two tests below that time it.
  let children;
  let doc;
  const before = () => {
    children = [];
    for (let i = 0; i < 60_000; i++) children.push(text('a'), tag('old'), tag('keep'));
    doc = { blocks: [{ type: 'paragraph', children }] };
  };
  const changes = underBudget(250, () => retag(doc, 'old', null), 'retag', { before });
  assert.equal(changes.length, 60_000);
  assert.deepEqual(changes[0], { at: '/blocks/0/children/1', before: '#old', after: null });
  assert.deepEqual(changes.at(-1), { at: `/blocks/0/children/${3 * 60_000 - 2}`, before: '#old', after: null });
  assert.equal(children.length, 120_000);
  assert.deepEqual(children.slice(0, 4), [text('a'), tag('keep'), text('a'), tag('keep')]);
  assert.ok(children.every((c, i) => (i % 2 ? c.name === 'keep' : c.type === 'text')));
});

test('a long meta.tags list is renamed with each tag kept once', () => {
  let doc;
  const before = () => {
    const tags = [];
    for (let i = 0; i < 60_000; i++) tags.push(`area/${i}`, `area/${i}`);
    doc = { blocks: [], meta: { tags } };
  };
  const changes = underBudget(250, () => retag(doc, 'area', 'zone'), 'retag', { before });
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

test('a list shared in the doc keeps its splices without slowing the other lists', () => {
  let shared;
  let children;
  let doc;
  const before = () => {
    shared = [tag('old'), text('s'), tag('old')];
    children = [];
    for (let i = 0; i < 60_000; i++) children.push(text('a'), tag('old'), tag('keep'));
    doc = { blocks: [shared, { type: 'paragraph', children }, shared] };
  };
  const changes = underBudget(250, () => retag(doc, 'old', null), 'retag', { before });
  assert.equal(changes.length, 60_004);
  assert.deepEqual(changes.slice(0, 2).map((c) => c.at), ['/blocks/0/0', '/blocks/0/2']);
  assert.deepEqual(changes.slice(-2).map((c) => c.at), ['/blocks/2/0', '/blocks/2/2']);
  // Spliced four times back to front (2, 0, 2, 0): the second pass takes what the first moved down.
  assert.deepEqual(shared, []);
  assert.equal(children.length, 120_000);
  assert.ok(children.every((c, i) => (i % 2 ? c.name === 'keep' : c.type === 'text')));
});

test('a list a splice throws on: the lists after it in the doc are already spliced, the ones before are not', () => {
  // A read-only index the list does not list (not enumerable) still stops a splice that has to move it.
  const locked = [tag('x'), 'a', 'b'];
  Object.defineProperty(locked, 1, { value: 'locked', enumerable: false, writable: false, configurable: true });
  const before = [tag('x'), 'c'];
  const after = [tag('x'), 'd'];
  assert.throws(() => retag({ blocks: [before, locked, after] }, 'x', null), TypeError);
  assert.deepEqual(after, ['d'], 'spliced back to front: the last list first');
  assert.deepEqual([...locked], ['locked', 'locked', 'b'], 'the splice stopped at the read-only index');
  assert.deepEqual(before, [tag('x'), 'c'], 'never reached');
});

test('a tag whose name getter empties its own list: the splice past the end does nothing', () => {
  const blocks = ['keep', {
    type: 'tag',
    get name() {
      blocks.length = 0;
      return 'x';
    },
  }];
  assert.deepEqual(retag({ blocks }, 'x', null), [{ at: '/blocks/1', before: '#x', after: null }]);
  assert.equal(blocks.length, 0);
});

test('a list whose length is not a number is read as empty', () => {
  let reads = 0;
  const list = new Proxy([tag('x')], {
    get(target, key) {
      if (key === 'length') return NaN;
      if (++reads > 100) throw new Error('read past the end');
      return target[key];
    },
  });
  assert.deepEqual([...tagsOf({ blocks: list })], []);
});

test('a list with its own constructor: the splice that reads it throws, the lists after it are already spliced', () => {
  const odd = [tag('x'), 'a'];
  odd.constructor = 5;
  const before = [tag('x'), 'c'];
  const after = [tag('x'), 'd'];
  assert.throws(() => retag({ blocks: [before, odd, after] }, 'x', null), TypeError);
  assert.deepEqual(after, ['d'], 'spliced back to front: the last list first');
  assert.deepEqual([...odd], [tag('x'), 'a'], 'the splice threw before it moved anything');
  assert.deepEqual(before, [tag('x'), 'c'], 'never reached');
});
