// SPDX-License-Identifier: Apache-2.0
// An Insomnia v4 export in JSON: a .json file only when its root object has _type "export" and __export_format 4, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromInsomnia, insomniaRoot } from '../insomnia-import.js';

export const format = {
  order: 247,
  id: 'insomnia',
  name: 'Insomnia export',
  // A .json file only by its root; convert --from insomnia names it whatever its ending.
  ends: ['json'],
  root: (text) => insomniaRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromInsomnia(text, limits, { title: stem(name) }),
  help: `An Insomnia v4 export (a .json whose root has _type: export and __export_format: 4; convert --from insomnia)
imports as an API usage doc: the workspace's name as the title and its description first; a heading per request
folder, nested as in Insomnia (at most six levels); a heading per request with its description, an api-endpoint
block (method and url, {{ tags }} kept as text), Parameters and Headers tables, its body (form fields as a table,
else code by content type) and its authentication by type only; then each environment as a table. Authorization,
Cookie and any name holding KEY, TOKEN, SECRET, PASSWORD or AUTH show (hidden). Cookie jars, specs and tests are
left out; nothing is sent, run or read.`,
  sample: '{"_type": "export", "__export_format": 4, "resources": [{"_id": "wrk_1", "_type": "workspace", "name": "Pets"}, {"_id": "req_1", "_type": "request", "parentId": "wrk_1", "name": "List pets", "method": "GET", "url": "{{ _.base }}/pets", "parameters": [{"name": "limit", "value": "10"}]}]}',
};
