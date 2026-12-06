// SPDX-License-Identifier: Apache-2.0
// An Apache Avro schema (.avsc). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromAvro } from '../avro-import.js';

export const format = {
  order: 470,
  id: 'avro',
  name: 'Avro schema',
  ends: ['avsc'],
  browser: true,
  read: (text, { name, limits } = {}) => fromAvro(text, limits, { title: stem(name) }),
  help: `An Apache Avro schema (.avsc: a record, enum or fixed schema, or an array of them; convert --from avro) imports
as a data reference doc: each named type, nested ones too, a heading by its full name (namespace.name) in the
order first seen, with its doc; a record's fields as a table of name, type, default (as JSON) and doc; an enum's
symbols as a table with its default; a fixed type's size. Types read as words: optional X for a union with null,
list of X, map of X, a logicalType by its name (decimal(10,2)), a named type a link to its heading. A type name
the file does not define stays as code with a notice; nothing is fetched and no schema registry is asked.`,
  sample: '{"type": "record", "name": "User", "namespace": "com.example", "doc": "A user.", "fields": [{"name": "id", "type": "long"}, {"name": "email", "type": ["null", "string"], "default": null, "doc": "Their email"}]}',
};
