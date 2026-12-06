// SPDX-License-Identifier: Apache-2.0
// A Protocol Buffers definition (.proto, proto2 or proto3). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromProto } from '../proto-import.js';

export const format = {
  order: 263,
  id: 'proto',
  name: 'Protocol Buffers',
  ends: ['proto'],
  browser: true,
  read: (text, { name, limits } = {}) => fromProto(text, limits, { title: stem(name) }),
  help: `A Protocol Buffers definition (.proto, proto2 or proto3; convert --from proto) imports as an API reference doc
titled by its package (else the file name): its syntax and imports (listed by name, never read), then a heading
per service with its rpcs as a table (name, request, response, streaming, description), a heading per message,
nested ones by their dotted name, with its fields as a table (number, name, type, label, description) and its
reserved numbers, and a heading per enum with its values. map<K, V> and oneof groups are kept; option lines are
dropped. The comment right before a definition is its description, and a type defined in the file links to its heading.`,
  sample: 'syntax = "proto3";\npackage library;\n\n// A book.\nmessage Book {\n  string title = 1;\n  repeated string tags = 2;\n}\n',
};
