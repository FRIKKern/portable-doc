import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { underBudget, withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { threadCpu, threadMicrosSince } from '../../scripts/lib/thread-cpu.mjs';
import { MIN_BLOCK_GOLDENS } from '../../scripts/lib/pack.mjs';
import { CODES, MAX_DEPTH, MAX_ERRORS, MAX_VALUE_DEPTH, compile, validate, walkDepth } from './index.js';
import { readBlockSchema } from './spec-schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const jsonIn = (dir) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.json')).sort().map((f) => `${dir}/${f}`);
const byPath = (a, b) => `${a.path} ${a.code}`.localeCompare(`${b.path} ${b.code}`);

const broken = jsonIn('fixtures/broken').map((file) => ({ file, ...read(file) }));
const schema = readBlockSchema();

function gaps(codes, fixtures) {
  const used = new Set(fixtures.flatMap((f) => f.expect.map((e) => e.code)));
  return [
    ...codes.filter((c) => !used.has(c)).map((c) => `${c}: no fixture`),
    ...[...used].filter((c) => !codes.includes(c)).map((c) => `${c}: not a code`),
  ];
}

test("Barkpark's value-depth cases give exactly their errors, at the same limit", () => {
  const { maxValueDepth, cases } = read('goldens/limits/value-too-deep.json');
  assert.equal(maxValueDepth, MAX_VALUE_DEPTH);
  assert.ok(cases.length >= 2 && cases.some((c) => c.expect.length === 0) && cases.some((c) => c.expect.length > 0), 'a case at the limit and one past it');
  for (const { name, doc, expect } of cases) {
    const result = validate(doc);
    assert.deepEqual(result.ok ? [] : result.errors.map(({ code, path }) => ({ code, path })), expect, name);
  }
});

for (const { file, expect, doc } of broken) {
  test(`${file} is refused with exactly its expected codes and paths`, () => {
    const result = validate(doc);
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors.map(({ code, path }) => ({ code, path })).sort(byPath), [...expect].sort(byPath));
    for (const e of result.errors) assert.ok(typeof e.message === 'string' && e.message.length > 0, `${e.code} has no message`);
  });
}

test('every code has a fixture and every fixture names a known code', () => {
  assert.ok(broken.length >= CODES.length, `${broken.length} broken fixtures for ${CODES.length} codes`);
  assert.deepEqual(gaps(CODES, broken), []);
});

test('a new code without a fixture fails, and a fixture with an unknown code fails', () => {
  assert.deepEqual(gaps([...CODES, 'brand_new'], broken), ['brand_new: no fixture']);
  assert.deepEqual(gaps(CODES, [...broken, { expect: [{ code: 'made_up', path: '' }] }]), ['made_up: not a code']);
});

test('CODES.md lists exactly the codes, in order, with their fixture counts', () => {
  const table = fs.readFileSync(path.join(here, 'CODES.md'), 'utf8').split('\n## ')[0];
  const rows = [...table.matchAll(/^\| `([a-z_]+)` \|[^|]*\|[^|]*\| (\d+) \|/gm)].map((m) => [m[1], Number(m[2])]);
  const count = (code) => broken.filter((f) => f.expect.some((e) => e.code === code)).length;
  assert.deepEqual(rows, CODES.map((code) => [code, count(code)]));
});

test('every valid fixture passes', () => {
  const files = jsonIn('fixtures/valid');
  assert.ok(files.length > 0, 'no valid fixtures');
  for (const file of files) assert.deepEqual(validate(read(file)), { ok: true }, file);
});

test('every block golden input passes as a one-block doc', () => {
  const files = jsonIn('goldens/blocks');
  assert.ok(files.length >= MIN_BLOCK_GOLDENS, `${files.length} block goldens, need ${MIN_BLOCK_GOLDENS}`);
  for (const file of files) assert.deepEqual(validate({ blocks: [read(file).input] }), { ok: true }, file);
});

test('the nested-list golden and every ops golden doc pass', () => {
  assert.deepEqual(validate(read('goldens/nested-list-carriers.json')), { ok: true });
  const ops = jsonIn('goldens/ops');
  assert.ok(ops.length > 0, 'no ops goldens');
  for (const file of ops) {
    const { before, after } = read(file);
    assert.deepEqual(validate(before), { ok: true }, `${file} before`);
    assert.deepEqual(validate(after), { ok: true }, `${file} after`);
  }
});

test('ids inside list item children and card media count, though Elixir skips them', () => {
  const paragraph = (id) => ({ id, type: 'paragraph', text: id });
  const paths = (doc) => validate(doc).errors.map((e) => `${e.code} ${e.path}`);
  assert.deepEqual(paths({ blocks: [paragraph('x'), { type: 'list', items: [{ text: 'item', children: [paragraph('x')] }] }] }), ['duplicate_block_id /blocks/1/items/0/children/0/id']);
  assert.deepEqual(paths({ blocks: [paragraph('x'), { type: 'card', slots: { media: [{ id: 'x', type: 'image', src: 'https://example.com/a.png' }] } }] }), ['duplicate_block_id /blocks/1/slots/media/0/id']);
  assert.deepEqual(paths({ blocks: [paragraph('x'), { type: 'card', slots: { media: [{ id: 'x', type: 'image', src: 5 }] } }] }), ['wrong_field_type /blocks/1/slots/media/0/src', 'duplicate_block_id /blocks/1/slots/media/0/id']);
});

test('two whitespace-only ids are a duplicate, two empty ids are not', () => {
  const paragraph = (id) => ({ id, type: 'paragraph', text: 'a' });
  const paths = (doc) => validate(doc).errors.map((e) => `${e.code} ${e.path}`);
  assert.deepEqual(paths({ blocks: [paragraph(' '), paragraph(' ')] }), ['duplicate_block_id /blocks/1/id']);
  assert.deepEqual(validate({ blocks: [paragraph(''), paragraph('')] }), { ok: true });
});

const errorsAt = (result) => result.ok ? [] : result.errors.map(({ code, path }) => [code, path]);

