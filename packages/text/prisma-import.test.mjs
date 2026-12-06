// SPDX-License-Identifier: Apache-2.0
// fromPrisma reads a Prisma schema (prisma-import.js): datasource and generator providers kept with their urls
// dropped, a heading per model, view and composite type with a fields table, relations as links to Model.field,
// block attributes as a list and enums with values tables; /// comments as descriptions; { } < > in comments kept
// as text; and hostile schemas cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { SYNTAX, fromPrisma } from './prisma-import.js';

const SCHEMA = `// A header comment: dropped.
datasource db {
  provider = "postgresql"
  url      = env("SECRET_DATABASE_URL")
}

generator client {
  provider = "prisma-client-js"
}

/// Someone who writes.
model User {
  id      Int      @id @default(autoincrement())
  /// Where to write to them.
  email   String   @unique @db.VarChar(255)
  name    String?
  role    Role     @default(USER)
  posts   Post[]
  profile Profile?
  address Address?
}

model Profile {
  id     Int    @id @default(autoincrement())
  bio    String @default("")
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  userId Int    @unique
}

model Post {
  id       Int      @id @default(autoincrement())
  title    String
  tags     String[]
  status   Status   @default(DRAFT)
  author   User     @relation(fields: [authorId], references: [id])
  authorId Int      @map("author_id")

  @@unique([authorId, title])
  @@index([status])
  @@map("posts")
}

/// A postal address, kept inside the user.
type Address {
  street String
  city   String
}

view UserInfo {
  id    Int    @unique
  email String
}

enum Role {
  USER
  /// Can do anything.
  ADMIN @map("admin")
}

enum Status {
  DRAFT
  PUBLISHED
}
`;

// The doc's blocks in short: a heading as `#.. text {id}`, a table as its rows of cell words with links as [words](href), a list as its items.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}${b.id ? ` {${b.id}}` : ''}`
  : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | '))
  : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`)
  : words(b.content);
const FIELDS = 'Field | Type | Optional | List | Default | Key | Attributes | Description';
const VALUES = 'Value | Database name | Description';

test('a schema with a datasource, a generator, related models, a composite type, a view and enums imports to its headings, tables, links and descriptions', () => {
  const { doc, notices } = fromPrisma(SCHEMA, undefined, { title: 'schema' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'schema');
  assert.deepEqual(doc.blocks.map(short), [
    'Datasource db: postgresql',
    'Generator client: prisma-client-js',
    '# Models',
    '## User {User}',
    'Someone who writes.',
    [
      FIELDS,
      'id | Int |  |  | autoincrement() | id |  | ',
      'email | String |  |  |  | unique | @db.VarChar(255) | Where to write to them.',
      'name | String | yes |  |  |  |  | ',
      'role | [Role](#Role) |  |  | USER |  |  | ',
      'posts | [Post](#Post) |  | yes |  |  |  | ',
      'profile | [Profile](#Profile) | yes |  |  |  |  | ',
      'address | [Address](#Address) | yes |  |  |  |  | ',
    ],
    '## Profile {Profile}',
    [
      FIELDS,
      'id | Int |  |  | autoincrement() | id |  | ',
      'bio | String |  |  | "" |  |  | ',
      'user | [User](#User) |  |  |  | relation → [User.id](#User) | @relation(fields: [userId], references: [id], onDelete: Cascade) | ',
      'userId | Int |  |  |  | unique |  | ',
    ],
    '## Post {Post}',
    [
      FIELDS,
      'id | Int |  |  | autoincrement() | id |  | ',
      'title | String |  |  |  |  |  | ',
      'tags | String |  | yes |  |  |  | ',
      'status | [Status](#Status) |  |  | DRAFT |  |  | ',
      'author | [User](#User) |  |  |  | relation → [User.id](#User) | @relation(fields: [authorId], references: [id]) | ',
      'authorId | Int |  |  |  |  | @map("author_id") | ',
    ],
    ['- @@unique([authorId, title])', '- @@index([status])', '- @@map("posts")'],
    '## Address (type) {Address}',
    'A postal address, kept inside the user.',
    [FIELDS, 'street | String |  |  |  |  |  | ', 'city | String |  |  |  |  |  | '],
    '## UserInfo (view) {UserInfo}',
    [FIELDS, 'id | Int |  |  |  | unique |  | ', 'email | String |  |  |  |  |  | '],
    '# Enums',
    '## Role {Role}',
    [VALUES, 'USER |  | ', 'ADMIN | admin | Can do anything.'],
    '## Status {Status}',
    [VALUES, 'DRAFT |  | ', 'PUBLISHED |  | '],
  ]);
  // The datasource url is dropped, never read: neither its env() name nor the word url is in the doc.
  assert.equal(JSON.stringify(doc).includes('SECRET_DATABASE_URL'), false);
  assert.equal(JSON.stringify(doc).includes('env('), false);
  // The file is taken by its ending and titled by its name.
  assert.equal(formatOf('schema.prisma', SCHEMA)?.id, 'prisma');
  assert.equal(formatOf('schema.prisma', SCHEMA).read('model A {\n  id Int @id\n}\n', { name: 'db/schema.prisma' }).doc.title, 'schema');
});

test('{ } < > in /// comments and defaults stay text, and text the reader stops at gives a notice with what came before kept', () => {
  const text = '/// Holds {x} and <b>y</b>.\nmodel A {\n  /// Use <script>alert(1)</script> {{ here }}\n  f String @default("<i>{}</i>")\n}\nmodel B {\n  g\n}\n';
  const { doc, notices } = fromPrisma(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short).slice(0, 4), ['# Models', '## A {A}', 'Holds {x} and <b>y</b>.', [FIELDS, 'f | String |  |  | "<i>{}</i>" |  |  | Use <script>alert(1)</script> {{ here }}']]);
  for (const b of doc.blocks) for (const node of b.type === 'table' ? b.rows.flat(2) : (b.content ?? [])) assert.equal(node.type, 'text');
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[SYNTAX, 8]]);
});

test('100,000 models, an unclosed { of 1 MB, 20,000 nested ( in one @default and an unclosed """ string end with the budget notice, each under 1 s', () => {
  const CASES = {
    models: Array.from({ length: 100_000 }, (_, i) => `model M${i} {\n  id Int @id\n}\n`).join(''),
    unclosed: `model A {\n${'  f Int\n'.repeat(125_000)}`,
    nested: `model A {\n  id Int @default(${'('.repeat(20_000)}1${')'.repeat(20_000)})\n}\n`,
    string: `model A {\n  s String @default("""${'x'.repeat(1_000_000)}\n}\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPrisma(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  // Under the default budget they still end in time: the many and the unclosed with the budget notice, the
  // string with a syntax notice, and the 20,000 balanced ( read whole, its default kept as written.
  for (const [name, code] of [['models', 'import_work_spent'], ['unclosed', 'import_work_spent'], ['string', SYNTAX], ['nested', undefined]]) {
    const { doc, notices } = underBudget(1000, () => fromPrisma(CASES[name]));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, code, name);
  }
});
