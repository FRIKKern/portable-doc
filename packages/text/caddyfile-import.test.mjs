// SPDX-License-Identifier: Apache-2.0
// fromCaddyfile reads a Caddyfile (caddyfile-import.js): global options, snippets, imports named and never read,
// per site its routes, matchers and tls settings, secrets hidden with one notice; { } < > kept as text; and
// hostile files cut by the import's one work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { HIDDEN, IMPORTS, SYNTAX, fromCaddyfile } from './caddyfile-import.js';
import { format } from './formats/caddyfile.js';

// A heading as `# text`, a table as its rows, a list as its items, code as `code`, a link as its words.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.type === 'link' ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content);
const ROUTES = 'Matcher | Directive | Target | Note';
const read = (text, name = 'Caddyfile') => {
  const { doc, notices } = fromCaddyfile(text, undefined, { title: name });
  assert.ok(validate(doc).ok);
  return { doc, blocks: doc.blocks.map(short), notices: notices.map((n) => [n.code, n.line]) };
};

test('a Caddyfile imports to global options, snippets, imports and per site its routes, matchers and tls, secrets hidden', () => {
  const { doc, blocks, notices } = read(`{
	email admin@example.com
	acme_dns cloudflare abc123token
}

(common) {
	encode gzip
	header X-Frame-Options DENY
}

import sites/*.caddy

# The main site.
example.com, www.example.com {
	import common
	root * /srv/www
	@api path /api/*
	# The app server.
	reverse_proxy @api localhost:8080 localhost:8081
	handle_path /docs/* {
		file_server
	}
	redir /old https://example.com/new 301
	tls {
		dns cloudflare {env.CF_API_TOKEN}
	}
	basicauth /admin/* {
		alice $2a$14$hashhashhashhash
	}
	file_server
}

api.example.com {
	tls admin@example.com
	respond "Hello {http.request.host}" 200
}
`);
  assert.equal(doc.title, 'Caddyfile');
  assert.deepEqual(blocks, [
    '# Global options',
    ['Option | Value', '`email` | admin@example.com', '`acme_dns` | cloudflare (hidden)'],
    '# Snippets',
    ['`(common)`: encode gzip; header X-Frame-Options DENY'],
    '# Imports',
    ['`sites/*.caddy` (not read)'],
    '# example.com, www.example.com',
    '## Routes',
    [
      ROUTES,
      ' | `import` | common (not read) | ',
      '`*` | `root` | /srv/www | ',
      '`@api` | `reverse_proxy` | localhost:8080 localhost:8081 | The app server.',
      '`/docs/*` | `handle_path` |  | ',
      '`/docs/*` | `file_server` | /srv/www | in handle_path /docs/*',
      '`/old` | `redir` | https://example.com/new 301 | ',
      '`/admin/*` | `basicauth` | alice (hidden) | ',
      ' | `file_server` | /srv/www | ',
    ],
    '## Matchers',
    ['Matcher | Rule', '`@api` | path /api/*'],
    '## TLS',
    ['Setting | Value', '`dns` | cloudflare (hidden)'],
    '# api.example.com',
    '## Routes',
    [ROUTES, ' | `respond` | Hello {http.request.host} 200 | '],
    '## TLS',
    ['Setting | Value', '`tls` | admin@example.com'],
  ]);
  assert.deepEqual(notices, [[IMPORTS, 11], [HIDDEN, 1]]);
  const text = JSON.stringify(doc);
  for (const secret of ['abc123token', 'CF_API_TOKEN', '$2a$14']) assert.ok(!text.includes(secret), secret);
  const redir = doc.blocks[8].rows[5][2][0];
  assert.deepEqual([redir.type, redir.href], ['link', 'https://example.com/new']);
  // A file named Caddyfile is read by --from caddyfile; a .caddyfile by its ending.
  assert.equal(fileRow('caddyfile').id, 'caddyfile');
  assert.equal(formatOf('site.caddyfile', format.sample), fileRow('caddyfile'));
  const sample = format.read(format.sample, { name: 'conf/Caddyfile' });
  assert.ok(validate(sample.doc).ok);
  assert.equal(sample.doc.title, 'Caddyfile');
  assert.deepEqual(read('example.com {\n\trespond ok\n').notices, [[SYNTAX, 1]]);
  // One site may leave out its braces.
  assert.deepEqual(read('localhost\n\nrespond "hi"\n').blocks, ['# localhost', '## Routes', [ROUTES, ' | `respond` | hi | ']]);
});

test('{ } < > in addresses, arguments and quoted tokens stay text', () => {
  const { doc, blocks } = read('<a>.example.com {\n\trespond "<b>{x}</b> } {" 200\n\theader X-Note <script>alert(1)</script>\n}\n');
  assert.deepEqual(blocks, ['# <a>.example.com', '## Routes', [ROUTES, ' | `respond` | <b>{x}</b> } { 200 | ', ' | `header` | X-Note <script>alert(1)</script> | ']]);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', '"type":"code"', `"type":"${b.type}"`].includes(n), n);
});

test('20,000 nested blocks, an unclosed { of 1 MB, 100,000 site blocks and a 5 MB backtick token end with the budget notice, each under 1 s', () => {
  const CASES = {
    nested: `example.com {\n${'handle {\n'.repeat(20_000)}`,
    unclosed: `example.com {\n${'x'.repeat(1_000_000)}`,
    sites: Array.from({ length: 100_000 }, (_, i) => `s${i}.example.com {\n\trespond ok\n}`).join('\n'),
    backtick: `example.com {\n\trespond \`${'x'.repeat(5_000_000)}`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromCaddyfile(text, { budget: 200_000 }, { title: 'Caddyfile' }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this Caddyfile was not read: the import's work budget ran out.", name);
    assert.ok(doc.blocks.some((b) => b.type === 'heading'), `${name}: what was read before the cut is kept`);
  }
  // Under the default budget 20,000 nested handles end with a syntax notice for the { never closed.
  assert.deepEqual(underBudget(1000, () => fromCaddyfile(CASES.nested)).notices.map((n) => n.code), [SYNTAX]);
});