test('validation requires an own blocks field and reads only JSON object fields', () => {
  assert.deepEqual(errorsAt(validate(Object.create({ blocks: [] }))), [['not_a_doc', '']]);
  assert.deepEqual(errorsAt(validate(Object.defineProperty({}, 'blocks', { value: [] }))), [['not_a_doc', '/blocks']]);
  const hidden = Object.defineProperty({}, 'type', { value: 'paragraph' });
  assert.deepEqual(errorsAt(validate([hidden])), [['missing_required_field', '/0/type']]);
  assert.deepEqual(errorsAt(validate([Object.assign(new Date(0), { type: 'paragraph' })])), [['block_not_object', '/0']]);
  const record = Object.assign(Object.create(null), { type: 'paragraph' });
  assert.deepEqual(validate([record]), { ok: true });
  const otherRealm = runInNewContext('({ blocks: [{ type: "paragraph" }] })');
  assert.deepEqual(validate(otherRealm), { ok: true });
});

test('validation refuses proxies without reading their properties', () => {
  let reads = 0;
  const proxy = new Proxy({}, { get() { reads++; }, getPrototypeOf() { reads++; }, ownKeys() { reads++; return []; } });
  assert.deepEqual(errorsAt(validate(proxy)), [['not_a_doc', '']]);
  assert.deepEqual(errorsAt(validate({ blocks: new Proxy([], {}) })), [['not_a_doc', '/blocks']]);
  assert.deepEqual(errorsAt(validate([proxy])), [['block_not_object', '/0']]);
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  assert.deepEqual(errorsAt(validate([{ type: 'paragraph', content: [revoked.proxy], extra: proxy }])), [
    ['wrong_field_type', '/0/content/0'],
    ['wrong_field_type', '/0/extra'],
  ]);
  assert.equal(walkDepth({ extra: proxy }), 2);
  assert.equal(reads, 0);
});

test('getters in the envelope, in array slots and in open fields are refused without a read', () => {
  let reads = 0;
  const get = () => { reads++; return []; };
  const define = (object, key) => Object.defineProperty(object, key, { enumerable: true, get });
  assert.deepEqual(errorsAt(validate(define({}, 'blocks'))), [['not_a_doc', '/blocks']]);
  assert.deepEqual(errorsAt(validate(define([], '0'))), [['block_not_object', '/0']]);
  const block = define({ type: 'paragraph', content: define([], '0'), extra: define({}, 'a/b~c') }, '_type');
  assert.deepEqual(errorsAt(validate([block])), [
    ['wrong_field_type', '/0/content/0'],
    ['wrong_field_type', '/0/extra/a~1b~0c'],
    ['wrong_field_type', '/0/_type'],
  ]);
  assert.equal(walkDepth([block]), 3);
  assert.equal(reads, 0);
});

test('JSON data keys and ids can use names from Object.prototype', () => {
  const names = ['__proto__', 'constructor', 'toString'];
  const annotations = Object.fromEntries(names.map((name) => [name, { label: name }]));
  const blocks = names.map((id) => ({ type: 'chart', id, annotations }));
  assert.deepEqual(validate(blocks), { ok: true });
  assert.deepEqual(errorsAt(validate([...blocks, ...blocks])), names.map((_, i) => ['duplicate_block_id', `/${i + blocks.length}/id`]));
});

