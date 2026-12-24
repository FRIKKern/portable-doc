// SPDX-License-Identifier: Apache-2.0
// A Bruno .bru request file, read as text: no request is sent, no script or variable is evaluated and no named file is read. No other format ends in .bru, so it needs no root rule. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromBruno } from '../bruno-import.js';
import { hidesByOwnRules } from '../hides-keys.js';

export const format = {
  order: 266,
  id: 'bruno',
  name: 'Bruno request file',
  ends: ['bru'],
  browser: true,
  read: hidesByOwnRules((text, { name, limits } = {}) => fromBruno(text, limits, { title: stem(name) })),
  help: `A Bruno .bru request file (convert --from bruno) imports as an API usage doc, read as text: no request is sent,
no script or variable is evaluated and no @file() is read. meta's name is the title and the docs block (Markdown)
the intro; then an endpoint block with the method, URL and query and path params (disabled ~ ones marked), a
headers table, Auth by its type with every value hidden, the body as code in its kind's language or a table for a
form, a table per vars block and the assert lines as a list. Authorization, Cookie and any header, param or
variable named with KEY, TOKEN, SECRET, PASSWORD or AUTH shows as (hidden). The same names hide direct string
values in JSON bodies and GraphQL variables. Invalid, ambiguous or over-budget JSON stays as written.
script and tests blocks are left out with one notice, never run.`,
  sample: 'meta {\n  name: List users\n  type: http\n}\n\nget {\n  url: https://api.example.com/users?page=1\n  body: none\n  auth: none\n}\n\nparams:query {\n  page: 1\n}\n\nheaders {\n  Accept: application/json\n}\n\nassert {\n  res.status: eq 200\n}\n\ndocs {\n  Every user, newest first.\n}\n',
};
