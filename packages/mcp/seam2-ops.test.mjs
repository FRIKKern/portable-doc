// The five seam 2 verbs (place, relate, unrelate, pin-frame, turn-into) answer what Barkpark's Patch
// answers: these cases are Barkpark's api/test/barkpark/portable_doc/patch_verbs_test.exs, refusal for
// refusal. The op goldens (ops.test.mjs) pin one result per verb once the sync brings them.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { applyOp, applyOps } from '../cli/ops/apply.js';
import { applyPatches } from '../cli/ops/patch.js';

const doc = (layout, children = ['a', 'b']) => ({
  version: 1,
  title: 'Tide pools',
  blocks: [
    { id: 'intro', type: 'paragraph', text: 'Low tide.' },
    { id: 's1', type: 'section', layout, blocks: children.map((id) => ({ id, type: 'paragraph', text: id })) },
  ],
});

const layout = (compact = { cols: 4 }) => ({
  mode: 'place',
  grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: {
    wide: {
      cols: 12,
      ref: true,
      places: { a: { area: [1, 1, 2, 7], z: 0 }, b: { area: [1, 7, 2, 13], z: 1, focal: [0.5, 0.5] } },
    },
    compact,
  },
  relations: [{ rel: 'lead', block: 'a' }],
});

const value = (r) => {
  assert.ok(r.ok, JSON.stringify(r.error));
  return r.value;
};
const layoutOf = (r) => value(r).blocks[1].layout;
const constraint = (message, op) => ({ ok: false, error: { code: 'constraint', target: message, op } });
const invalid = (op) => ({ ok: false, error: { code: 'invalid_op', op } });
const place = (fields) => ({ op: 'place', section: 's1', ...fields });

