// SPDX-License-Identifier: Apache-2.0
// A GraphQL schema (SDL). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromGraphql } from '../graphql-import.js';

export const format = {
  order: 262,
  id: 'graphql',
  name: 'GraphQL schema',
  ends: ['graphql', 'graphqls', 'gql'],
  browser: true,
  read: (text, { name, limits } = {}) => fromGraphql(text, limits, { title: stem(name) }),
  help: `A GraphQL schema (.graphql, .graphqls or .gql SDL; convert --from graphql) imports as an API reference doc: the
root types (Query, Mutation, Subscription, or those the schema block names) first, then objects, interfaces,
unions, enums, inputs, scalars and directives A to Z, each a heading with its description (Markdown) and what it
implements; fields as a table of name, arguments (name: Type = default), type and description with any
@deprecated reason, enum values as a table and union members as a list, each named type a link to its heading.
extend forms are merged into their type. A query document is refused: this reads schemas only.`,
  sample: '"""A library."""\ntype Query {\n  "One book by its id."\n  book(id: ID!): Book\n}\n\ntype Book {\n  title: String!\n  tags: [String!]!\n}\n',
};
