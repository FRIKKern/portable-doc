// SPDX-License-Identifier: Apache-2.0
// fromVercel reads a vercel.json (vercel-import.js): a facts table, redirects and rewrites in file order with
// their conditions in words, headers per source, functions, crons in words and env names only, secrets hidden;
// a .json taken only by its root; text kept as text; and hostile inputs cut by the import's one work meter in
// under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/vercel.js';
import { fromVercel, vercelRoot } from './vercel-import.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a
// table as its rows of cell words joined by ' | '.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));

const CONFIG = {
  framework: 'nextjs',
  buildCommand: 'npm run build',
  outputDirectory: 'out',
  cleanUrls: true,
  trailingSlash: false,
  redirects: [
    { source: '/blog/:slug', destination: '/news/:slug' },
    { source: '/beta', destination: 'https://beta.example.com/', permanent: false, has: [{ type: 'header', key: 'x-beta', value: 'on' }] },
    { source: '/old', destination: '/new', statusCode: 301 },
  ],
  rewrites: [
    { source: '/api/(.*)', destination: '/api/index' },
    { source: '/shop', destination: 'https://shop.example.com/', missing: [{ type: 'cookie', key: 'session', value: 'abc123' }] },
  ],
  headers: [{ source: '/(.*)', headers: [{ key: 'X-Frame-Options', value: 'DENY' }, { key: 'Set-Cookie', value: 'sid=abc123; HttpOnly' }] }],
  functions: { 'api/*.js': { runtime: 'nodejs20.x', memory: 1024, maxDuration: 60 } },
  crons: [{ path: '/api/backup', schedule: '30 2 * * 1-5' }, { path: '/api/sweep', schedule: '*/15 * * * *' }],
  env: { API_KEY: 'sk-live-1234567890', REGION: 'eu' },
  build: { env: { NPM_TOKEN: 'npm_abc' } },
};

test('a vercel.json imports to its tables in file order, schedules in words and secrets hidden', () => {
  const { doc, notices } = fromVercel(JSON.stringify(CONFIG));
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'vercel.json');
  assert.deepEqual(doc.blocks.map(short), [
    ['Setting | Value', 'framework | nextjs', 'build command | `npm run build`', 'output directory | `out`', 'clean URLs | on: /about.html is served at /about', 'trailing slash | removed: /about/ redirects to /about'],
    '## Redirects',
    'Redirects apply in file order: the first whose source and conditions match wins.',
    ['Source | Destination | Status | Conditions', '`/blog/:slug` | `/news/:slug` | 308 permanent | ', '`/beta` | [https://beta.example.com/](https://beta.example.com/) | 307 temporary | has header x-beta = on', '`/old` | `/new` | 301 | '],
    '## Rewrites',
    'Rewrites apply in file order, after redirects and the files: the first whose source and conditions match wins.',
    ['Source | Destination | Conditions', '`/api/(.*)` | `/api/index` | ', '`/shop` | [https://shop.example.com/](https://shop.example.com/) | missing cookie session = (hidden)'],
    '## Headers',
    'Every rule whose source and conditions match adds its headers.',
    '### /(.*)',
    ['Header | Value', '`X-Frame-Options` | `DENY`', '`Set-Cookie` | (hidden)'],
    '## Functions',
    ['Glob | Runtime | Memory | Max duration', '`api/*.js` | `nodejs20.x` | 1024 MB | 60 s'],
    '## Crons',
    ['Path | Schedule | In words', '`/api/backup` | `30 2 * * 1-5` | at 02:30 on Monday to Friday', '`/api/sweep` | `*/15 * * * *` | every 15 minutes'],
    'Environment (values hidden): API_KEY, REGION',
    'Build environment (values hidden): NPM_TOKEN',
  ]);
  for (const secret of ['sk-live-1234567890', 'abc123', 'npm_abc']) assert.ok(!JSON.stringify(doc).includes(secret), secret);
});

