// SPDX-License-Identifier: Apache-2.0
// An OpenRPC 1.x document (a JSON-RPC API description) in JSON: a .json file only when its root object has an openrpc key of 1.x, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromOpenRpc, openRpcRoot } from '../openrpc-import.js';

export const format = {
  order: 246,
  id: 'openrpc',
  name: 'OpenRPC document',
  // Its own ending first, which convert --from openrpc names its input by; a .json file only by its root.
  ends: ['openrpc', 'json'],
  root: (text, end) => end === 'openrpc' || openRpcRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromOpenRpc(text, limits, { title: stem(name) }),
  help: `An OpenRPC 1.x document (a .json whose root has openrpc: 1.x; convert --from openrpc) imports as a reference
doc: info's title, version and description (Markdown) first, then servers as a table (never contacted); a heading
per tag, else one Methods heading; a heading per method (its name as code) with its summary, description, params
table, result, errors table and each example pairing as json code; and each components schema as a heading with
its fields table, a $ref to one a link to it. A $ref is followed only inside the file; any other stays as text
with a notice, never read or fetched.`,
  sample: '{"openrpc": "1.2.6", "info": {"title": "Petstore", "version": "1.0"}, "methods": [{"name": "list_pets", "params": [{"name": "limit", "schema": {"type": "integer"}}], "result": {"name": "pets", "schema": {"type": "array", "items": {"type": "string"}}}}]}',
};
