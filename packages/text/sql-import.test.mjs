// SPDX-License-Identifier: Apache-2.0
// fromSql reads a SQL schema (sql-import.js): PostgreSQL, MySQL and SQLite tables to headings, columns tables with
// type, null, default, key and description, foreign keys as links, indexes as lists; every other statement one
// notice per kind and never run; { } < > kept as text; and hostile schemas cut by the import's one work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { NO_TABLES, SKIPPED, SYNTAX, fromSql } from './sql-import.js';

// The doc's blocks in short: a heading as `#.. text {id}`, a table as its rows of cell words with links as [words](href), a list as its items.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}${b.id ? ` {${b.id}}` : ''}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content);
const HEAD = 'Column | Type | Null | Default | Key | Description';
const read = (text) => {
  const { doc, notices } = fromSql(text, undefined, { title: 'schema' });
  assert.ok(validate(doc).ok);
  return { blocks: doc.blocks.map(short), notices: notices.map((n) => [n.code, n.line, n.fix]) };
};
const skipped = (kind, line) => [SKIPPED, line, `${kind} statements are not read: this reads table definitions only, and nothing is run`];

test('a PostgreSQL schema imports to its tables, keys, links, indexes and comments; INSERT and CREATE FUNCTION give one notice each', () => {
  const { blocks, notices } = read(`-- People who sign in.
CREATE TABLE IF NOT EXISTS public.users (
  -- The user's id.
  id serial PRIMARY KEY,
  email varchar(255) NOT NULL UNIQUE, -- on its own line only
  name text NULL DEFAULT 'it''s me',
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  score numeric(10, 2) CHECK (score > (0 + (1)))
);

CREATE TABLE public.posts (
  id bigint GENERATED ALWAYS AS IDENTITY,
  author_id integer NOT NULL,
  tags text[] DEFAULT '{}',
  body text,
  CONSTRAINT posts_pk PRIMARY KEY (id),
  CONSTRAINT posts_author_fk FOREIGN KEY (author_id) REFERENCES public.users (id) ON DELETE CASCADE,
  CONSTRAINT posts_tag_body UNIQUE (tags, body)
);
CREATE UNIQUE INDEX posts_body_idx ON public.posts USING btree (lower(body));
CREATE INDEX ON posts (author_id);
COMMENT ON TABLE public.posts IS 'What people write.';
COMMENT ON COLUMN public.posts.body IS 'The text.';
INSERT INTO users VALUES (1, 'a; b');
INSERT INTO users VALUES (2, 'c');
CREATE OR REPLACE FUNCTION f() RETURNS int AS $$ BEGIN; DROP TABLE users; END $$ LANGUAGE plpgsql;
`);
  assert.deepEqual(blocks, [
    '# Tables',
    '## public.users {public-users}',
    'People who sign in.',
    [HEAD, "id | serial | no |  | PK | The user's id.", 'email | varchar(255) | no |  | UK | ', "name | text | yes | 'it''s me' |  | ", 'created_at | timestamp with time zone | no | now() |  | ', 'score | numeric(10, 2) |  |  |  | '],
    '## public.posts {public-posts}',
    'What people write.',
    [HEAD, 'id | bigint | no |  | PK | ', 'author_id | integer | no |  | FK → [public.users.id](#public-users) | ', "tags | text[] |  | '{}' |  | ", 'body | text |  |  |  | The text.'],
    'Indexes:',
    ['- posts_tag_body on (tags, body), unique', '- posts_body_idx on (lower(body)), unique', '- unnamed on (author_id)'],
  ]);
  assert.deepEqual(notices, [skipped('INSERT', 24), skipped('CREATE FUNCTION', 26)]);
});

