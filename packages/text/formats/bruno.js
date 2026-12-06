// SPDX-License-Identifier: Apache-2.0
// A Bruno request file (.bru), read as text: no request is sent, no script or variable is evaluated and no named file is read. No other format ends in .bru, so it needs no root rule. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromBruno } from '../bruno-import.js';

export const format = {
  order: 266,
  id: 'bruno',
  name: 'Bruno request file',
  ends: ['bru'],
  browser: true,
  read: (text, { name, limits } = {}) => fromBruno(text, limits, { title: stem(name) }),
  help: `A Bruno request file (.bru; convert --from bruno) imports as an API usage doc titled by its meta name (else
the file name), read as text: no request is sent, no script or variable is evaluated and no named file is read.
The docs block (Markdown) is the intro; then an endpoint block with the method, the URL as written and the query
and path params (a ~ disabled one marked), a Headers table, the auth block by type with its values hidden, the
body as code in its kind (json, xml, text, graphql, sparql) or a table for a form, vars blocks as tables and
assert lines as a list. Authorization, Cookie and any header, param or variable whose name holds KEY, TOKEN,
SECRET, PASSWORD or AUTH is shown as (hidden). script and tests blocks are left out with one notice, never run.`,
  sample: 'meta {\n  name: Add a user\n  type: http\n  seq: 1\n}\n\npost {\n  url: {{baseUrl}}/users\n  body: json\n  auth: none\n}\n\nheaders {\n  Accept: application/json\n}\n\nbody:json {\n  {\n    "name": "Ada"\n  }\n}\n\ndocs {\n  Adds one user.\n}\n',
};
