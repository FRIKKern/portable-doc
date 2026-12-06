// SPDX-License-Identifier: Apache-2.0
// fromVercel reads a vercel.json (vercel-import.js): the file name as the title, a facts table, headers per
// source, redirects and rewrites in file order, functions, crons in words and env names; secrets hidden; a
// .json taken only by its root; text kept as text; and hostile inputs cut by the import's one work meter in
// under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/vercel.js';
import { fromVercel, vercelRoot } from './vercel-import.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a
// table as its rows of cell words joined by ' | '.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const read = (cfg) => fromVercel(JSON.stringify(cfg), undefined, { title: 'vercel.json' });

const CFG = {
  $schema: 'https://openapi.vercel.sh/vercel.json',
  framework: 'nextjs',
  buildCommand: 'next build',
  outputDirectory: '.next',
  cleanUrls: true,
  trailingSlash: false,
  redirects: [
    { source: '/old', destination: '/new' },
    { source: '/blog/:slug', destination: 'https://blog.example.com/:slug', permanent: false },
    { source: '/beta', destination: '/beta-on', statusCode: 302, has: [{ type: 'header', key: 'x-beta', value: '1' }], missing: [{ type: 'cookie', key: 'session' }] },
  ],
  rewrites: [
    { source: '/api/(.*)', destination: '/api/index' },
    { source: '/docs/:path*', destination: 'https://bot:s3cret@docs.example.com/:path*' },
  ],
  headers: [{ source: '/(.*)', headers: [{ key: 'X-Frame-Options', value: 'DENY' }, { key: 'Set-Cookie', value: 'sid=abc123; HttpOnly' }] }],
  functions: { 'api/**/*.ts': { runtime: 'nodejs20.x', memory: 1024, maxDuration: 60 }, 'api/edge.ts': {} },
  crons: [
    { path: '/api/nightly', schedule: '30 2 * * 1-5' },
    { path: '/api/poll', schedule: '*/15 * * * *' },
  ],
  env: { API_KEY: 'sk_live_123', REGION: 'eu' },
  build: { env: { NPM_TOKEN: 'npm_456' } },
  regions: ['fra1'],
};

test('a vercel.json with clean URLs, three redirects (one with has), two rewrites, headers with a Set-Cookie, functions, two crons and env imports to its tables, secrets hidden', () => {
  const { doc, notices } = read(CFG);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'vercel.json');
  assert.deepEqual(doc.blocks.map(short), [
    ['Setting | Value', 'framework | nextjs', 'build command | `next build`', 'output directory | `.next`', 'clean URLs | yes: /about.html is served at /about', 'trailing slash | removed: /about/ redirects to /about'],
    '## Headers',
    'Every rule whose source matches adds its headers; for the same header a later rule wins.',
    'Source `/(.*)`',
    ['Header | Value', '`X-Frame-Options` | DENY', '`Set-Cookie` | (hidden)'],
    '## Redirects',
    'Tried in this order, before rewrites; the first that matches wins.',
    [
      'Source | Destination | Status | Conditions',
      '`/old` | `/new` | 308 permanent | ',
      '`/blog/:slug` | [`https://blog.example.com/:slug`](https://blog.example.com/:slug) | 307 temporary | ',
      '`/beta` | `/beta-on` | 302 found | has header x-beta = 1; missing cookie session',
    ],
    '## Rewrites',
    "Tried in this order, after redirects and the deployment's own files; the first that matches wins.",
    ['Source | Destination | Conditions', '`/api/(.*)` | `/api/index` | ', '`/docs/:path*` | `https://(hidden)@docs.example.com/:path*` | '],
    '## Functions',
    ['Files | Runtime | Memory | Max duration', '`api/**/*.ts` | nodejs20.x | 1024 MB | 60 s', '`api/edge.ts` | default | default | default'],
    '## Crons',
    ['Path | Schedule | In words', '`/api/nightly` | `30 2 * * 1-5` | at 02:30 on Monday to Friday', '`/api/poll` | `*/15 * * * *` | every 15 minutes'],
    '## Environment',
    ['Name | Set in | Value', '`API_KEY` | env | (hidden)', '`REGION` | env | (hidden)', '`NPM_TOKEN` | build.env | (hidden)'],
    'Other settings, not read: regions',
  ]);
  for (const secret of ['abc123', 's3cret', 'sk_live', 'npm_456', '"eu"']) assert.ok(!JSON.stringify(doc).includes(secret), secret);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('vercel.json', JSON.stringify(CFG)), { doc, notices });
});

