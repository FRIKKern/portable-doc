// SPDX-License-Identifier: Apache-2.0
// fromCaddyfile reads a Caddyfile (caddyfile-import.js): global options, snippets, file imports named and never
// read, a heading per site block with its matchers, routes and TLS, tokens and basicauth hashes hidden, { } < > in
// the file's text kept as text, and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { HIDDEN, IMPORT, SYNTAX, fromCaddyfile } from './caddyfile-import.js';

const CADDYFILE = `{
\temail admin@example.com
\tacme_dns cloudflare {env.CF_API_TOKEN}
}

(logging) {
\tlog {
\t\toutput file /var/log/caddy.log
\t}
\tencode gzip
}

import sites/*.caddy

# The main site.
example.com, www.example.com {
\timport logging
\troot * /srv/www
\t@api path /api/*
\ttls {
\t\tdns cloudflare sk_live_abc123
\t}
\treverse_proxy @api 10.0.0.1:8080 10.0.0.2:8080 # the app
\thandle_path /static/* {
\t\tfile_server browse
\t}
\tbasicauth /admin/* {
\t\talice $2a$14$hashedvalue
\t}
\tredir /old https://example.org/new 301
\tfile_server
}

http://legacy.example.com {
\ttls internal
\trespond "Gone" 410
}
`;

// The doc's blocks in short: a heading as `#.. text`, a table as its rows of cell words with code as `x` and links
// as [words](href), a list as its items.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content);

test('a Caddyfile imports to its global options, snippets, imports and sites with their matchers, routes and TLS, the token and hash hidden, the import not read', () => {
  const { doc, notices } = fromCaddyfile(CADDYFILE, undefined, { title: 'Caddyfile' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Caddyfile');
  assert.deepEqual(doc.blocks.map(short), [
    '# Imports',
    ['- `sites/*.caddy`: not read'],
    '# Global options',
    ['Option | Value | Note', '`email` | `admin@example.com` | ', '`acme_dns` | `cloudflare` (hidden) | '],
    '# Snippets',
    ['- `(logging)`: `log` {…}; `encode` `gzip`'],
    '# example.com, www.example.com',
    'The main site.',
    '## Matchers',
    ['Matcher | Matches | Note', '`@api` | `path` `/api/*` | '],
    '## Routes',
    [
      'Matcher | Directive | Target | Note',
      ' | `import` | the snippet `(logging)` | ',
      '`*` | `root` | `/srv/www` | ',
      '`@api` | `reverse_proxy` | proxy to `10.0.0.1:8080`, `10.0.0.2:8080` | the app',
      '`/static/*` | `handle_path` | strips the prefix `/static/*` | ',
      '`/static/*` | `file_server` | serves files from `/srv/www` (browse) | in handle_path',
      '`/admin/*` | `basicauth` | users `alice` (hidden) | ',
      '`/old` | `redir` | redirects to [https://example.org/new](https://example.org/new) (301) | ',
      ' | `file_server` | serves files from `/srv/www` | ',
    ],
    '## TLS',
    ['Setting | Value', '`dns` | `cloudflare` (hidden)'],
    '# http://legacy.example.com',
    '## Routes',
    ['Matcher | Directive | Target | Note', ' | `respond` | responds `Gone 410` | '],
    '## TLS',
    ['Setting | Value', 'Mode | `internal`'],
  ]);
  const all = JSON.stringify(doc);
  for (const secret of ['CF_API_TOKEN', 'sk_live_abc123', 'hashedvalue']) assert.equal(all.includes(secret), false, secret);
  assert.ok(all.includes(HIDDEN));
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.line]), [[IMPORT, 'caddyfile', 13]]);
  assert.equal(formatOf('site.caddyfile', CADDYFILE)?.id, 'caddyfile');
  assert.equal(formatOf('site.caddyfile', CADDYFILE).read(CADDYFILE, { name: 'conf/site.caddyfile' }).doc.title, 'site.caddyfile');
});

test('{ } < > in notes and tokens stay text, an unsafe redirect is no link, an Authorization matcher is hidden, a site with no braces holds the rest', () => {
  const text = '# Use <script>alert(1)</script> {{ x }}\nexample.com\n@m header Authorization "Bearer x1"\nrespond "<b>{x}</b>"\nredir "javascript:alert(1)"\nreverse_proxy `{up}<i>`\n';
  const { doc, notices } = fromCaddyfile(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    '# example.com',
    'Use <script>alert(1)</script> {{ x }}',
    '## Matchers',
    ['Matcher | Matches | Note', '`@m` | `header` `Authorization` (hidden) | '],
    '## Routes',
    ['Matcher | Directive | Target | Note', ' | `respond` | responds `<b>{x}</b>` | ', ' | `redir` | redirects to `javascript:alert(1)` | ', ' | `reverse_proxy` | proxy to `{up}<i>` | '],
  ]);
  const inline = doc.blocks.flatMap((b) => (b.type === 'table' ? b.rows.flat(2) : b.content ?? []));
  assert.ok(inline.every((n) => n.type === 'text' || n.type === 'code'));
  assert.equal(JSON.stringify(doc).includes('x1'), false);
  assert.deepEqual(notices, []);
  assert.deepEqual(fromCaddyfile('a.com {\n  respond hi\n}\nb.com {\n  respond "x\n').notices.map((n) => [n.code, n.line]), [[SYNTAX, 5]]);
});

test('20,000 nested blocks, an unclosed { of 1 MB, 100,000 site blocks and a 5 MB backtick token end with the budget notice, each under 1 s', () => {
  const CASES = {
    nested: `example.com {\n${'handle {\n'.repeat(20_000)}${'}\n'.repeat(20_000)}}\n`,
    unclosed: `example.com {\n${'respond hi\n'.repeat(100_000)}`,
    sites: Array.from({ length: 100_000 }, (_, i) => `s${i}.example.com {\n  respond ${i}\n}\n`).join(''),
    backtick: `example.com {\n  respond \`${'x'.repeat(5_000_000)}\`\n}\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromCaddyfile(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this Caddyfile was not read: the import's work budget ran out.", name);
  }
  // What was read before the cut is kept.
  assert.ok(fromCaddyfile(CASES.sites, { budget: 100_000 }).doc.blocks.filter((b) => b.type === 'heading').length > 100);
  // Under the default budget they still end in time.
  for (const name of Object.keys(CASES)) assert.ok(validate(underBudget(1000, () => fromCaddyfile(CASES[name])).doc).ok, name);
  assert.deepEqual(fromCaddyfile(CASES.unclosed.slice(0, 10_000)).notices.map((n) => n.code), [SYNTAX]);
});