test('a URL keeps no credentials, a secret-named header no value, and a bad schedule is said', () => {
  const { doc } = fromVercel(JSON.stringify({ redirects: [{ source: '/a', destination: 'https://u:pw@example.com/?token=t1' }], headers: [{ source: '/b', headers: [{ key: 'X-Api-Key', value: 'k1' }, { key: 'Authorization', value: 'Bearer abc' }] }], crons: [{ path: '/c', schedule: 'daily' }] }), undefined, { title: 'site.json' });
  assert.equal(doc.title, 'site.json');
  const text = JSON.stringify(doc.blocks.map(short));
  for (const secret of ['pw@', 't1', 'k1', 'abc']) assert.ok(!text.includes(secret), secret);
  assert.match(text, /https:\/\/\(hidden\)@example\.com\/\?token=\(hidden\)/);
  assert.match(text, /not a five-field schedule/);
});

test('a .json is taken by a Vercel $schema or vercel.json keys only; a package.json and a doc are not', () => {
  assert.equal(vercelRoot('{"$schema": "https://openapi.vercel.sh/vercel.json", "name": "x", "other": 1}'), true);
  assert.equal(vercelRoot(JSON.stringify(CONFIG)), true);
  const NOT = [JSON.stringify({ title: 'Doc', blocks: [] }), JSON.stringify({ name: 'x', version: '1.0.0', scripts: { build: 'tsc' } }), JSON.stringify({ name: 'x', version: 2 }), '[1]', 'not json'];
  for (const text of NOT) {
    assert.equal(vercelRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'vercel', text);
  }
  assert.equal(formatOf('vercel.json', JSON.stringify(CONFIG))?.id, 'vercel');
  assert.match(fromVercel('not json').failure.message, /not JSON/);
  assert.match(fromVercel('[1]').failure.message, /not a vercel\.json/);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromVercel(JSON.stringify({ framework: '<b>{x}</b>', redirects: [{ source: '/{a}', destination: '<script>', has: [{ type: 'query', key: '{q}', value: '<v>' }] }], headers: [{ source: '/<x>', headers: [{ key: 'X-{a}', value: '<b>' }] }] }));
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    ['Setting | Value', 'framework | <b>{x}</b>'],
    '## Redirects',
    'Redirects apply in file order: the first whose source and conditions match wins.',
    ['Source | Destination | Status | Conditions', '`/{a}` | `<script>` | 308 permanent | has query {q} = <v>'],
    '## Headers',
    'Every rule whose source and conditions match adds its headers.',
    '### /<x>',
    ['Header | Value', '`X-{a}` | `<b>`'],
  ]);
});

test('a 10,000-deep object, 100,000 redirects and 5 MB source patterns each end under 1 s', () => {
  const n = 10_000;
  const long = `/${'a'.repeat(5_000_000)}`;
  const CUT = "The rest of this vercel.json was not read: the import's work budget ran out.";
  // The nesting is never walked: the function's settings are read by name, so the rest of the file is kept.
  const deep = JSON.stringify({ functions: { 'api/*.js': 'DEEP' }, redirects: [{ source: '/a', destination: '/b' }] }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`);
  const kept = underBudget(1000, () => fromVercel(deep));
  assert.ok(validate(kept.doc).ok);
  assert.deepEqual(kept.notices, []);
  assert.deepEqual(kept.doc.blocks.map(short).slice(0, 3), ['## Redirects', 'Redirects apply in file order: the first whose source and conditions match wins.', ['Source | Destination | Status | Conditions', '`/a` | `/b` | 308 permanent | ']]);
  const CASES = {
    redirects: JSON.stringify({ redirects: Array.from({ length: 100_000 }, (_, i) => ({ source: `/old/${i}`, destination: `/new/${i}`, has: [{ type: 'query', key: 'v', value: `${i}` }] })) }),
    long: JSON.stringify({ redirects: [{ source: long, destination: '/b' }], rewrites: [{ source: long, destination: '/c' }], headers: [{ source: long, headers: [] }] }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromVercel(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), CUT, name);
  }
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'web/vercel.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'vercel.json');
  assert.equal(doc.blocks.map(short).at(-1).at(-1), '`/api/nightly` | `30 2 * * 1-5` | at 02:30 on Monday to Friday');
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its root.
  assert.deepEqual(format.ends, ['vercel', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.vercel', '{}')?.id, 'vercel');
});
