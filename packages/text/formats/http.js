// SPDX-License-Identifier: Apache-2.0
// A .http or .rest request file (VS Code REST Client, JetBrains HTTP Client), read as text: no request is sent, no script or variable is evaluated and no named file is read. No other format ends in .http or .rest, so it needs no root rule. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { hides } from '../hides-keys.js';
import { fromHttp } from '../http-import.js';

export const format = {
  order: 265,
  id: 'http',
  name: 'HTTP request file',
  ends: ['http', 'rest'],
  browser: true,
  read: hides((text, { name, limits } = {}) => fromHttp(text, limits, { title: stem(name) })),
  help: `A .http or .rest request file (VS Code REST Client, JetBrains HTTP Client; convert --from http) imports as an
API usage doc, read as text: no request is sent, no script or variable is evaluated and no named file is read.
@name = value lines become a Variables table; each ### request becomes a heading (the ### text, or METHOD URL), its
# and // comments as its description, an endpoint block with its method and URL ({{variable}} kept as written), a
headers table (Authorization and Cookie values hidden) and its body as code in the language its Content-Type
names; a < file body is named, never read. Passwords, tokens and keys show as hidden where a name, an address, a
command or their shape tells them, also in a body. So do one-time codes, PINs, login tickets and card numbers
where a name tells them. Some {{variables}} there are hidden too, but not every one that may be the secret itself:
read the doc before you share it. Response handler scripts are left out with one notice, never run.`,
  sample: '@host = https://api.example.com\n\n### List users\n# Every user, newest first.\nGET {{host}}/users\nAccept: application/json\n\n### Add a user\nPOST {{host}}/users\nContent-Type: application/json\n\n{"name": "Ada"}\n',
};
