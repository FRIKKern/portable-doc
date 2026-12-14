// SPDX-License-Identifier: Apache-2.0
// A SQL schema file (CREATE TABLE statements). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromSql } from '../sql-import.js';

export const format = {
  order: 263,
  id: 'sql',
  name: 'SQL schema',
  ends: ['sql'],
  browser: true,
  read: (text, { name, limits } = {}) => fromSql(text, limits, { title: stem(name) }),
  help: `A SQL schema (.sql; convert --from sql) imports as a database reference doc: CREATE TABLE statements in
PostgreSQL, MySQL or SQLite form, each table a heading (schema.table) with its description, a columns table of
name, type, null, default, key (PK, UK, FK to table.column, a link to that table) and description, and its
indexes as a list. Descriptions come from COMMENT ON, MySQL COMMENT and -- lines right above a table or column.
Every other statement (INSERT, CREATE FUNCTION, ALTER TABLE and the like) is skipped with one notice per kind,
never run.`,
  sample: "-- People who sign in.\nCREATE TABLE users (\n  id serial PRIMARY KEY,\n  email varchar(255) NOT NULL UNIQUE\n);\n\nCREATE TABLE posts (\n  id serial PRIMARY KEY,\n  author_id integer NOT NULL REFERENCES users (id),\n  body text DEFAULT ''\n);\n",
};
