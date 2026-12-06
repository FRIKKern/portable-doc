// SPDX-License-Identifier: Apache-2.0
// fromProto reads a Protocol Buffers definition (proto-import.js): the package as the title, services with
// their rpcs, messages with fields tables, nested types under their dotted names and enums with values
// tables, a type defined in the file a link to its heading; imports listed and never read; proto2 labels
// kept; { } < > in comments kept as text; and hostile files cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { SYNTAX, fromProto } from './proto-import.js';

const PROTO = `// Copyright header: a blank line after it, so it describes nothing.

syntax = "proto3";
package shop.v1;
import "google/protobuf/timestamp.proto";
option go_package = "example/shop";

// The shop.
service Shop {
  // One order.
  rpc GetOrder (GetOrderRequest) returns (Order);
  rpc Watch (WatchRequest) returns (stream Order) { option (google.api.http) = { get: "/v1/{id}" }; }
  rpc Chat (stream Note) returns (stream Note); // Both ways.
}

/* An order. */
message Order {
  reserved 2, 9 to 11;
  int64 id = 1;
  repeated Item items = 3 [deprecated = true];
  map<string, Item> by_sku = 4; // Items by their code.
  oneof payment {
    string card = 5;
    Cash cash = 6;
  }
  Status status = 7;
  // A line.
  message Item {
    string sku = 1;
  }
  message Cash { .shop.v1.Order order = 1; }
}
message GetOrderRequest { int64 id = 1; }
message WatchRequest {}
message Note { string text = 1; }
enum Status {
  option allow_alias = true;
  STATUS_UNSPECIFIED = 0; // Not set.
  OPEN = 1;
}
`;

// The doc's blocks in short: a heading as `#.. text {id}`, a table as its rows of cell words with links as [name](href).
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.children ? words(n.children) : n.value)).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}${b.id ? ` {${b.id}}` : ''}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const FIELDS = 'Number | Field | Type | Label | Description';

test('a proto3 file with a service, messages with repeated, map and oneof fields, a nested message, an enum and comments imports to its headings, tables and links', () => {
  const { doc, notices } = fromProto(PROTO, undefined, { title: 'shop' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'shop.v1');
  assert.deepEqual(doc.blocks.map(short), [
    'Syntax: proto3',
    'Imports: google/protobuf/timestamp.proto',
    '# Services',
    '## Shop {service-Shop}',
    'The shop.',
    [
      'RPC | Request | Response | Streaming | Description',
      'GetOrder | [GetOrderRequest](#GetOrderRequest) | [Order](#Order) |  | One order.',
      'Watch | [WatchRequest](#WatchRequest) | [Order](#Order) | server | ',
      'Chat | [Note](#Note) | [Note](#Note) | both | Both ways.',
    ],
    '# Messages',
    '## Order {Order}',
    'An order.',
    [
      FIELDS,
      '1 | id | int64 |  | ',
      '3 | items | [Item](#Order.Item) | repeated | ',
      '4 | by_sku | map<string, [Item](#Order.Item)> |  | Items by their code.',
      '5 | card | string | oneof payment | ',
      '6 | cash | [Cash](#Order.Cash) | oneof payment | ',
      '7 | status | [Status](#Status) |  | ',
    ],
    'Reserved: 2, 9 to 11',
    '### Order.Item {Order.Item}',
    'A line.',
    [FIELDS, '1 | sku | string |  | '],
    '### Order.Cash {Order.Cash}',
    [FIELDS, '1 | order | [.shop.v1.Order](#Order) |  | '],
    '## GetOrderRequest {GetOrderRequest}',
    [FIELDS, '1 | id | int64 |  | '],
    '## WatchRequest {WatchRequest}',
    '## Note {Note}',
    [FIELDS, '1 | text | string |  | '],
    '# Enums',
    '## Status {Status}',
    ['Value | Number | Description', 'STATUS_UNSPECIFIED | 0 | Not set.', 'OPEN | 1 | '],
  ]);
  // The import is a word only: it is no link, and nothing is read for it.
  assert.equal(JSON.stringify(doc).includes('"href":"google'), false);
  // The file is taken by its ending; with no package it is titled by its name.
  assert.equal(formatOf('shop.proto', PROTO)?.id, 'proto');
  assert.equal(formatOf('shop.proto', PROTO).read('message A {}', { name: 'dir/pets.proto' }).doc.title, 'pets');
});

test('a proto2 file keeps required and optional labels and drops default options, extensions and extend blocks', () => {
  const text = 'syntax = "proto2";\nmessage A {\n  required int32 a = 1;\n  optional string b = 2 [default = "x"];\n  extensions 100 to 199;\n}\nextend A { optional int32 c = 100; }\n';
  const { doc, notices } = fromProto(text, undefined, { title: 'old' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'old');
  assert.deepEqual(doc.blocks.map(short), ['Syntax: proto2', '# Messages', '## A {A}', [FIELDS, '1 | a | int32 | required | ', '2 | b | string | optional | ']]);
});

test('{ } < > in comments stay text, and text the reader stops at gives a notice with what came before kept', () => {
  const text = '// Holds {x} and <b>y</b>.\nmessage A {\n  string f = 1; // Use <script>alert(1)</script> {{ here }}\n}\nmessage B { int32 g = ; }\n';
  const { doc, notices } = fromProto(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short).slice(0, 4), ['# Messages', '## A {A}', 'Holds {x} and <b>y</b>.', [FIELDS, '1 | f | string |  | Use <script>alert(1)</script> {{ here }}']]);
  for (const b of doc.blocks) for (const node of b.type === 'table' ? b.rows.flat(2) : (b.content ?? [])) assert.equal(node.type, 'text');
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[SYNTAX, 5]]);
  assert.ok(doc.blocks.some((b) => b.type === 'heading' && b.id === 'B'));
});

test('20,000 nested message levels, an unclosed /* of 1 MB and 100,000 fields in one message end with the budget notice, each under 1 s', () => {
  const CASES = {
    nested: `${'message A {'.repeat(20_000)}${'}'.repeat(20_000)}`,
    unclosed: `message A {}\n/*${'x'.repeat(1_000_000)}`,
    fields: `message A {\n${Array.from({ length: 100_000 }, (_, i) => `  int32 f${i} = ${i + 1};`).join('\n')}\n}\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromProto(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  // Under the default budget they still end in time: the deep and the wide with the budget notice, the 1 MB comment with a syntax notice.
  for (const [name, code] of [['nested', 'import_work_spent'], ['fields', 'import_work_spent'], ['unclosed', SYNTAX]]) {
    const { doc, notices } = underBudget(1000, () => fromProto(CASES[name]));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, code, name);
  }
});
