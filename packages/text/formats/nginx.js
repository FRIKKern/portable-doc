// SPDX-License-Identifier: Apache-2.0
// An nginx config file, read as text: nginx is never run, no include is read and no upstream is contacted. Its own ending, .nginx (a .conf through convert --from nginx), so it needs no root rule. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromNginx } from '../nginx-import.js';
import { hides } from '../hides-keys.js';

export const format = {
  order: 266,
  id: 'nginx',
  name: 'nginx config',
  ends: ['nginx'],
  browser: true,
  read: hides((text, { name, limits } = {}) => fromNginx(text, limits, { title: stem(name) })),
  help: `An nginx config file (.nginx, or a .conf with convert --from nginx) imports as a server reference doc, read
as text: nginx is never run, no include is read (each is named in a list) and no upstream is contacted.
Upstreams as a table of name, servers, balancing method and note; each server block a heading from its first
server_name (or "default server") with a facts table (listen ports and flags, names, root, index,
ssl_protocols, certificate, return) and a Locations table of match, path, what it does (proxy_pass, root or
alias, return, try_files, headers) and note. The # lines right above a directive are its note. Key files,
password files, password or secret values, Authorization, Cookie and key, token, secret or auth header values (X-Api-Key)
and a URL's user and password (proxy_pass, upstream servers) are shown as (hidden).`,
  sample: 'upstream app {\n  least_conn;\n  server 127.0.0.1:3000;\n}\n\n# The site.\nserver {\n  listen 80;\n  server_name example.com;\n  location / {\n    proxy_pass http://app;\n  }\n}\n',
};
