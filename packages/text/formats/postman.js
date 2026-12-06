// SPDX-License-Identifier: Apache-2.0
// A Postman collection in JSON (schema v2.0 or v2.1): a .json file only when its info.schema names a getpostman.com collection v2.0 or v2.1 schema, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromPostman, postmanRoot } from '../postman-import.js';

export const format = {
  order: 247,
  id: 'postman',
  name: 'Postman collection (v2.1)',
  // Its own ending first (a Postman export is named x.postman_collection.json); a .json file only by its root.
  ends: ['postman_collection', 'json'],
  root: (text, end) => end === 'postman_collection' || postmanRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromPostman(text, limits, { title: stem(name) }),
  help: `A Postman collection (a .json whose info.schema names a getpostman.com collection v2.0 or v2.1 schema)
imports as an API usage doc: info's name as the title and its description (Markdown) as the intro, then the
collection's auth by type and its variables as a table; each folder a heading nested as in Postman (at most six
levels) with its description, auth and variables; each request a heading with its description, an api-endpoint
block (method and URL, {{variables}} kept as written, and its query params), its headers as a table, its body
(raw as code, a form as a table, GraphQL as code) and its auth by type only; each saved response as an example
with its status and body (cut at 4 kB). Authorization, Cookie and any header, param, form field, JSON key or
variable whose name holds key, token, secret, password or auth show as (hidden). Scripts are counted only.
Nothing is sent, run or evaluated, and no other file is read.`,
  sample: '{"info": {"name": "Shop API", "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"}, "item": [{"name": "List items", "request": {"method": "GET", "header": [{"key": "X-Api-Key", "value": "abc"}], "url": {"raw": "{{base}}/items?page=1", "host": ["{{base}}"], "path": ["items"], "query": [{"key": "page", "value": "1"}]}}}]}',
};