test('a Portable Text block is refused in inline content too', () => {
  const pt = { _type: 'block', children: [{ _type: 'span', text: 'Pasted.' }] };
  assert.deepEqual(validate({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Fine.' }, pt] }] }).errors.map((e) => `${e.code} ${e.path}`), ['portable_text_block /blocks/0/content/1']);
});

const nest = (depth, wrap) => {
  let block = { type: 'paragraph', text: 'Deep.' };
  for (let i = 1; i < depth; i++) block = wrap(block);
  return { blocks: [block] };
};
const wraps = {
  section: (b) => ({ type: 'section', blocks: [b] }),
  'list children': (b) => ({ type: 'list', items: [{ text: 'item', children: [b] }] }),
  'figure child': (b) => ({ type: 'figure', child: b }),
  'card media': (b) => ({ type: 'card', slots: { media: [b] } }),
};

for (const [name, wrap] of Object.entries(wraps)) {
  test(`${name}: ${MAX_DEPTH} levels pass, ${MAX_DEPTH + 1} and 5000 are too_deep, nothing throws`, () => {
    assert.deepEqual(validate(nest(MAX_DEPTH, wrap)), { ok: true });
    for (const depth of [MAX_DEPTH + 1, 5000]) assert.deepEqual(validate(nest(depth, wrap)).errors.map((e) => e.code), ['too_deep']);
  });
}

test('past MAX_DEPTH a block gets only too_deep: not block_not_object, and its id does not count', () => {
  const under = (inner) => {
    let block = inner;
    for (let i = 0; i < MAX_DEPTH; i++) block = wraps.section(block);
    return block;
  };
  const codes = (doc) => validate(doc).errors.map((e) => e.code);
  assert.deepEqual(codes({ blocks: [under(7)] }), ['too_deep']);
  assert.deepEqual(codes({ blocks: [{ id: 'x', type: 'paragraph', text: 'x' }, under({ id: 'x', type: 'paragraph' })] }), ['too_deep']);
  assert.deepEqual(codes({ blocks: [under({ _type: 'block', children: [] })] }), ['portable_text_block']);
});

test('an unreadable field or odd call leaves nothing behind for the next', () => {
  const throwing = nest(30, wraps.section);
  let inner = throwing.blocks[0];
  while (inner.type === 'section') inner = inner.blocks[0];
  Object.defineProperty(inner, 'text', { enumerable: true, get() { throw new Error('getter'); } });
  assert.deepEqual(errorsAt(validate(throwing)), [['wrong_field_type', `/blocks/0${'/blocks/0'.repeat(29)}/text`]]);
  assert.deepEqual(validate({ blocks: [{ type: 'heading', level: 1n }] }).errors.map((e) => `${e.code} ${e.message}`), ['wrong_field_type no allowed shape takes 1n; expected integer or string']);
  assert.deepEqual(validate(nest(MAX_DEPTH, wraps.section)), { ok: true });
});

for (const [value, name] of [[NaN, 'NaN'], [Infinity, 'Infinity'], [-Infinity, '-Infinity']]) {
  test(`wrong_field_type names ${name}, which JSON.stringify would call null`, () => {
    const error = { code: 'wrong_field_type', path: '/blocks/0/level', message: `no allowed shape takes ${name}; expected integer or string` };
    assert.deepEqual(validate({ blocks: [{ type: 'heading', level: value }] }), { ok: false, errors: [error] });
    assert.equal(validate({ blocks: [{ type: 'heading', level: null }] }).errors[0].message, 'no allowed shape takes null; expected integer or string');
    assert.equal(validate({ blocks: [{ type: 'heading', level: true }] }).errors[0].message, 'no allowed shape takes true; expected integer or string');
  });

  test(`number fields reject ${name}, and finite numbers including negative zero pass`, () => {
    assert.deepEqual(errorsAt(validate([{ type: 'image', width: value }, { type: 'stat', max: value, spark: [value] }])), [
      ['wrong_field_type', '/0/width'],
      ['wrong_field_type', '/1/max'],
      ['wrong_field_type', '/1/spark/0'],
    ]);
    assert.deepEqual(validate([{ type: 'stat', value: -0, spark: [0, -0, 0.5] }]), { ok: true });
  });
}

test('a long shown string is cut at 100 characters, so a 1 MB type or id gives a short message', () => {
  const huge = 'x'.repeat(1_000_000);
  const type = validate({ blocks: [{ type: huge }] }).errors.find((e) => e.code === 'unknown_block_type');
  assert.ok(type);
  assert.equal(type.path, '/blocks/0/type');
  assert.equal(type.message, `"${'x'.repeat(100)}…" is not a PortableDoc block type`);
  assert.ok(validate({ blocks: [{ type: 'y'.repeat(5000) }] }).errors.every((e) => e.message.length < 200));
  const dupes = validate({ blocks: [{ id: huge, type: 'paragraph', text: 'a' }, { id: huge, type: 'paragraph', text: 'b' }] }).errors;
  assert.deepEqual(dupes.map((e) => e.code), ['duplicate_block_id']);
  assert.ok(dupes[0].message.length < 200);
  assert.equal(validate({ blocks: [{ type: 'z'.repeat(100) }] }).errors.find((e) => e.code === 'unknown_block_type').message, `"${'z'.repeat(100)}" is not a PortableDoc block type`);
});

test('a long shown string is cut on a whole character, never half an emoji', () => {
  const type = `${'a'.repeat(99)}😀 more`;
  const err = validate({ blocks: [{ type }] }).errors.find((e) => e.code === 'unknown_block_type');
  assert.equal(err.message, `"${'a'.repeat(99)}…" is not a PortableDoc block type`);
  assert.ok(err.message.isWellFormed());
});

const wellFormed = (r) =>
  r.ok === true ? Object.keys(r).length === 1
    : r.ok === false && r.errors.length > 0 && r.errors.every((e) => CODES.includes(e.code) && /^(\/.*)?$/.test(e.path) && typeof e.message === 'string' && e.message.length > 0);

test('validate returns a well-formed result for any value put at any node of any golden', () => {
  const odd = [null, 0, -1, 1.5, NaN, Infinity, '', 'x', true, false, [], {}, [null], { type: 'nope' }, { _type: 'block', children: [] }, 1n];
  const nodes = (v, at = []) => (v && typeof v === 'object' ? [at, ...Object.keys(v).flatMap((k) => nodes(v[k], [...at, k]))] : [at]);
  const put = (v, at, x) => {
    if (!at.length) return x;
    const copy = Array.isArray(v) ? [...v] : { ...v };
    copy[at[0]] = put(v[at[0]], at.slice(1), x);
    return copy;
  };
  let runs = 0;
  const goldens = jsonIn('goldens/blocks');
  assert.ok(goldens.length >= MIN_BLOCK_GOLDENS, `${goldens.length} block goldens`);
  for (const file of goldens) {
    const doc = { blocks: [read(file).input] };
    for (const at of nodes(doc)) {
      for (const x of odd) {
        runs++;
        assert.ok(wellFormed(validate(put(doc, at, x))), `${file} /${at.join('/')} = ${typeof x === 'bigint' ? `${x}n` : JSON.stringify(x)}`);
      }
    }
  }
  // At least 125 runs a golden on average (10000 over 80 goldens before Barkpark's split), so a walk that
  // stops early fails however many goldens the pack has.
  assert.ok(runs > 125 * goldens.length, `${runs} runs over ${goldens.length} goldens`);
});

test('validate returns a well-formed result for 2000 seeded random docs that reach every code', () => {
  let seed = 42;
  const rand = (n) => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) % n;
  };
  const types = schema.properties.type.enum;
  const common = ['heading', 'section', 'list', 'paragraph', 'columns', 'card', 'figure', 'tabs'];
  const typeOf = () => (rand(2) === 0 ? common[rand(common.length)] : types[rand(types.length)]);
  const keys = ['id', 'text', 'level', 'blocks', 'children', 'items', 'content', 'columns', 'child', 'slots', 'tabs', 'media', 'rows', 'title'];
  const scalar = () => [null, rand(10) - 3, 1.5, '', 'x', true, typeOf(), 'nope'][rand(8)];
  const value = (depth) => {
    const pick = rand(depth > 6 ? 3 : 10);
    if (pick < 3) return scalar();
    if (pick < 5) return Array.from({ length: rand(4) }, () => value(depth + 1));
    const node = Object.fromEntries(Array.from({ length: rand(4) }, () => [keys[rand(keys.length)], value(depth + 1)]));
    const kind = rand(10);
    if (kind < 7) node.type = typeOf();
    else if (kind === 7) node.type = 'nope';
    else if (kind === 8) Object.assign(node, { _type: 'block', children: [] });
    if (rand(3) === 0) node.id = ['a', 'b', 'c'][rand(3)];
    return node;
  };
  const depthOf = (v) => (v && typeof v === 'object' ? 1 + Math.max(0, ...Object.values(v).map(depthOf)) : 0);
  const docs = new Set();
  const seen = new Set();
  let deepest = 0;
  for (let i = 0; i < 2000; i++) {
    const doc = rand(10) === 0 ? value(0) : { blocks: Array.from({ length: 1 + rand(4) }, () => value(1)) };
    const result = validate(doc);
    assert.ok(wellFormed(result), JSON.stringify(doc));
    docs.add(JSON.stringify(doc));
    deepest = Math.max(deepest, depthOf(doc));
    if (!result.ok) for (const e of result.errors) seen.add(e.code);
  }
  assert.ok(docs.size >= 1500, `${docs.size} distinct docs`);
  assert.deepEqual(CODES.filter((c) => !seen.has(c) && c !== 'too_deep'), []);
  assert.ok(deepest >= 5, `deepest doc is ${deepest}`);
});

test('a cycle through blocks stops at the first repeated block', () => {
  const loop = { type: 'section', blocks: [] };
  loop.blocks.push(loop);
  assert.deepEqual(errorsAt(validate({ blocks: [loop] })), [['too_deep', '/blocks/0/blocks/0']]);
});

const fieldRef = { type: 'field-ref', doc_id: 'article-1', doc_type: 'article', id: 'ref-1', path: '/title' };

function paragraphWithMarks(node, count) {
  for (let i = 0; i < count; i++) node = { type: 'em', children: [node] };
  return { type: 'paragraph', content: [node] };
}

test('inline field references validate and contribute their id once at every nesting level', () => {
  const { doc_id, ...missing } = fieldRef;
  for (const count of [0, 1, 2, 3, 10]) {
    const nested = paragraphWithMarks(fieldRef, count);
    const path = '/content/0' + '/children/0'.repeat(count);
    assert.deepEqual(validate([nested]), { ok: true });
    assert.deepEqual(errorsAt(validate([paragraphWithMarks(missing, count)])), [['missing_required_field', '/0' + path + '/doc_id']]);
    assert.deepEqual(errorsAt(validate([nested, fieldRef])), [['duplicate_block_id', '/1/id']]);
    assert.deepEqual(errorsAt(validate([nested, nested])), [['duplicate_block_id', '/1' + path + '/id']]);
  }
});

test('inline arrays recurse while legacy code and wikilink children still accept strings and objects', () => {
  for (const type of ['code', 'wikilink']) {
    for (const children of ['label', { type: 'text', value: 'label' }]) {
      assert.deepEqual(validate([paragraphWithMarks({ type, children }, 3)]), { ok: true });
    }
  }
});

test('inline type dispatch agrees with the schema walk on mixed and unreadable spans', () => {
  const check = compile(schema);
  let reads = 0;
  const content = [
    { type: 'text', value: 'plain' },
    { type: 'em', children: [fieldRef, { ...fieldRef, path: 'bad', extra: true }] },
    { get type() { reads++; return 'field-ref'; } },
    Object.defineProperty({}, 'type', { value: 'field-ref' }),
    { type: 42 }, {}, null, { _type: 'block', children: [] },
  ];
  const blocks = [{ type: 'paragraph', content }];
  assert.deepEqual(validate(blocks), check(blocks));
  assert.equal(reads, 0);
});

test('inline arrays stop cycles and finish each branch before checking a shared sibling', () => {
  const mark = { type: 'strong', children: [{ ...fieldRef, path: 'bad' }] };
  mark.children.push(mark);
  const block = { type: 'paragraph', content: [mark, mark] };
  assert.deepEqual(errorsAt(validate([block])), [
    ['value_not_allowed', '/0/content/0/children/0/path'],
    ['too_deep', '/0/content/0/children/1'],
    ['value_not_allowed', '/0/content/1/children/0/path'],
    ['too_deep', '/0/content/1/children/1'],
    ['duplicate_block_id', '/0/content/1/children/0/id'],
  ]);
});

test('inline wrappers count toward JSON depth, and references past the limit contribute no ids', () => {
  // In a bare array the first inline node is at level 4. Each mark adds two levels.
  const count = (MAX_VALUE_DEPTH - 4) / 2;
  const blocks = [fieldRef, paragraphWithMarks(fieldRef, count)];
  const path = '/1/content/0' + '/children/0'.repeat(count);
  assert.deepEqual(errorsAt(validate(blocks)), [['duplicate_block_id', path + '/id']]);
  assert.deepEqual(errorsAt(validate({ blocks })), [['too_deep', '/blocks' + path]]);
});

test('every type the schema names passes with just its required fields', () => {
  assert.ok(schema.properties.type.enum.length >= MIN_BLOCK_GOLDENS);
  for (const type of schema.properties.type.enum) {
    const block = type === 'field-ref' ? fieldRef : { type };
    assert.deepEqual(validate({ blocks: [block] }), { ok: true }, type);
  }
});

const tiny = {
  type: 'object',
  required: ['type'],
  properties: { type: { enum: ['note', 'pair'] }, id: { type: 'string' } },
  allOf: [
    { if: { properties: { type: { const: 'note' } }, required: ['type'] }, then: { $ref: '#/definitions/blocks/note' } },
    { if: { properties: { type: { const: 'pair' } }, required: ['type'] }, then: { $ref: '#/definitions/blocks/pair' } },
  ],
  definitions: {
    blocks: {
      note: {
        'x-tier': 'element',
        properties: {
          text: { type: 'string' },
          size: { type: 'integer', minimum: 1, maximum: 3 },
          kind: { const: 'plain' },
          tag: { not: { type: 'string' } },
          body: { type: 'array', items: { $ref: '#' } },
          ref: { anyOf: [{ type: 'string' }, { type: 'object', required: ['a'], properties: { a: { type: 'string' }, b: { type: 'string' } } }] },
          either: { anyOf: [{ type: 'string' }, { required: ['a'] }, { type: 'object', required: ['c'] }] },
          media: { type: 'array', items: { anyOf: [{ $ref: '#' }, { type: 'string' }] } },
        },
      },
      pair: { properties: { left: { $ref: '#' }, right: { $ref: '#' } } },
    },
    constraints: { additionalProperties: false },
  },
};

test('compile follows the schema it is given, keyword by keyword', () => {
  const check = compile(tiny);
  const codes = (doc) => {
    const r = check(doc);
    return r.ok ? [] : r.errors.map((e) => `${e.code} ${e.path}`);
  };
  assert.deepEqual(codes({ blocks: [{ type: 'note', text: 'ok', size: 2, kind: 'plain', tag: 1, ref: 'x' }] }), []);
  assert.deepEqual(codes({ blocks: [{ type: 'paragraph' }] }), ['unknown_block_type /blocks/0/type']);
  assert.deepEqual(codes({ blocks: [{ type: 'note', size: 4 }] }), ['value_not_allowed /blocks/0/size']);
  assert.deepEqual(codes({ blocks: [{ type: 'note', size: 1.5 }] }), ['wrong_field_type /blocks/0/size']);
  assert.deepEqual(codes({ blocks: [{ type: 'note', kind: 'fancy' }] }), ['value_not_allowed /blocks/0/kind']);
  assert.deepEqual(codes({ blocks: [{ type: 'note', tag: 'no' }] }), ['value_not_allowed /blocks/0/tag']);
  assert.deepEqual(codes({ blocks: [{ type: 'note', ref: { b: 1 } }] }), ['missing_required_field /blocks/0/ref/a', 'wrong_field_type /blocks/0/ref/b']);
  assert.deepEqual(codes({ blocks: [{ type: 'note', ref: 3 }] }), ['wrong_field_type /blocks/0/ref']);
  assert.deepEqual(codes({ blocks: [{ type: 'note', either: { b: 1 } }] }), ['missing_required_field /blocks/0/either/a']);
  assert.deepEqual(codes({ blocks: [{ type: 'note', media: ['ok', 5] }] }), ['wrong_field_type /blocks/0/media/1']);
  assert.deepEqual(codes({ blocks: [{ type: 'note', body: [{ type: 'note', text: 1 }] }] }), ['wrong_field_type /blocks/0/body/0/text']);
  assert.deepEqual(codes({ blocks: [{ type: 'pair', left: { id: 'x', type: 'note' }, right: { id: 'x', type: 'note' } }] }), ['duplicate_block_id /blocks/0/right/id']);
  assert.deepEqual(codes({ blocks: [{ type: 'note', 'a/b~c': 1 }] }), []);
  assert.equal(check({ blocks: [{ type: 'note', tag: 'no' }] }).errors[0].message, 'matches a shape the schema forbids here, got "no"');
});

test('additionalProperties closes only the referenced field-ref shape and reports each extra key', () => {
  const check = compile({
    properties: { type: { type: 'string' }, bleed: { type: 'boolean' } },
    allOf: [{
      if: { properties: { type: { const: 'field-ref' } }, required: ['type'] },
      then: { $ref: '#/definitions/references/field-ref' },
    }],
    definitions: {
      references: {
        'field-ref': {
          type: 'object',
          required: ['type', 'doc_id', 'doc_type', 'id', 'path'],
          properties: {
            type: { const: 'field-ref' }, doc_id: { type: 'string' }, doc_type: { type: 'string' },
            id: { type: 'string' }, path: { type: 'string', pattern: '^/[^~]*(?:~[01][^~]*)*$' },
          },
          additionalProperties: false,
        },
      },
    },
  });
  const hidden = Object.defineProperty({ ...fieldRef, path: '/a~1b~0c' }, 'hidden', { value: 1 });
  assert.deepEqual(check([hidden, { type: 'note', extra: true }]), { ok: true });
  assert.deepEqual(errorsAt(check({ blocks: [{ ...fieldRef, bleed: true, 'a/b~c': 1, constructor: 2 }] })), [
    ['value_not_allowed', '/blocks/0/bleed'],
    ['value_not_allowed', '/blocks/0/a~1b~0c'],
    ['value_not_allowed', '/blocks/0/constructor'],
  ]);
  assert.deepEqual(errorsAt(check([{ ...fieldRef, path: '/bad~2' }])), [['value_not_allowed', '/0/path']]);
  assert.deepEqual(errorsAt(check([{ ...fieldRef, path: 42 }])), [['wrong_field_type', '/0/path']]);
});

test('additionalProperties allows open objects and applies a schema only to extra values', () => {
  const properties = { count: { type: 'integer' } };
  const open = compile({ properties, additionalProperties: true });
  assert.deepEqual(open([{ count: 1, extra: { any: true } }]), { ok: true });
  assert.deepEqual(errorsAt(open([{ count: 'one' }])), [['wrong_field_type', '/0/count']]);

  const strings = compile({ properties, additionalProperties: { type: 'string' } });
  assert.deepEqual(strings([{ count: 1, label: 'ok' }]), { ok: true });
  const block = { count: 2, label: false, ['__proto__']: 3, get unreadable() { throw new Error('getter'); } };
  assert.deepEqual(errorsAt(strings([block])), [
    ['wrong_field_type', '/0/label'],
    ['wrong_field_type', '/0/__proto__'],
    ['wrong_field_type', '/0/unreadable'],
  ]);
  const closed = compile({ properties: { data: { additionalProperties: false } } });
  assert.deepEqual(closed([{ data: {} }, { data: [1] }, { data: null }]), { ok: true });
  assert.deepEqual(errorsAt(closed([{ data: { x: 1 } }])), [['value_not_allowed', '/0/data/x']]);
});

const checkMap = compile({
  properties: { data: { $ref: '#/definitions/map' } },
  definitions: { map: { type: 'object', additionalProperties: { $ref: '#/definitions/map' } } },
});

test('recursive additionalProperties stop at the JSON depth limit even without nested blocks', () => {
  let data = {};
  for (let level = 3; level < MAX_VALUE_DEPTH; level++) data = { x: data };
  assert.deepEqual(checkMap([{ data }]), { ok: true });
  assert.deepEqual(errorsAt(checkMap({ blocks: [{ data }] })), [['too_deep', '/blocks/0/data' + '/x'.repeat(MAX_VALUE_DEPTH - 3)]]);
});

test('recursive additionalProperties stop immediately on both branches of a cycle', () => {
  const cycle = {};
  cycle.x = cycle;
  cycle.y = cycle;
  const result = underBudget(100, () => checkMap([{ data: cycle }]));
  assert.deepEqual(errorsAt(result), [['too_deep', '/0/data/x'], ['too_deep', '/0/data/y']]);
});

const inlineList = { type: 'array', items: { $ref: '#/definitions/inline' } };
const checkInline = compile({
  properties: { content: inlineList },
  definitions: { inline: { type: 'object', required: ['type'], properties: { children: inlineList } } },
});

test('recursive inline children stop immediately on both branches of a cycle', () => {
  const child = { type: 'em' };
  child.children = [child, child];
  const result = underBudget(100, () => checkInline([{ content: [child] }]));
  assert.deepEqual(errorsAt(result), [
    ['too_deep', '/0/content/0/children/0'],
    ['too_deep', '/0/content/0/children/1'],
  ]);
});

test('recursive schemas allow shared children outside the active path', () => {
  const shared = { type: 'text' };
  assert.deepEqual(checkInline([{ content: [shared, { type: 'em', children: [shared] }] }]), { ok: true });
  const leaf = {};
  assert.deepEqual(checkMap([{ data: { x: leaf, y: leaf } }]), { ok: true });
});

test('anyOf can recheck the current array but still detects an item pointing back to it', () => {
  const check = compile({ properties: { data: { anyOf: [{ type: 'array', items: {} }, { type: 'string' }] } } });
  const data = [];
  assert.deepEqual(check([{ data }]), { ok: true });
  data.push(data);
  assert.deepEqual(errorsAt(check([{ data }])), [['too_deep', '/0/data/0']]);
});

test('pattern matches substrings of strings and ignores other JSON types', () => {
  const check = compile({ properties: { text: { pattern: 'abc' } } });
  assert.deepEqual(check([{ text: 'zabcd' }, { text: 1 }]), { ok: true });
  assert.deepEqual(errorsAt(check([{ text: 'ABC' }])), [['value_not_allowed', '/0/text']]);
});

test('compile dispatches only exact root type branches and preserves custom allOf semantics', () => {
  const exact = compile({
    type: 'object',
    required: ['type'],
    properties: { type: { enum: ['note'] } },
    allOf: [
      { if: { properties: { type: { const: 'note' } }, required: ['type'] }, then: { required: ['a'] } },
      { if: { properties: { type: { const: 'note' } }, required: ['type'] }, then: { required: ['b'] } },
    ],
  });
  assert.deepEqual(exact({ blocks: [{ type: 'note' }] }).errors.map((e) => `${e.code} ${e.path}`), [
    'missing_required_field /blocks/0/a',
    'missing_required_field /blocks/0/b',
  ]);
  assert.deepEqual(exact({ blocks: [{ type: 'unknown' }] }).errors.map((e) => `${e.code} ${e.path}`), [
    'unknown_block_type /blocks/0/type',
  ]);
  assert.deepEqual(exact({ blocks: [{}] }).errors.map((e) => `${e.code} ${e.path}`), [
    'missing_required_field /blocks/0/type',
  ]);

  const custom = compile({
    type: 'object',
    properties: { type: { enum: ['note'] } },
    allOf: [
      {
        if: { properties: { type: { const: 'note' } }, required: ['type', 'gate'] },
        then: { required: ['conditional'] },
      },
      { required: ['always'] },
    ],
  });
  assert.deepEqual(custom({ blocks: [{ type: 'note' }] }).errors.map((e) => `${e.code} ${e.path}`), [
    'missing_required_field /blocks/0/always',
  ]);
  assert.deepEqual(custom({ blocks: [{ type: 'note', gate: true }] }).errors.map((e) => `${e.code} ${e.path}`), [
    'missing_required_field /blocks/0/conditional',
    'missing_required_field /blocks/0/always',
  ]);

  const malformed = compile({
    type: 'object',
    allOf: [{
      if: { properties: { type: { const: 'note' } }, required: null },
      then: { required: ['conditional'] },
    }],
  });
  assert.deepEqual(malformed({ blocks: [{ type: 'note' }] }).errors.map((e) => `${e.code} ${e.path}`), [
    'missing_required_field /blocks/0/conditional',
  ]);
});

test('dispatch never reads an inherited or own type accessor', () => {
  const inherited = Object.create(Object.defineProperty({}, 'type', {
    get() { throw new Error('inherited type getter'); },
  }));
  assert.deepEqual(validate([inherited]).errors.map((e) => `${e.code} ${e.path}`), [
    'block_not_object /0',
  ]);

  const own = Object.defineProperty({}, 'type', {
    enumerable: true,
    get() { throw new Error('own type getter'); },
  });
  assert.deepEqual(errorsAt(validate([own])), [['wrong_field_type', '/0/type']]);

  const check = compile({
    type: 'object',
    properties: { type: { enum: ['a', 'b'] } },
    allOf: [
      { if: { properties: { type: { const: 'a' } }, required: ['type'] }, then: { required: ['fromA'] } },
      { if: { properties: { type: { const: 'b' } }, required: ['type'] }, then: { required: ['fromB'] } },
    ],
  });
  const reads = ['b', 'a', 'b'];
  const changing = Object.defineProperty({}, 'type', {
    enumerable: true,
    get() { return reads.shift(); },
  });
  assert.deepEqual(errorsAt(check([changing])), [['wrong_field_type', '/0/type']]);
  assert.deepEqual(reads, ['b', 'a', 'b']);
});

test('dispatch falls back when an apparent type condition has inherited schema semantics', () => {
  const branch = Object.assign(Object.create({ $ref: '#/definitions/always' }), {
    if: { properties: { type: { const: 'a' } }, required: ['type'] },
    then: { required: ['onlyA'] },
  });
  const check = compile({
    type: 'object',
    allOf: [branch],
    definitions: { always: { required: ['payload'] } },
  });
  assert.deepEqual(check([{ type: 'b' }]).errors.map((e) => `${e.code} ${e.path}`), [
    'missing_required_field /0/payload',
  ]);
});

test('ids count only where a block was accepted, and pointers escape ~ and /', () => {
  const check = compile({
    type: 'object',
    required: ['type'],
    properties: { type: { enum: ['box'] }, id: { type: 'string' }, 'a/b~c': { type: 'array', items: { anyOf: [{ $ref: '#' }, { type: 'object', properties: { id: { type: 'string' } } }] } } },
  });
  assert.deepEqual(check({ blocks: [{ id: 'x', type: 'box', 'a/b~c': [{ id: 'x' }] }] }), { ok: true });
  assert.deepEqual(check({ blocks: [{ id: 'x', type: 'box', 'a/b~c': [7] }] }).errors.map((e) => e.path), ['/blocks/0/a~1b~0c/0']);
});

test('an anyOf null const fits only null, not an object', () => {
  const check = compile({ type: 'object', properties: { type: { const: 'box' }, v: { anyOf: [{ const: null }, { type: 'string' }] } } });
  assert.deepEqual(check([{ type: 'box', v: {} }]).errors.map((e) => `${e.code} ${e.message}`), ['wrong_field_type no allowed shape takes an object; expected null or string']);
  assert.deepEqual(check([{ type: 'box', v: null }]), { ok: true });
});

test('compile refuses a schema it cannot follow', () => {
  const block = (extra) => ({ ...tiny, definitions: { ...tiny.definitions, blocks: { ...tiny.definitions.blocks, note: { ...tiny.definitions.blocks.note, ...extra } } } });
  for (const additionalProperties of [0, 'false', null, [], undefined]) {
    assert.throws(() => compile(block({ additionalProperties })), /schema at #\/definitions\/blocks\/note\/additionalProperties is not an object/);
  }
  for (const pattern of [42, '[']) {
    assert.throws(() => compile(block({ pattern })), /pattern at #\/definitions\/blocks\/note/);
  }
  assert.throws(() => compile(block({ else: {} })), /unsupported schema keyword else/);
  assert.throws(() => compile(block({ type: 'date' })), /unsupported schema type date/);
  assert.throws(() => compile(block({ 'nox-tier': 1 })), /unsupported schema keyword nox-tier/);
  assert.throws(() => compile(block({ xtier: 1 })), /unsupported schema keyword xtier/);
  assert.throws(() => compile(block({ properties: { kind: { const: { a: 1 } } } })), /unsupported schema const or enum value \{"a":1\} at #\/definitions\/blocks\/note\/properties\/kind/);
  assert.throws(() => compile(block({ properties: { kind: { enum: ['a', ['b']] } } })), /unsupported schema const or enum value \["b"\]/);
  assert.throws(() => compile(block({ properties: { kind: { const: 'a', enum: ['a', { b: 1 }] } } })), /unsupported schema const or enum value \{"b":1\}/);
  assert.throws(() => compile(block({ properties: { kind: { enum: 'abc' } } })), /schema enum at #\/definitions\/blocks\/note\/properties\/kind is not an array/);
  assert.doesNotThrow(() => compile(block({ properties: { kind: { enum: ['a', 1, true, null] } } })));
  assert.throws(() => compile(block({ properties: { text: { type: 'string', minLength: 1 } } })), /unsupported schema keyword minLength at #\/definitions\/blocks\/note\/properties\/text/);
  for (const key of ['items', 'not', 'if', 'then', 'additionalProperties']) {
    assert.throws(() => compile(block({ [key]: { format: 'uri' } })), new RegExp(`unsupported schema keyword format at #/definitions/blocks/note/${key}`));
  }
  assert.throws(() => compile(block({ anyOf: [{ type: 'string' }, { format: 'uri' }] })), /unsupported schema keyword format at #\/definitions\/blocks\/note\/anyOf\/1/);
  assert.throws(() => compile(block({ properties: { text: true } })), /schema at #\/definitions\/blocks\/note\/properties\/text is not an object/);
  assert.throws(() => compile({ ...tiny, allOf: [{ $ref: '#/definitions/blocks/missing' }] }), /\$ref #\/definitions\/blocks\/missing does not resolve/);
  const inherited = Object.create({ note: { type: 'object' } });
  assert.throws(() => compile({ allOf: [{ $ref: '#/definitions/note' }], definitions: inherited }), /\$ref #\/definitions\/note does not resolve/);
  assert.doesNotThrow(() => compile(schema));
});

// A chart whose series item carries an open field nested so that the whole doc
// is `total` JSON levels deep: the doc 1, blocks 2, chart 3, series 4, item 5.
const chartAt = (total) => {
  let x = [];
  for (let i = 6; i < total; i++) x = [x];
  return { blocks: [{ type: 'chart', kind: 'line', series: [{ label: 's', points: [1], x }] }] };
};
const firstPast = '/blocks/0/series/0/x' + '/0'.repeat(MAX_VALUE_DEPTH + 1 - 6);

test(`a value ${MAX_VALUE_DEPTH} JSON levels deep passes, and one level more is too_deep at the first level past it`, () => {
  assert.equal(MAX_VALUE_DEPTH, 1000);
  assert.deepEqual(validate(chartAt(MAX_VALUE_DEPTH)), { ok: true });
  assert.deepEqual(validate(chartAt(MAX_VALUE_DEPTH + 1)), {
    ok: false,
    errors: [{ code: 'too_deep', path: firstPast, message: `values nest deeper than ${MAX_VALUE_DEPTH} levels` }],
  });
});

test('a value 8,000 levels deep is too_deep, without a throw, and the doc it names can still be written as JSON', () => {
  const result = validate(chartAt(8000));
  assert.deepEqual(result.errors.map((e) => `${e.code} ${e.path}`), [`too_deep ${firstPast}`]);
  assert.doesNotThrow(() => JSON.stringify(result));
  const em = (n) => {
    let node = { type: 'text', value: 'x' };
    for (let i = 0; i < n; i++) node = { type: 'em', children: [node] };
    return { blocks: [{ type: 'paragraph', content: [node] }] };
  };
  assert.deepEqual(validate(em(8000)).errors.map((e) => e.code), ['too_deep']);
  const bare = (n) => [{ type: 'chart', series: [{ x: JSON.parse('['.repeat(n) + ']'.repeat(n)) }] }];
  assert.deepEqual(validate(bare(MAX_VALUE_DEPTH - 4)), { ok: true });
  assert.deepEqual(validate(bare(MAX_VALUE_DEPTH - 3)).errors.map((e) => e.code), ['too_deep']);
  const loop = { label: 's' };
  loop.self = loop;
  assert.deepEqual(validate({ blocks: [{ type: 'chart', series: [loop] }] }).errors.map((e) => e.code), ['too_deep']);
});

// The deepest container sits at doc level n: an array holding a number or a
// string, or an object. In the chart: the doc 1, blocks 2, chart 3, series 4, item 5, x 6.
const deepestAt = (n, holds) => {
  let x = holds === 'object' ? { k: 'v' } : [holds === 'number' ? 1 : 's'];
  for (let level = n; level > 6; level--) x = [x];
  return { blocks: [{ type: 'chart', kind: 'line', series: [{ label: 's', points: [1], x }] }] };
};

test(`a doc whose deepest container sits at level ${MAX_VALUE_DEPTH} is ok whether it holds a number or a string or is an object; one level more is too_deep`, () => {
  for (const holds of ['number', 'string', 'object']) {
    assert.equal(walkDepth(deepestAt(MAX_VALUE_DEPTH, holds)), MAX_VALUE_DEPTH, holds);
    assert.deepEqual(validate(deepestAt(MAX_VALUE_DEPTH, holds)), { ok: true }, holds);
    const past = validate(deepestAt(MAX_VALUE_DEPTH + 1, holds)).errors;
    assert.deepEqual(past.map((e) => `${e.code} ${e.path}`), [`too_deep /blocks/0/series/0/x${'/0'.repeat(MAX_VALUE_DEPTH + 1 - 6)}`], holds);
  }
});

test('walkDepth counts arrays and objects only, from level 1, does not enter past the limit, and builds paths only for onTooDeep', () => {
  assert.deepEqual([1, 's', null, [], {}, [1, 's'], { a: [1, 's', {}] }].map((v) => walkDepth(v)), [0, 0, 0, 1, 1, 1, 3]);
  assert.equal(walkDepth([[[]]], { limit: 3 }), 3);
  assert.equal(walkDepth([[[[]]]], { limit: 2 }), 3, 'capped at limit + 1');
  const paths = [];
  assert.equal(walkDepth({ 'a/b': [[1]], '~': [[]], c: [] }, { limit: 2, onTooDeep: (p) => paths.push(p) }), 3);
  assert.deepEqual(paths, ['/a~1b/0', '/~0/0'], 'in document order, escaped');
  const inner = [[[]]];
  assert.equal(walkDepth({ x: inner, y: [] }, { skip: new Set([inner]) }), 2);
  const expand = (v) => (typeof v === 'string' ? [JSON.parse(v)] : []);
  assert.equal(walkDepth({ s: '[[1]]' }, { expand }), 3, 'the decoded value takes the string\'s place');
  assert.equal(walkDepth({ s: '[[1]]' }), 1);
  const loop = {};
  loop.self = loop;
  const cycle = [];
  assert.equal(walkDepth(loop, { onTooDeep: (p) => cycle.push(p) }), MAX_VALUE_DEPTH + 1);
  assert.deepEqual(cycle, ['/self'.repeat(MAX_VALUE_DEPTH)]);
  assert.equal(walkDepth(JSON.parse('['.repeat(100_000) + ']'.repeat(100_000))), MAX_VALUE_DEPTH + 1);
});

test(`100,000 too_deep siblings give the first ${MAX_ERRORS} errors and more: 99,000, fast and small`, () => {
  // About 300 KB of JSON: one array at level MAX_VALUE_DEPTH holding 100,000 empty arrays.
  let x = Array.from({ length: 100_000 }, () => []);
  for (let level = MAX_VALUE_DEPTH; level > 6; level--) x = [x];
  const doc = { blocks: [{ type: 'chart', kind: 'line', series: [{ label: 's', points: [1], x }] }] };
  const started = threadCpu();
  const result = validate(doc);
  withinBudget(1000, threadMicrosSince(started), '100,000 too_deep siblings');
  assert.equal(MAX_ERRORS, 1000);
  assert.equal(result.errors.length, MAX_ERRORS);
  assert.equal(result.more, 100_000 - MAX_ERRORS);
  assert.deepEqual(Object.keys(result), ['ok', 'errors', 'more']);
  const first = `/blocks/0/series/0/x${'/0'.repeat(MAX_VALUE_DEPTH - 6)}`;
  assert.deepEqual([result.errors[0].path, result.errors.at(-1).path], [`${first}/0`, `${first}/${MAX_ERRORS - 1}`]);
  assert.ok(JSON.stringify(result).length < 3_000_000, `${JSON.stringify(result).length} bytes`);
});

test(`exactly ${MAX_ERRORS} errors carry no more; one past it is more: 1`, () => {
  assert.deepEqual(Object.keys(validate({ blocks: Array(MAX_ERRORS).fill(5) })), ['ok', 'errors']);
  const over = validate({ blocks: Array(MAX_ERRORS + 1).fill(5) });
  assert.deepEqual([over.errors.length, over.more, over.errors.at(-1).path], [MAX_ERRORS, 1, `/blocks/${MAX_ERRORS - 1}`]);
});

test('a list item with 200,000 children validates without overflowing the stack, valid or not', () => {
  const item = (child) => ({ type: 'bulletList', items: [{ text: 'i', children: Array.from({ length: 200_000 }, child) }] });
  assert.deepEqual(validate({ blocks: [item((_, i) => ({ id: `b${i}`, type: 'paragraph', text: 'x' }))] }), { ok: true });
  const bad = validate({ blocks: [item(() => 5)] });
  assert.deepEqual([bad.errors.length, bad.errors[0].code], [MAX_ERRORS, 'block_not_object']);
});

test('a hole in a sparse blocks or children array is refused like the null JSON writes for it', () => {
  const codesAt = (r) => r.errors.map((e) => [e.code, e.path]);
  assert.deepEqual(codesAt(validate({ blocks: new Array(1) })), [['block_not_object', '/blocks/0']]);
  assert.deepEqual(codesAt(validate([, ])), [['block_not_object', '/0']]);
  const list = { type: 'bulletList', items: [{ text: 'i', children: new Array(1) }] };
  assert.deepEqual(codesAt(validate({ blocks: [list] })), [['block_not_object', '/blocks/0/items/0/children/0']]);
});

test('holes never read inherited array indices and large gaps still count every error', () => {
  let reads = 0;
  const prototype = Object.create(Array.prototype, {
    0: { get() { reads++; return { type: 'paragraph' }; } },
  });
  const children = Object.setPrototypeOf(new Array(2), prototype);
  Object.defineProperty(children, '1', { value: { type: 'paragraph' } });
  assert.deepEqual(errorsAt(validate([{ type: 'section', blocks: children }])), [['block_not_object', '/0/blocks/0']]);
  assert.equal(reads, 0);

  const empty = new Array(0xffffffff);
  const result = validate([{ type: 'list', items: [{ children: empty }] }]);
  assert.equal(result.errors.length, MAX_ERRORS);
  assert.equal(result.errors.at(-1).path, `/0/items/0/children/${MAX_ERRORS - 1}`);
  assert.equal(result.more, empty.length - MAX_ERRORS);
  assert.equal(walkDepth({ rows: empty }), 2);
});

test('messages about functions never run toJSON', () => {
  const value = Object.assign(() => {}, { toJSON() { throw new Error('toJSON'); } });
  assert.deepEqual(errorsAt(validate([{ type: 'paragraph', text: value }])), [['wrong_field_type', '/0/text']]);
});

test('a not_a_doc message ends with what it got: the value shown, or none', () => {
  const message = (doc) => {
    const { ok, errors } = validate(doc);
    assert.equal(ok, false);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'not_a_doc');
    return errors[0].message;
  };
  assert.match(message('x'), / got "x"$/);
  assert.match(message(undefined), / got none$/);
  assert.match(message({}), / got none$/);
  assert.match(message({ blocks: {} }), / got an object$/);
});