describe('place', () => {
  test('on a pinned frame writes one place and keeps the fields the op leaves out', () => {
    const l = layoutOf(applyOp(doc(layout()), place({ frame: 'wide', id: 'b', area: [2, 1, 3, 13] })));
    assert.deepEqual(l.frames.wide.places.b, { area: [2, 1, 3, 13], z: 1, focal: [0.5, 0.5] });
    assert.deepEqual(l.frames.wide.places.a, { area: [1, 1, 2, 7], z: 0 });
  });

  test('z: null and focal: null take them out; a new z and focal replace them', () => {
    const gone = place({ frame: 'wide', id: 'b', area: [1, 7, 2, 13], z: null, focal: null });
    assert.deepEqual(layoutOf(applyOp(doc(layout()), gone)).frames.wide.places.b, { area: [1, 7, 2, 13] });
    const moved = place({ frame: 'wide', id: 'b', area: [1, 7, 2, 13], z: 3, focal: [0, 1] });
    assert.deepEqual(layoutOf(applyOp(doc(layout()), moved)).frames.wide.places.b, { area: [1, 7, 2, 13], z: 3, focal: [0, 1] });
  });

  test('a new place without z is written without one', () => {
    const l = layoutOf(applyOp(doc(layout(), ['a', 'b', 'c']), place({ frame: 'wide', id: 'c', area: [2, 1, 3, 13] })));
    assert.deepEqual(l.frames.wide.places.c, { area: [2, 1, 3, 13] });
  });

  test('area: null takes the place out, and is refused when there is none', () => {
    const l = layoutOf(applyOp(doc(layout()), place({ frame: 'wide', id: 'b', area: null })));
    assert.deepEqual(Object.keys(l.frames.wide.places), ['a']);
    assert.deepEqual(applyOp(doc(layout()), place({ frame: 'wide', id: 'ghost', area: null })), constraint('ghost has no place in wide to take out', 'place'));
  });

  test('on a derived frame writes the derived boxes first, so the frame is pinned', () => {
    const derived = { a: { area: [1, 1, 2, 5], z: 0 }, b: { area: [2, 1, 3, 5], z: 0 } };
    const l = layoutOf(applyOp(doc(layout()), place({ frame: 'compact', id: 'b', area: [2, 1, 4, 5], z: 1, derived })));
    assert.deepEqual(l.frames.compact, { cols: 4, places: { a: { area: [1, 1, 2, 5], z: 0 }, b: { area: [2, 1, 4, 5], z: 1 } } });
  });

  test('on a derived frame needs its boxes, and has no place to take out', () => {
    assert.deepEqual(applyOp(doc(layout()), place({ frame: 'compact', id: 'a', area: [1, 1, 2, 5] })), constraint('compact is derived: place needs its boxes', 'place'));
    assert.deepEqual(
      applyOp(doc(layout()), place({ frame: 'compact', id: 'a', area: null, derived: {} })),
      constraint('compact is derived: it has no place to take out', 'place'),
    );
  });

  test('refuses a frame the section lacks, and an op that would add a seam 1 finding', () => {
    const cases = [
      [{ frame: 'mail', id: 'a', area: [1, 1, 2, 2] }, 'mail is not a frame of this section'],
      [{ id: 'a', area: [1, 1, 2, 2] }, 'undefined is not a frame of this section'],
      [{ frame: 'wide', id: 'ghost', area: [1, 1, 2, 2] }, 'place would break seam 1: ghost is not a child of this section'],
      [{ frame: 'wide', id: 'a', area: [1, 1, 2, 14] }, 'place would break seam 1: colEnd 14 is past the last line 13'],
      [{ frame: 'wide', id: 'a', area: [2, 1, 2, 3] }, 'place would break seam 1: rowStart 2 is not before rowEnd 2'],
      [{ frame: 'wide', id: 'a' }, 'place would break seam 1: area is 4 integers >= 1: [rowStart, colStart, rowEnd, colEnd]'],
      [{ frame: 'wide', id: 'a', area: [1, 1, 2, 7], z: 0.5 }, 'place would break seam 1: z is an integer'],
      [{ frame: 'wide', id: 'a', area: [1, 1, 2, 7], focal: [2, 0] }, 'place would break seam 1: focal is [x, y], each in 0..1'],
    ];
    for (const [fields, message] of cases) assert.deepEqual(applyOp(doc(layout()), place(fields)), constraint(message, 'place'), message);
  });

  test('a finding the section already had does not block the op', () => {
    const untokened = { ...layout(), grid: { row: 'md', gap: 'sm' } };
    assert.ok(applyOp(doc(untokened), place({ frame: 'wide', id: 'a', area: [1, 1, 3, 7] })).ok);
  });

  test('malformed ops, a missing section and a section without a layout', () => {
    const numeric = place({ frame: 'wide', id: 7, area: [1, 1, 2, 2] });
    assert.deepEqual(applyOp(doc(layout()), numeric), invalid(numeric));
    const sectionless = { op: 'place', frame: 'wide', id: 'a', area: [1, 1, 2, 2] };
    assert.deepEqual(applyOp(doc(layout()), sectionless), invalid(sectionless));
    const r = applyOp(doc(layout()), place({ section: 'nope', frame: 'wide', id: 'a', area: [1, 1, 2, 2] }));
    assert.deepEqual([r.ok, r.error.code, r.error.target, r.error.op], [false, 'block_not_found', 'nope', 'place']);
    assert.deepEqual(
      applyOp(doc(layout()), place({ section: 'intro', frame: 'wide', id: 'a', area: [1, 1, 2, 2] })),
      constraint('the section has no layout to arrange', 'place'),
    );
  });

  test('finds a section at any depth', () => {
    const nested = { version: 1, blocks: [{ id: 'outer', type: 'section', blocks: [doc(layout()).blocks[1]] }] };
    const after = value(applyOp(nested, place({ frame: 'wide', id: 'a', area: [1, 1, 3, 7] })));
    assert.deepEqual(after.blocks[0].blocks[0].layout.frames.wide.places.a.area, [1, 1, 3, 7]);
  });

  test('a "__proto__" place id stays a key, never the prototype', () => {
    const d = JSON.parse(JSON.stringify(doc(layout(), ['a', 'b', '__proto__'])));
    const l = layoutOf(applyOp(d, JSON.parse('{"op":"place","section":"s1","frame":"wide","id":"__proto__","area":[2,1,3,13],"z":0}')));
    assert.ok(Object.hasOwn(l.frames.wide.places, '__proto__'));
    assert.deepEqual(Object.getPrototypeOf(l.frames.wide.places), Object.prototype);
    assert.deepEqual(Object.keys(l.frames.wide.places).sort(), ['__proto__', 'a', 'b']);
  });
});