test('a MySQL and a SQLite schema import to their tables, keys, links and comments', () => {
  const my = read("CREATE TABLE `users` (`id` int PRIMARY KEY);\nCREATE TABLE `orders` (\n  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,\n  `user_id` int NOT NULL COMMENT 'Who ordered',\n  `total` decimal(8,2) DEFAULT NULL,\n  `at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_user_at` (`user_id`,`at`),\n  KEY `idx_total` (`total`),\n  CONSTRAINT `fk_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)\n) ENGINE=InnoDB COMMENT='Orders placed';\nINSERT INTO `orders` VALUES (1,'it\\'s; x');\n");
  assert.deepEqual(my.blocks.slice(3), [
    '## orders {orders}',
    'Orders placed',
    [HEAD, 'id | int(11) unsigned | no |  | PK | ', 'user_id | int | no |  | FK → [users.id](#users) | Who ordered', 'total | decimal(8, 2) |  | NULL |  | ', 'at | datetime |  | CURRENT_TIMESTAMP |  | '],
    'Indexes:',
    ['- uniq_user_at on (user_id, at), unique', '- idx_total on (total)'],
  ]);
  assert.deepEqual(my.notices, [skipped('INSERT', 12)]);
  const lite = read('PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\nCREATE TABLE "users" (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, note);\nCREATE TABLE notes (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), body TEXT DEFAULT (\'x\'));\nCOMMIT;\n');
  assert.deepEqual(lite.blocks, [
    '# Tables',
    '## users {users}',
    [HEAD, 'id | INTEGER | no |  | PK | ', 'name | TEXT | no |  |  | ', 'note |  |  |  |  | '],
    '## notes {notes}',
    [HEAD, 'id | INTEGER | no |  | PK | ', 'user_id | INTEGER |  |  | FK → [users.id](#users) | ', "body | TEXT |  | ('x') |  | "],
  ]);
  assert.deepEqual(lite.notices.map((n) => n[2].split(' ')[0]), ['PRAGMA', 'BEGIN', 'COMMIT']);
  // The file is taken by its ending; a file with no CREATE TABLE is an empty doc and a notice.
  assert.equal(formatOf('db/schema.sql', 'SELECT 1;')?.id, 'sql');
  assert.equal(formatOf('schema.sql', '').read('CREATE TABLE t (a int);', { name: 'schema.sql' }).doc.title, 'schema');
  assert.deepEqual(read('SELECT 1;').blocks, []);
  assert.deepEqual(read('SELECT 1;').notices.map((n) => n[0]), [SKIPPED, NO_TABLES]);
});

test('{ } < > in names, comments and defaults stay text, and text the reader stops at gives a notice with what came before kept', () => {
  const { doc, notices } = fromSql("-- Holds {x} and <b>y</b>.\nCREATE TABLE \"<t>\" (\n  -- Use <script>alert(1)</script> {{ here }}\n  a text DEFAULT '<i>{v}</i>',\n  b int\n");
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), ['# Tables', '## <t> {t}', 'Holds {x} and <b>y</b>.', [HEAD, "a | text |  | '<i>{v}</i>' |  | Use <script>alert(1)</script> {{ here }}", 'b | int |  |  |  | ']]);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', `"type":"${b.type}"`].includes(n), n);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[SYNTAX, 5]]);
});

test('a 5 MB statement with no ;, 100,000 nested ( in a CHECK, an unclosed quote of 1 MB and 50,000 tables end with the budget notice, each under 1 s', () => {
  const CASES = {
    long: `CREATE TABLE t (a int DEFAULT ${'1 + '.repeat(1_250_000)}`,
    nested: `CREATE TABLE t (a int CHECK ${'('.repeat(100_000)}a > 0${')'.repeat(100_000)});`,
    unclosed: `CREATE TABLE t (a int);\nCREATE TABLE u (b text DEFAULT '${'x'.repeat(1_000_000)}`,
    tables: Array.from({ length: 50_000 }, (_, i) => `-- Table ${i}.\nCREATE TABLE t${i} (id int PRIMARY KEY, next int REFERENCES t${i + 1}(id));`).join('\n'),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromSql(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this schema was not read: the import's work budget ran out.", name);
    assert.ok(doc.blocks.some((b) => b.type === 'heading' && b.level === 2), `${name}: what was read before the cut is kept`);
  }
  // Under the default budget the nested ( are read to their end, and the 1 MB quote ends with a syntax notice.
  assert.deepEqual(underBudget(1000, () => fromSql(CASES.nested)).notices, []);
  assert.deepEqual(underBudget(1000, () => fromSql(CASES.unclosed)).notices.map((n) => n.code), [SYNTAX]);
});
