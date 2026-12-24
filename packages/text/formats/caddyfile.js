// SPDX-License-Identifier: Apache-2.0
// A Caddyfile, read as text: caddy is never run, no import is read and no upstream is contacted. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCaddyfile } from '../caddyfile-import.js';
import { hides } from '../hides-keys.js';

export const format = {
  order: 266,
  id: 'caddyfile',
  name: 'Caddyfile',
  ends: ['caddyfile'],
  browser: true,
  read: hides((text, { name, limits } = {}) => fromCaddyfile(text, limits, { title: (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined })),
  help: `A Caddyfile (.caddyfile, or a file named Caddyfile with --from caddyfile) imports as a site reference doc titled
by its file name, read as text: caddy is never run, no import is read (each file import is named in a list) and no
upstream is contacted. The global options block as a table, each (snippet) with its directives, and per site block
a heading from its addresses with a Matchers table (@name and what it matches), a Routes table in written order
(matcher, directive, target: proxy upstreams, file_server root, redir, respond, handle_path; note; handle and
route blocks opened) and a TLS table. The # lines right above a directive are its note. DNS provider tokens,
basicauth hashes and Authorization or Cookie header values show as (hidden). Passwords, tokens and keys show as
(hidden) where a name, an address or their shape tells them, also after header, header_up and env.`,
  sample: '{\n  email admin@example.com\n}\n\n# The site.\nexample.com {\n  reverse_proxy localhost:8080\n}\n',
};