describe('relate and unrelate', () => {
  const align = { rel: 'align', edge: 'top', blocks: ['a', 'b'] };
  const base = { op: 'relate', section: 's1', relation: align };

  test('relate adds at the end by default, or at `at`', () => {
    assert.deepEqual(layoutOf(applyOp(doc(layout()), base)).relations, [{ rel: 'lead', block: 'a' }, align]);
    assert.deepEqual(layoutOf(applyOp(doc(layout()), { ...base, at: 0 })).relations, [align, { rel: 'lead', block: 'a' }]);
    assert.deepEqual(layoutOf(applyOp(doc(layout()), { ...base, at: null })).relations.at(-1), align);
  });

  test('relate refuses an index outside the list, a missing list and a relation seam 1 refuses', () => {
    for (const [at, shown] of [[2, '2'], [-1, '-1'], [0.5, '0.5'], ['1', '1']]) {
      assert.deepEqual(applyOp(doc(layout()), { ...base, at }), constraint(`${shown} is not a place in the relation list (0..1)`, 'relate'), shown);
    }
    const { relations, ...listless } = layout();
    assert.deepEqual(applyOp(doc(listless), base), constraint('the section has no relation list', 'relate'));
    const cases = [
      [{ ...base, relation: { rel: 'lead', block: 'ghost' } }, 'ghost is not a child of this section'],
      [{ op: 'relate', section: 's1' }, 'a relation is an object'],
      [{ ...base, relation: { rel: 'near' } }, 'near is not in the v1 vocabulary (lead, align)'],
      [{ ...base, relation: { rel: 'align', edge: 'middle', blocks: ['a', 'b'] } }, 'align has an edge: top, bottom, left or right'],
      [{ ...base, relation: { rel: 'align', edge: 'top', blocks: ['a'] } }, 'align names 2+ blocks'],
    ];
    for (const [op, message] of cases) assert.deepEqual(applyOp(doc(layout()), op), constraint(`relate would break seam 1: ${message}`, 'relate'), message);
  });

  test('unrelate takes out the relation at `index`, and refuses one that names none', () => {
    assert.deepEqual(layoutOf(applyOp(doc(layout()), { op: 'unrelate', section: 's1', index: 0 })).relations, []);
    for (const [index, shown] of [[1, '1'], [-1, '-1'], [null, 'null']]) {
      assert.deepEqual(applyOp(doc(layout()), { op: 'unrelate', section: 's1', index }), constraint(`${shown} is not a relation of this section (0..0)`, 'unrelate'), shown);
    }
    assert.deepEqual(applyOp(doc(layout()), { op: 'unrelate', section: 's1' }), constraint('undefined is not a relation of this section (0..0)', 'unrelate'));
  });
});

describe('pin-frame', () => {
  const pin = { by: 'editor', reason: 'Image first on phones.' };
  const compact = { cols: 4, places: { a: { area: [1, 1, 2, 5], z: 0 } } };
  const pinOp = (fields) => ({ op: 'pin-frame', section: 's1', frame: 'compact', ...fields });

  test('pins a frame and keeps its places', () => {
    assert.deepEqual(layoutOf(applyOp(doc(layout(compact)), pinOp({ pin }))).frames.compact, { ...compact, pin });
  });

  test('pin: null unpins and takes the places out, so the frame is derived again', () => {
    assert.deepEqual(layoutOf(applyOp(doc(layout({ ...compact, pin })), pinOp({ pin: null }))).frames.compact, { cols: 4 });
  });

  test('a derived frame needs its boxes to be pinned; `places` writes them', () => {
    assert.deepEqual(applyOp(doc(layout()), pinOp({ pin })), constraint('compact is derived: pinning it needs its boxes', 'pin-frame'));
    assert.deepEqual(layoutOf(applyOp(doc(layout()), pinOp({ pin, places: compact.places }))).frames.compact, { ...compact, pin });
    assert.deepEqual(layoutOf(applyOp(doc(layout()), pinOp({ pin: null, places: compact.places }))).frames.compact, compact);
  });

  test('refuses a pin that is not an object or null, and one seam 1 refuses', () => {
    for (const op of [pinOp({ pin: 'owner' }), pinOp({})]) assert.deepEqual(applyOp(doc(layout(compact)), op), invalid(op));
    assert.deepEqual(applyOp(doc(layout(compact)), pinOp({ pin: { by: 1 } })), constraint('pin-frame would break seam 1: pin is { by, reason }', 'pin-frame'));
    assert.deepEqual(applyOp(doc(layout(compact)), pinOp({ frame: 'page', pin })), constraint('page is not a frame of this section', 'pin-frame'));
  });
});

