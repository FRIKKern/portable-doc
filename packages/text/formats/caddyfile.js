// SPDX-License-Identifier: Apache-2.0
// A Caddyfile, read as text: caddy is never run, no import is read and no address is contacted. No other format ends in .caddyfile, so it needs no root rule. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCaddyfile } from '../caddyfile-import.js';

export const format = {
  order: 265,
  id: 'caddyfile',
  name: 'Caddyfile',
  ends: ['caddyfile'],
  browser: true,
  read: (text, { name, limits } = {}) => fromCaddyfile(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') || undefined : undefined }),
  help: `A Caddyfile (a .caddyfile, or a file named Caddyfile with --from caddyfile) imports as a site reference doc
titled by its file name, read as text: caddy is never run, no import is read and no upstream is contacted. The
global options block as a table; (snippet) blocks as a list with their directives; import lines named, never
read; per site block a heading of its addresses, a Routes table in written order (matcher, directive, target:
reverse_proxy upstreams, the file_server root, redir, respond, handle_path; note), its @matchers and its tls
settings. dns tokens, basicauth hashes and key, token, secret or password values are shown as (hidden).`,
  sample: '{\n\temail admin@example.com\n}\n\nexample.com {\n\troot * /srv/site\n\t@api path /api/*\n\treverse_proxy @api localhost:8080\n\tfile_server\n}\n',
};