test('a .json is taken only with a vercel $schema or only vercel.json keys: never a package.json, a doc or another export', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ name: '@acme/lights', version: '1.0.0', scripts: { build: 'tsc' }, dependencies: { zod: '^3.0.0' } }),
    JSON.stringify({ name: 'x', version: 2 }),
    JSON.stringify({ meta: { cleanUrls: true } }),
    JSON.stringify([{ cleanUrls: true }]),
    JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object' }),
    JSON.stringify({ openapi: '3.1.0', info: { title: 'Pets', version: '1.0' }, paths: {}, headers: [] }),
  ];
  for (const text of NOT) {
    assert.equal(vercelRoot(text), false, text);
    assert.notEqual(formatOf('vercel.json', text)?.id, 'vercel', text);
  }
  // No other .json sample in import-claims is taken.
  const claims = new URL('../cli/fixtures/import-claims/', import.meta.url);
  for (const file of fs.readdirSync(claims).filter((f) => f.endsWith('.json') && f !== 'vercel.json')) assert.equal(vercelRoot(fs.readFileSync(new URL(file, claims), 'utf8')), false, file);
  assert.equal(formatOf('vercel.json', JSON.stringify({ cleanUrls: true, rewrites: [] }))?.id, 'vercel');
  assert.equal(formatOf('site.json', JSON.stringify({ $schema: 'https://openapi.vercel.sh/vercel.json', anything: 1 }))?.id, 'vercel');
  assert.match(fromVercel('not json').failure.message, /not JSON/);
  assert.match(fromVercel('[1]').failure.message, /not a vercel\.json/);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = read({ framework: '<b>{x}</b>', redirects: [{ source: '/<a>/{b}', destination: '/c?<d>={e}', has: [{ type: 'query', key: '<k>', value: '{v}' }] }], headers: [{ source: '/{x}', headers: [{ key: 'X-<y>', value: '<script>{z}</script>' }] }] });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  const text = JSON.stringify(doc.blocks);
  for (const s of ['<b>{x}</b>', '/<a>/{b}', '/c?<d>={e}', 'has query <k> = {v}', 'X-<y>', '<script>{z}</script>']) assert.ok(text.includes(JSON.stringify(s).slice(1, -1)), s);
  assert.ok(!text.includes('&lt;') && !text.includes('"html"'));
});

test('a 10,000-deep nested object, 100,000 redirects and 5 MB source patterns end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const redirects = Array.from({ length: 100_000 }, (_, i) => ({ source: `/a${i}`, destination: `/b${i}` }));
  const long = '/'.repeat(5_000_000);
  const CASES = {
    deep: JSON.stringify({ cleanUrls: true, images: 'DEEP', redirects }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    redirects: JSON.stringify({ redirects }),
    long: JSON.stringify({ rewrites: [{ source: long, destination: '/x' }, { source: long, destination: '/y' }, { source: long, destination: '/z' }] }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromVercel(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this vercel.json was not read: the import's work budget ran out.", name);
  }
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'site/vercel.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'vercel.json');
  assert.deepEqual(doc.blocks.map(short), [
    ['Setting | Value', 'clean URLs | yes: /about.html is served at /about'],
    '## Redirects',
    'Tried in this order, before rewrites; the first that matches wins.',
    ['Source | Destination | Status | Conditions', '`/old` | `/new` | 308 permanent | '],
    '## Rewrites',
    "Tried in this order, after redirects and the deployment's own files; the first that matches wins.",
    ['Source | Destination | Conditions', '`/api/(.*)` | `/api/index` | '],
    '## Crons',
    ['Path | Schedule | In words', '`/api/nightly` | `30 2 * * 1-5` | at 02:30 on Monday to Friday'],
  ]);
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its root.
  assert.deepEqual(format.ends, ['vercel', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.vercel', '{}')?.id, 'vercel');
  assert.equal(formatOf('doc.json', JSON.stringify({ title: 'Doc', blocks: [] })), undefined);
});
