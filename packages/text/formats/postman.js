// SPDX-License-Identifier: Apache-2.0
// A Postman collection (v2.0 or v2.1 JSON): a .json file only when its info.schema names a getpostman.com collection v2.0 or v2.1 schema, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { hidesByOwnRules } from '../hides-keys.js';
import { fromPostman, postmanRoot } from '../postman-import.js';

export const format = {
  order: 246,
  id: 'postman',
  name: 'Postman collection (v2.1)',
  // Its own ending first (shop.postman_collection), which convert --from postman names its input by; a .json file only by its root.
  ends: ['postman_collection', 'json'],
  root: (text, end) => end === 'postman_collection' || postmanRoot(text),
  browser: true,
  read: hidesByOwnRules((text, { name, limits } = {}) => fromPostman(text, limits, { title: stem(name) })),
  help: `A Postman collection (v2.0 or v2.1: a .json whose info.schema is a schema.getpostman.com collection schema;
--from postman) imports as an API usage doc: the collection's name as the title and its description (Markdown) as
the intro, then its auth type and variables; each folder a heading nested as in Postman (at most six levels) with
its description, auth type and variables; each request a heading with its description, an api-endpoint block
(method, URL with {{variables}} kept as written, query and path params), its headers as a table, its body (raw as
code, a form as a table) and its auth by type only; then each saved response as an example, its status and its
body cut at 4 KB. Authorization, Cookie and any header, param, form field, JSON key or variable whose name holds
key, token, secret, password or auth show as (hidden). Pre-request and test scripts are counted only. Nothing is
sent, run or evaluated, and no other file is read.`,
  sample: '{"info": {"name": "Shop API", "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"}, "item": [{"name": "List items", "request": {"method": "GET", "url": {"raw": "{{base}}/items?api_key=abc", "host": ["{{base}}"], "path": ["items"], "query": [{"key": "api_key", "value": "abc"}]}, "header": [{"key": "Accept", "value": "application/json"}]}}]}',
};
