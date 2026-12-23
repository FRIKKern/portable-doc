// SPDX-License-Identifier: Apache-2.0
// An Insomnia v4 export in JSON: a .json file only when its root has _type "export" and __export_format 4, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { hidesByOwnRules } from '../hides-keys.js';
import { fromInsomnia, insomniaRoot } from '../insomnia-import.js';

export const format = {
  order: 246,
  id: 'insomnia',
  name: 'Insomnia export (v4)',
  // Its own ending first, which convert --from insomnia names its input by; a .json file only by its root.
  ends: ['insomnia', 'json'],
  root: (text, end) => end === 'insomnia' || insomniaRoot(text),
  browser: true,
  read: hidesByOwnRules((text, { name, limits } = {}) => fromInsomnia(text, limits, { title: stem(name) })),
  help: `An Insomnia v4 export (a .json whose root has _type "export" and __export_format 4; --from insomnia) imports
as an API usage doc: the workspace's name as the title and its description (Markdown) as the intro; each request
folder a heading nested as in Insomnia (at most six levels); each request a heading with its description, an
api-endpoint block (method and URL, {{ tags }} kept as written), its parameters and headers as tables, its body as
code (a form as a table) and its authentication by type only; then each environment's variables as a table.
Authorization, Cookie and any header, parameter, form field, JSON key or variable whose name holds key, token,
secret, password or auth show as (hidden). Cookie jars, specs and tests are counted only. Nothing is sent, run or
evaluated, and no other file is read.`,
  sample: '{"_type": "export", "__export_format": 4, "resources": [{"_id": "wrk_1", "_type": "workspace", "name": "Shop API"}, {"_id": "req_1", "_type": "request", "parentId": "wrk_1", "name": "List items", "method": "GET", "url": "{{ _.base }}/items", "parameters": [{"name": "api_key", "value": "abc"}], "headers": [{"name": "Accept", "value": "application/json"}]}]}',
};