describe('turn-into', () => {
  const blocksDoc = (blocks) => ({ version: 1, title: 'Notes', blocks });
  const heading = { id: 'h', type: 'heading', level: 2, text: 'Shore notes' };
  const turn = (fields) => ({ op: 'turn-into', id: 'h', ...fields });
  const toParagraph = turn({ type: 'paragraph', map: { text: 'text' }, drops: ['level'] });
  const ledger = constraint('turn-into needs the exact sorted loss ledger', 'turn-into');

  test('copies the mapped fields and needs the exact sorted loss ledger', () => {
    assert.deepEqual(value(applyOp(blocksDoc([heading]), toParagraph)), blocksDoc([{ id: 'h', type: 'paragraph', text: 'Shore notes' }]));
    for (const drops of [[], ['level', 'text'], null]) assert.deepEqual(applyOp(blocksDoc([heading]), { ...toParagraph, drops }), ledger);
    const { drops, ...dropless } = toParagraph;
    assert.deepEqual(applyOp(blocksDoc([heading]), dropless), ledger);
  });

  test('with no map, every field but id and type is a loss, sorted', () => {
    const op = turn({ type: 'quote', drops: ['level', 'text'] });
    assert.deepEqual(value(applyOp(blocksDoc([heading]), op)).blocks, [{ id: 'h', type: 'quote' }]);
    assert.deepEqual(applyOp(blocksDoc([heading]), { ...op, map: null }), constraint('map must be an object of source and destination paths', 'turn-into'));
  });

  test('reads and writes dotted paths, and lists a part-kept subtree by its unkept leaves', () => {
    const callout = { id: 'h', type: 'callout', tone: 'info', slots: { body: [{ type: 'paragraph', text: 'Calm' }], icon: 'wave' } };
    const op = turn({ type: 'cards', map: { 'slots.body': 'slots.body' }, drops: ['slots.icon', 'tone'] });
    assert.deepEqual(value(applyOp(blocksDoc([callout]), op)).blocks, [{ id: 'h', type: 'cards', slots: { body: callout.slots.body } }]);
  });

  test('escapes a dot or backslash in a stored key', () => {
    const block = { ...heading, 'a.b': 1, 'c\\d': 2 };
    assert.ok(applyOp(blocksDoc([block]), turn({ type: 'paragraph', map: { text: 'text' }, drops: ['a\\.b', 'c\\\\d', 'level'] })).ok);
  });

  test('carries a binding whose mode both types share, and lists it as a loss otherwise', () => {
    const block = { ...heading, binding: { field: 'title', mode: 'text' } };
    assert.deepEqual(value(applyOp(blocksDoc([block]), toParagraph)).blocks[0].binding, { field: 'title', mode: 'text' });
    const converted = value(applyOp(blocksDoc([block]), turn({ type: 'action', drops: ['binding', 'level', 'text'] }))).blocks[0];
    assert.equal(Object.hasOwn(converted, 'binding'), false);
    for (const binding of [{ field: 'title' }, { field: 'x.__proto__' }, { field: 't', fallback: 1 }]) {
      const drops = binding.field === 'title' ? ['level'] : ['binding', 'level'];
      assert.ok(applyOp(blocksDoc([{ ...heading, binding }]), { ...toParagraph, drops }).ok, JSON.stringify(binding));
    }
  });

  test('refuses a type with no contract and an unsafe, undeclared, repeated or missing map path', () => {
    assert.deepEqual(
      applyOp(blocksDoc([{ id: 'h', type: 'divider' }]), turn({ type: 'paragraph', drops: [] })),
      constraint('the source block type has no conversion contract', 'turn-into'),
    );
    assert.deepEqual(applyOp(blocksDoc([heading]), turn({ type: 'table', drops: [] })), constraint('the target block type has no conversion contract', 'turn-into'));
    const unsafe = constraint('map needs a safe source and a unique path declared by the target', 'turn-into');
    const maps = [{ id: 'text' }, { text: 'level' }, JSON.parse('{"__proto__":"text"}'), { 'text.1x': 'text' }, { text: 'text', heading: 'text' }];
    for (const map of maps) assert.deepEqual(applyOp(blocksDoc([{ ...heading, heading: 'x' }]), turn({ type: 'paragraph', map })), unsafe, JSON.stringify(map));
    const missing = constraint('each mapped source path must name an existing field', 'turn-into');
    assert.deepEqual(applyOp(blocksDoc([heading]), turn({ type: 'paragraph', map: { align: 'align' } })), missing);
    assert.deepEqual(applyOp(blocksDoc([heading]), turn({ type: 'paragraph', map: { 'text.x': 'text' } })), missing);
  });

  test('finds the block at any depth, or as a direct child of `section`', () => {
    const section = { id: 's', type: 'section', blocks: [heading] };
    assert.equal(value(applyOp(blocksDoc([section]), toParagraph)).blocks[0].blocks[0].type, 'paragraph');
    assert.ok(applyOp(blocksDoc([section]), { ...toParagraph, section: 's' }).ok);
    const notFound = (r) => assert.deepEqual([r.ok, r.error.code, r.error.target, r.error.op], [false, 'block_not_found', 'h', 'turn-into']);
    notFound(applyOp(blocksDoc([{ id: 'o', type: 'section', blocks: [section] }]), { ...toParagraph, section: 'o' }));
    notFound(applyOp(blocksDoc([section]), { ...toParagraph, section: 'nope' }));
    notFound(applyOp(blocksDoc([]), toParagraph));
    assert.deepEqual(applyOp(blocksDoc([section]), { ...toParagraph, section: 1 }), invalid({ ...toParagraph, section: 1 }));
  });

  test('refuses a duplicated id, a locked block, a lost locked descendant and an op without an id', () => {
    const r = applyOp(blocksDoc([heading, { id: 's', type: 'section', blocks: [heading] }]), toParagraph);
    assert.deepEqual([r.ok, r.error.code, r.error.target], [false, 'duplicate_id', 'h']);
    const locked = applyOp(blocksDoc([{ ...heading, locked: true }]), toParagraph);
    assert.deepEqual([locked.ok, locked.error.code, locked.error.target, locked.error.op], [false, 'locked_block', 'h', 'turn-into']);
    const holder = { id: 'h', type: 'callout', tone: 'info', slots: { body: [{ id: 'kept', type: 'paragraph', text: 'x', locked: true }] } };
    const dropsBody = applyOp(blocksDoc([holder]), turn({ type: 'quote', drops: ['slots', 'tone'] }));
    assert.deepEqual([dropsBody.ok, dropsBody.error.code, dropsBody.error.target], [false, 'locked_block', 'kept']);
    assert.ok(applyOp(blocksDoc([holder]), turn({ type: 'callout', map: { 'slots.body': 'slots.body' }, drops: ['tone'] })).ok);
    const { id, ...idless } = toParagraph;
    for (const bad of [idless, { ...toParagraph, id: '' }]) assert.deepEqual(applyOp(blocksDoc([heading]), bad), invalid(bad));
  });
});

test('a batch of seam 2 verbs is atomic, through Patch and through the op fold', () => {
  const good = place({ frame: 'wide', id: 'a', area: [1, 1, 3, 7] });
  const bad = { op: 'unrelate', section: 's1', index: 9 };
  for (const run of [applyPatches, applyOps]) {
    const r = run(doc(layout()), [good, bad]);
    assert.deepEqual([r.ok, r.error.code, r.error.op], [false, 'constraint', 'unrelate']);
    assert.ok(run(doc(layout()), [good, { ...bad, index: 0 }]).ok);
  }
});
