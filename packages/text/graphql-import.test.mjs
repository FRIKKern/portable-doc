// SPDX-License-Identifier: Apache-2.0
// fromGraphql reads a GraphQL schema (graphql-import.js): the root types first, then the rest under headings
// by kind, A to Z; fields, input fields, enum values and directive arguments as tables, union members as a
// list, a named type a link to its heading; extend forms merged; a query document refused with a notice;
// { } < > in the schema's text kept as text; and hostile schemas cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { NOT_A_SCHEMA, SYNTAX, fromGraphql } from './graphql-import.js';

const SCHEMA = `
schema { query: Query mutation: Mutation }

"""
The books in a **library**.
"""
type Query {
  "One book by its id."
  book(id: ID!): Book
  books(first: Int = 10, tags: [String!] = ["new", "old"]): [Book!]!
}

type Mutation {
  addBook(input: BookInput!): Book
}

"Anything with an id."
interface Node {
  id: ID!
}

type Book implements Node & Titled {
  id: ID!
  title: String!
  isbn: String @deprecated(reason: "Use \\"code\\".")
}

interface Titled { title: String! }

union Item = | Book | Shelf

type Shelf { books: [[Book]!] }

enum Genre {
  "Made up."
  FICTION
  POETRY @deprecated
}

input BookInput {
  title: String!
  genre: Genre = FICTION
}

scalar Date @specifiedBy(url: "https://tools.ietf.org/html/rfc3339")

scalar Evil @specifiedBy(url: "javascript:alert(1)")

"""Cost of a field."""
directive @cost(weight: Int!) repeatable on FIELD_DEFINITION | OBJECT

# a comment
extend type Book { genre: Genre }
extend enum Genre { DRAMA }
`;

// The doc's blocks in short: a heading as `#.. text {id}`, a table as its rows of cell words with links as
// [name](href), a list as its items.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}${b.id ? ` {${b.id}}` : ''}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content);

test('a schema with roots, objects, an interface, a union, an enum, an input, scalars, a directive and extend forms imports to its sections, tables and links', () => {
  const { doc, notices } = fromGraphql(SCHEMA, undefined, { title: 'library' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'library');
  assert.deepEqual(doc.blocks.map(short), [
    '# Root types',
    '## Query {Query}',
    'The books in a library.',
    ['Field | Arguments | Type | Description', 'book | id: ID! | [Book](#Book) | One book by its id.', 'books | first: Int = 10, tags: [String!] = ["new", "old"] | [[Book](#Book)!]! | '],
    '## Mutation {Mutation}',
    ['Field | Arguments | Type | Description', 'addBook | input: [BookInput](#BookInput)! | [Book](#Book) | '],
    '# Objects',
    '## Book {Book}',
    'Implements: [Node](#Node), [Titled](#Titled)',
    ['Field | Arguments | Type | Description', 'id |  | ID! | ', 'title |  | String! | ', 'isbn |  | String | Deprecated: Use "code".', 'genre |  | [Genre](#Genre) | '],
    '## Shelf {Shelf}',
    ['Field | Arguments | Type | Description', 'books |  | [[[Book](#Book)]!] | '],
    '# Interfaces',
    '## Node {Node}',
    'Anything with an id.',
    ['Field | Arguments | Type | Description', 'id |  | ID! | '],
    '## Titled {Titled}',
    ['Field | Arguments | Type | Description', 'title |  | String! | '],
    '# Unions',
    '## Item {Item}',
    'One of:',
    ['- [Book](#Book)', '- [Shelf](#Shelf)'],
    '# Enums',
    '## Genre {Genre}',
    ['Value | Description', 'FICTION | Made up.', 'POETRY | Deprecated: No longer supported', 'DRAMA | '],
    '# Inputs',
    '## BookInput {BookInput}',
    ['Field | Type | Default | Description', 'title | String! |  | ', 'genre | [Genre](#Genre) | FICTION | '],
    '# Scalars',
    '## Date {Date}',
    'Specified by: [https://tools.ietf.org/html/rfc3339](https://tools.ietf.org/html/rfc3339)',
    '## Evil {Evil}',
    'Specified by: javascript:alert(1)',
    '# Directives',
    '## @cost {directive-cost}',
    'Cost of a field.',
    'Repeatable, on: FIELD_DEFINITION, OBJECT',
    ['Argument | Type | Default | Description', 'weight | Int! |  | '],
  ]);
  // The type's description is Markdown: its ** are a mark, not text.
  assert.equal(JSON.stringify(doc.blocks[2]).includes('**'), false);
  // The file is taken by its endings.
  for (const name of ['api.graphql', 'api.graphqls', 'api.gql']) assert.equal(formatOf(name, SCHEMA)?.id, 'graphql', name);
  assert.equal(formatOf('api.gql', SCHEMA).read(SCHEMA, { name: 'api.gql' }).doc.title, 'api');
});

test('a query document is refused with a notice: this reads schemas only', () => {
  for (const text of ['query Books { books { title } }', '{ books { title } }', 'fragment F on Book { title }', 'mutation { addBook(input: {title: "x"}) { id } }']) {
    const { doc, notices, failure } = fromGraphql(text);
    assert.equal(doc, null, text);
    assert.deepEqual(notices.map((n) => n.code), [NOT_A_SCHEMA], text);
    assert.match(failure.message, /this reads schemas only/, text);
  }
});

test('{ } < > in descriptions stay text, and text the reader stops at gives a notice with what came before kept', () => {
  const text = '"Holds {x} and <b>y</b>."\ntype A {\n  "Use <script>alert(1)</script> {{ here }}"\n  f: String\n}\nenum E { "<i>{v}</i>" V }\ntype B { f(: Int }\n';
  const { doc, notices } = fromGraphql(text);
  assert.ok(validate(doc).ok);
  const cells = doc.blocks.filter((b) => b.type === 'table').map(short);
  assert.deepEqual(cells, [['Field | Arguments | Type | Description', 'f |  | String | Use <script>alert(1)</script> {{ here }}'], ['Value | Description', 'V | <i>{v}</i>']]);
  for (const b of doc.blocks.filter((x) => x.type === 'table')) for (const row of b.rows) for (const c of row) assert.ok(c.every((n) => n.type === 'text' || n.type === 'link'));
  assert.ok(JSON.stringify(doc.blocks).includes('{x}'));
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[SYNTAX, 7]]);
  assert.ok(doc.blocks.some((b) => b.type === 'heading' && b.id === 'B'));
});

test('100,000 nested list types, an unclosed """ of 1 MB, 50,000 types and 20,000 nested ( end with the budget notice, each under 1 s', () => {
  const CASES = {
    lists: `type Q { f: ${'['.repeat(100_000)}Int${']'.repeat(100_000)} }`,
    unclosed: `type Q { f: Int }\n"""${'x'.repeat(1_000_000)}`,
    types: Array.from({ length: 50_000 }, (_, i) => `"Type ${i}." type T${i} { f(a: Int = 1): T${i + 1} }`).join('\n'),
    args: `type Q { f${'('.repeat(20_000)}a: Int${')'.repeat(20_000)}: Int }`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromGraphql(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this schema was not read: the import's work budget ran out.", name);
  }
  // Under the default budget the deep ones still end in time, the 1 MB string and the ( with a syntax notice.
  for (const name of ['lists', 'unclosed', 'args']) assert.ok(validate(underBudget(1000, () => fromGraphql(CASES[name])).doc).ok, name);
});
