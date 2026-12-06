// SPDX-License-Identifier: Apache-2.0
// fromAvro reads an Apache Avro schema (avro-import.js): each named type a heading by its full name in the order
// first seen; record fields as a table with readable types (optional, list of, map of, logical types), defaults
// as JSON and docs; enums with their default; fixed sizes; named types linked; an undefined name as code with
// one notice; { } < > in the text kept as text; and hostile schemas cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { UNDEFINED, fromAvro } from './avro-import.js';
import { format } from './formats/avro.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `# ${words(b.content)} {${b.id}}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const read = (schema, limits) => fromAvro(JSON.stringify(schema), limits, { title: 'schema' });
const CUT = "The rest of this schema was not read: the import's work budget ran out.";

const ORDER = {
  type: 'record',
  name: 'Order',
  namespace: 'com.shop',
  doc: 'One order.',
  fields: [
    { name: 'id', type: 'long', doc: 'Its id' },
    { name: 'note', type: ['null', 'string'], default: null },
    { name: 'tags', type: { type: 'array', items: 'string' }, default: [] },
    { name: 'attrs', type: { type: 'map', values: 'int' } },
    { name: 'at', type: { type: 'long', logicalType: 'timestamp-millis' } },
    { name: 'price', type: { type: 'bytes', logicalType: 'decimal', precision: 10, scale: 2 } },
    { name: 'ship', type: { type: 'record', name: 'Address', namespace: 'com.geo', fields: [{ name: 'city', type: 'string' }] } },
    { name: 'status', type: { type: 'enum', name: 'Status', doc: 'Where it is.', symbols: ['NEW', 'SENT'], default: 'NEW' } },
    { name: 'hash', type: { type: 'fixed', name: 'Md5', size: 16 } },
    { name: 'back', type: ['null', 'com.geo.Address'] },
    { name: 'more', type: { type: 'array', items: 'Status' } },
  ],
};

test('a namespaced record with optional, list, map, logical and nested fields, an enum with a default and a fixed type', () => {
  const { doc, notices } = read(ORDER);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'schema');
  assert.deepEqual(doc.blocks.map(short), [
    '# com.shop.Order {type-com-shop-Order}',
    'One order.',
    'Record of 11 fields.',
    [
      'Field | Type | Default | Doc',
      'id | long |  | Its id',
      'note | optional string | null | ',
      'tags | list of string | [] | ',
      'attrs | map of int |  | ',
      'at | timestamp-millis |  | ',
      'price | decimal(10,2) |  | ',
      'ship | [com.geo.Address](#type-com-geo-Address) |  | ',
      'status | [com.shop.Status](#type-com-shop-Status) |  | ',
      'hash | [com.shop.Md5](#type-com-shop-Md5) |  | ',
      'back | optional [com.geo.Address](#type-com-geo-Address) |  | ',
      'more | list of [com.shop.Status](#type-com-shop-Status) |  | ',
    ],
    '# com.geo.Address {type-com-geo-Address}',
    'Record of 1 field.',
    ['Field | Type | Default | Doc', 'city | string |  | '],
    '# com.shop.Status {type-com-shop-Status}',
    'Where it is.',
    'Enum of 2 symbols, default NEW.',
    ['Symbol', 'NEW', 'SENT'],
    '# com.shop.Md5 {type-com-shop-Md5}',
    'Fixed, 16 bytes.',
  ]);
});

test('an array of two schemas reads both, the second linking the first', () => {
  const { doc, notices } = read([
    { type: 'enum', name: 'Kind', namespace: 'a', symbols: ['X'] },
    { type: 'record', name: 'Item', namespace: 'a', fields: [{ name: 'kind', type: 'Kind' }] },
  ]);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), ['# a.Kind {type-a-Kind}', 'Enum of 1 symbol.', ['Symbol', 'X'], '# a.Item {type-a-Item}', 'Record of 1 field.', ['Field | Type | Default | Doc', 'kind | [a.Kind](#type-a-Kind) |  | ']]);
});

test('a type name the file does not define stays as code with one notice, and nothing is fetched', () => {
  const real = globalThis.fetch;
  globalThis.fetch = () => assert.fail('fetched');
  try {
    const { doc, notices } = read({ type: 'record', name: 'R', fields: [{ name: 'a', type: 'com.x.Missing' }, { name: 'b', type: ['null', 'com.x.Missing'] }] });
    assert.ok(validate(doc).ok);
    assert.deepEqual(doc.blocks.at(-1).rows.map((r) => words(r[1])), ['`com.x.Missing`', 'optional `com.x.Missing`']);
    assert.deepEqual(notices.map((n) => [n.code, n.name]), [[UNDEFINED, 'com.x.Missing']]);
  } finally {
    globalThis.fetch = real;
  }
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = read({ type: 'record', name: 'R', doc: 'Use <script>{x}</script>', fields: [{ name: 'f', type: 'string', default: '<b>{y}</b>', doc: '{{ name }} or <i>' }] });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short).slice(1), ['Use <script>{x}</script>', 'Record of 1 field.', ['Field | Type | Default | Doc', 'f | string | "<b>{y}</b>" | {{ name }} or <i>']]);
});

test('the .avsc ending is Avro, and text that is no schema is refused', () => {
  assert.equal(formatOf('user.avsc', format.sample)?.id, 'avro');
  assert.match(fromAvro('not json').failure.message, /not JSON/);
  assert.match(fromAvro('42').failure.message, /not an Avro schema/);
  const { doc, notices } = format.read(format.sample, { name: 'user.avsc' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'user');
});

test('a 10,000-deep nested record, 100,000 fields, a 20,000-member union and a 5 MB doc end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const CASES = {
    deep: `${Array.from({ length: n }, (_, i) => `{"type":"record","name":"R${i}","fields":[{"name":"f","type":`).join('')}"string"${'}]}'.repeat(n)}`,
    fields: JSON.stringify({ type: 'record', name: 'Wide', fields: Array.from({ length: 100_000 }, (_, i) => ({ name: `f${i}`, type: 'int' })) }),
    union: JSON.stringify({ type: 'record', name: 'U', fields: [{ name: 'u', type: Array.from({ length: 20_000 }, (_, i) => ({ type: 'fixed', name: `F${i}`, size: 1 })) }] }),
    doc: JSON.stringify({ type: 'record', name: 'D', doc: 'x '.repeat(2_500_000), fields: [] }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromAvro(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), CUT, name);
  }
  // Under the default budget each still ends in time.
  for (const [name, text] of Object.entries(CASES)) assert.ok(validate(underBudget(1000, () => fromAvro(text)).doc).ok, name);
});
