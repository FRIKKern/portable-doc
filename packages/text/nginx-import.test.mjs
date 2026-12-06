// SPDX-License-Identifier: Apache-2.0
// fromNginx reads an nginx config file (nginx-import.js): includes named and never read, upstreams with their
// balancing, a heading per server block with its facts and locations, key files and Authorization values hidden,
// { } < > in the config's text kept as text, and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { HIDDEN, INCLUDE, SYNTAX, fromNginx } from './nginx-import.js';

const CONFIG = `# Load the types.
include mime.types;

upstream backend {
  # Two app nodes.
  least_conn;
  server 10.0.0.1:8080 weight=2;
  server 10.0.0.2:8080;
}
upstream static { server unix:/run/static.sock; }

# Plain HTTP goes to HTTPS.
server {
  listen 80 default_server;
  listen [::]:80;
  server_name example.com www.example.com;
  return 301 https://$host$request_uri;
}

server {
  listen 443 ssl http2;
  server_name example.com;
  root /srv/www;
  index index.html index.htm;
  ssl_protocols TLSv1.2 TLSv1.3;
  ssl_certificate /etc/ssl/example.crt;
  ssl_certificate_key /etc/ssl/example.key;
  add_header Strict-Transport-Security "max-age=63072000" always;

  # The app.
  location / {
    try_files $uri $uri/ @app;
  }
  location @app {
    proxy_pass http://backend;
    proxy_set_header Authorization "Bearer abc123";
    proxy_set_header Host $host;
  }
  location ^~ /static/ {
    alias /srv/static/; # files on disk
  }
  location ~* \\.(png|jpg)$ {
    expires 30d;
  }
  location = /old {
    return 301 https://example.org/new;
  }
  location /admin {
    auth_basic "Admin";
    auth_basic_user_file /etc/nginx/htpasswd;
  }
}
`;

// The doc's blocks in short: a heading as `#.. text`, a table as its rows of cell words with code as `x` and links
// as [words](href), a list as its items.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content);

test('a config imports to its includes, upstreams and servers with their facts and locations, the key and Authorization hidden, the include not read', () => {
  const { doc, notices } = fromNginx(CONFIG, undefined, { title: 'site' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'site');
  assert.deepEqual(doc.blocks.map(short), [
    '# Includes',
    ['- `mime.types`: not read'],
    '# Upstreams',
    ['Name | Servers | Balancing | Note', 'backend | `10.0.0.1:8080 weight=2`, `10.0.0.2:8080` | `least_conn` | ', 'static | `unix:/run/static.sock` | round robin | '],
    '# example.com',
    'Plain HTTP goes to HTTPS.',
    ['Setting | Value', 'Listen | `80 default_server`, `[::]:80`', 'Names | `example.com`, `www.example.com`', 'Returns | `301 https://$host$request_uri`'],
    '# example.com',
    [
      'Setting | Value',
      'Listen | `443 ssl http2`',
      'Names | `example.com`',
      'Root | `/srv/www`',
      'Index | `index.html index.htm`',
      'SSL protocols | `TLSv1.2 TLSv1.3`',
      'Certificate | `/etc/ssl/example.crt`',
      '`ssl_certificate_key` | (hidden)',
      'Headers | `Strict-Transport-Security` `max-age=63072000 always`',
    ],
    '## Locations',
    [
      'Match | Path | Does | Note',
      'prefix | `/` | tries `$uri $uri/ @app` | The app.',
      'named | `@app` | proxy to `http://backend`; header `Authorization` (hidden); header `Host` `$host` | ',
      'prefix, before regex | `/static/` | alias `/srv/static/` | ',
      'regex, any case | `\\.(png|jpg)$` |  | ',
      'exact | `/old` | returns `301` [https://example.org/new](https://example.org/new) | ',
      'prefix | `/admin` | `auth_basic_user_file` (hidden) | ',
    ],
  ]);
  const all = JSON.stringify(doc);
  for (const secret of ['example.key', 'abc123', 'htpasswd']) assert.equal(all.includes(secret), false, secret);
  assert.ok(all.includes(HIDDEN));
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.line]), [[INCLUDE, 'nginx', 2]]);
  assert.equal(formatOf('site.nginx', CONFIG)?.id, 'nginx');
  assert.equal(formatOf('site.nginx', CONFIG).read(CONFIG, { name: 'site.nginx' }).doc.title, 'site');
});

test('an X-Api-Key or X-Auth-Token header and the user and password of a proxy_pass or upstream address are hidden', () => {
  const text = 'upstream db {\n  server http://u:up-s3cret@db.example.com:5432;\n}\nserver {\n  server_name example.com;\n  proxy_pass http://u:fact-s3cret@app.example.com;\n  location / {\n    proxy_pass http://u:loc-s3cret@app.example.com;\n    proxy_set_header X-Api-Key "key-s3cret";\n    proxy_set_header X-Auth-Token tok-s3cret;\n    proxy_set_header Host $host;\n    return 302 https://u:ret-s3cret@example.org/x;\n  }\n}\n';
  const json = JSON.stringify(fromNginx(text).doc);
  for (const secret of ['up-s3cret', 'fact-s3cret', 'loc-s3cret', 'key-s3cret', 'tok-s3cret', 'ret-s3cret']) assert.ok(!json.includes(secret), secret);
  assert.match(json, /http:\/\/\(hidden\)@app\.example\.com/);
  assert.match(json, /\$host/);
});

test('{ } < > in notes and quoted values stay text, an unsafe return address is no link, a server with no name is the default server', () => {
  const text = '# Use <script>alert(1)</script> {{ x }}\nserver {\n  listen 80;\n  server_name _;\n  location / {\n    return 302 "javascript:alert(1)";\n  }\n  location "/{a}<b>" { root "/srv/{x}<y>"; }\n}\nserver { listen 81\n';
  const { doc, notices } = fromNginx(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    '# default server',
    'Use <script>alert(1)</script> {{ x }}',
    ['Setting | Value', 'Listen | `80`', 'Names | `_`'],
    '## Locations',
    ['Match | Path | Does | Note', 'prefix | `/` | returns `302 javascript:alert(1)` | ', 'prefix | `/{a}<b>` | serves `/srv/{x}<y>` | '],
    '# default server',
  ]);
  const inline = doc.blocks.flatMap((b) => (b.type === 'table' ? b.rows.flat(2) : b.content ?? []));
  assert.ok(inline.every((n) => n.type === 'text' || n.type === 'code'));
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[SYNTAX, 10]]);
});

test('20,000 nested location blocks, an unclosed { of 1 MB, 100,000 server blocks and a 5 MB quoted string end with the budget notice, each under 1 s', () => {
  const CASES = {
    nested: `server {\n${'location / {\n'.repeat(20_000)}${'}\n'.repeat(20_000)}}\n`,
    unclosed: `server {\n${'listen 80;\n'.repeat(100_000)}`,
    servers: Array.from({ length: 100_000 }, (_, i) => `server {\n  listen ${i};\n}\n`).join(''),
    string: `server {\n  root "${'x'.repeat(5_000_000)}";\n}\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromNginx(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this config was not read: the import's work budget ran out.", name);
  }
  // What was read before the cut is kept.
  assert.ok(fromNginx(CASES.servers, { budget: 100_000 }).doc.blocks.filter((b) => b.type === 'heading').length > 100);
  // Under the default budget they still end in time.
  for (const name of Object.keys(CASES)) assert.ok(validate(underBudget(1000, () => fromNginx(CASES[name])).doc).ok, name);
  assert.deepEqual(fromNginx(CASES.unclosed).notices.map((n) => n.code), [SYNTAX]);
});
