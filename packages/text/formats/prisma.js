// SPDX-License-Identifier: Apache-2.0
// A Prisma schema (schema.prisma), read as text: no database is contacted and nothing is generated. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromPrisma } from '../prisma-import.js';

export const format = {
  order: 487,
  id: 'prisma',
  name: 'Prisma schema',
  ends: ['prisma'],
  // No other format ends in .prisma.
  root: (text, end) => end === 'prisma',
  browser: true,
  read: (text, { name, limits } = {}) => fromPrisma(text, limits, { title: stem(name) }),
  help: `A Prisma schema (schema.prisma; convert --from prisma) imports as a data model reference doc titled by its
file name, read as text: no database is contacted and nothing is generated. A line per datasource and generator
with its provider (url and env() are dropped, never read), then a heading per model, view and composite type with
its /// description, a fields table (field, type, optional, list, default, key: id, unique or relation to
Model.field, other attributes as written, description) and its @@ block attributes as a list, and a heading per
enum with its values (database name from @map). A type that is a model or enum in the file links to its heading.`,
  sample: 'datasource db {\n  provider = "postgresql"\n  url      = env("DATABASE_URL")\n}\n\n/// A user.\nmodel User {\n  id    Int    @id @default(autoincrement())\n  email String @unique\n  role  Role   @default(USER)\n}\n\nenum Role {\n  USER\n  ADMIN\n}\n',
};
