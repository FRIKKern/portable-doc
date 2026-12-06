// SPDX-License-Identifier: Apache-2.0
// fromFirebase reads a firebase.json (firebase-import.js): comments and trailing commas allowed, the file name as the
// title, each hosting site's facts, redirects, rewrites and headers in file order with a cookie hidden, functions with
// predeploy commands as code, rules files named, emulators and their ports; a .json taken only by its root; text kept
// as text; and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { firebaseRoot, fromFirebase } from './firebase-import.js';
import { format } from './formats/firebase.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a table as
// its rows of cell words joined by ' | ', a list as its items' words.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content));

const CONFIG = `{
  // Two sites from one project.
  "hosting": [
    {
      "target": "app",
      "public": "dist",
      "cleanUrls": true,
      "trailingSlash": false,
      "ignore": ["firebase.json", "**/.*"],
      "redirects": [
        { "source": "/old", "destination": "/new", "type": 301 },
        { "regex": "^/docs/(.*)$", "destination": "https://docs.example.com/:1", "type": 302 },
      ],
      "rewrites": [
        { "source": "/api/**", "function": { "functionId": "api", "region": "europe-west1" } },
        { "source": "/ssr/**", "run": { "serviceId": "web", "region": "us-central1" } },
        { "source": "**", "destination": "/index.html" }, /* the app shell last */
      ],
      "headers": [
        { "source": "**/*.js", "headers": [{ "key": "Cache-Control", "value": "max-age=3600" }] },
        { "source": "/login", "headers": [{ "key": "Set-Cookie", "value": "sid=abc123; HttpOnly" }, { "key": "X-Api-Key", "value": "k_live_42" }] },
      ],
    },
    { "site": "acme-blog", "public": "blog/public", "rewrites": [{ "source": "/feed", "function": "feed" }] },
  ],
  "functions": [{ "source": "functions", "codebase": "default", "runtime": "nodejs20", "predeploy": ["npm --prefix \\"$RESOURCE_DIR\\" run build"] }],
  "firestore": { "rules": "firestore.rules", "indexes": "firestore.indexes.json" },
  "storage": [{ "bucket": "acme-uploads", "rules": "storage.rules" }],
  "emulators": { "auth": { "port": 9099 }, "firestore": { "port": 8080, "host": "127.0.0.1" }, "ui": { "enabled": true, "port": 4000 }, "singleProjectMode": true },
  "extensions": {},
}`;

test('a firebase.json with two hosting targets, functions, rules files and emulators imports to its headings and tables, the cookie hidden and nothing read or run', () => {
  const { doc, notices } = fromFirebase(CONFIG, undefined, { title: 'firebase.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'firebase.json');
  assert.deepEqual(doc.blocks.map(short), [
    '## Hosting: app',
    ['Setting | Value', 'public | `dist`', 'cleanUrls | yes', 'trailingSlash | no', 'ignore | `firebase.json`, `**/.*`'],
    'Redirects are checked before rewrites, each in this order: the first rule that matches a request wins.',
    '### Redirects',
    ['Source | Destination | Type', '`/old` | `/new` | 301', 'regex `^/docs/(.*)$` | [https://docs.example.com/:1](https://docs.example.com/:1) | 302'],
    '### Rewrites',
    ['Source | Goes to', '`/api/**` | function `api` (europe-west1)', '`/ssr/**` | Cloud Run service `web` (us-central1)', '`**` | `/index.html`'],
    '### Headers',
    ['Source | Headers', '`**/*.js` | `Cache-Control: max-age=3600`', '`/login` | `Set-Cookie: (hidden)`; `X-Api-Key: (hidden)`'],
    '## Hosting: acme-blog',
    ['Setting | Value', 'public | `blog/public`'],
    'Redirects are checked before rewrites, each in this order: the first rule that matches a request wins.',
    '### Rewrites',
    ['Source | Goes to', '`/feed` | function `feed`'],
    '## Functions',
    'Predeploy commands are shown as written, never run.',
    ['Source | Codebase | Runtime | Predeploy', '`functions` | default | nodejs20 | `npm --prefix "$RESOURCE_DIR" run build`'],
    '## Rules and indexes',
    'These files are named here, never read.',
    ['Firestore rules: `firestore.rules`', 'Firestore indexes: `firestore.indexes.json`', 'Storage rules (acme-uploads): `storage.rules`'],
    '## Emulators',
    ['Service | Port', 'auth | 9099', 'firestore | 8080', 'ui | 4000'],
    'Other settings: extensions',
  ]);
  for (const secret of ['abc123', 'k_live_42']) assert.ok(!JSON.stringify(doc).includes(secret), secret);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('firebase.json', CONFIG), { doc, notices });
});

test('a .json is taken only when every top key is a firebase.json key and a service is there', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ type: 'doc', hosting: { public: 'dist' } }),
    JSON.stringify({ name: '@acme/lights', version: '1.0.0', scripts: { build: 'tsc' }, dependencies: { zod: '^3.0.0' } }),
    JSON.stringify({ extends: './tsconfig.base.json', compilerOptions: { strict: true } }),
    JSON.stringify({ meta: { hosting: {} } }),
    JSON.stringify([{ hosting: {} }]),
    JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema' }),
    JSON.stringify({ extensions: {} }),
  ];
  for (const text of NOT) {
    assert.equal(firebaseRoot(text), false, text);
    assert.notEqual(formatOf('firebase.json', text)?.id, 'firebase', text);
  }
  assert.equal(formatOf('doc.json', NOT[0]), undefined);
  for (const text of [CONFIG, '{"hosting": {"public": "dist"}}', '// c\n{"emulators": {"auth": {"port": 9099}},}', '{"functions": {"source": "functions"}, "extensions": {}}']) assert.equal(formatOf('firebase.json', text)?.id, 'firebase', text);
  assert.match(fromFirebase('not json').failure.message, /not JSON/);
  assert.match(fromFirebase('[1]').failure.message, /not an object/);
  assert.match(fromFirebase('{"hosting": {} /* open').failure.message, /never closed/);
});

test('{ } < > in the text stay text, as written', () => {
  const text = JSON.stringify({ hosting: { site: '<b>{x}</b>', public: '{{ dir }}', rewrites: [{ source: '<a>', destination: '/{b}.html' }], headers: [{ source: '**', headers: [{ key: 'X-Note', value: '<script>{}</script>' }] }] } });
  const { doc, notices } = fromFirebase(text);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    '## Hosting: <b>{x}</b>',
    ['Setting | Value', 'public | `{{ dir }}`'],
    'Redirects are checked before rewrites, each in this order: the first rule that matches a request wins.',
    '### Rewrites',
    ['Source | Goes to', '`<a>` | `/{b}.html`'],
    '### Headers',
    ['Source | Headers', '`**` | `X-Note: <script>{}</script>`'],
  ]);
});

test('a 10,000-deep object, 100,000 rewrites and 5 MB header values end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const rewrites = Array.from({ length: 100_000 }, (_, i) => ({ source: `/p${i}`, destination: '/index.html' }));
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    deep: JSON.stringify({ hosting: { public: 'DEEP', rewrites } }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    rewrites: JSON.stringify({ hosting: { rewrites } }),
    long: JSON.stringify({ hosting: { headers: [{ source: '**', headers: [{ key: 'X-A', value: long }, { key: 'X-B', value: long }] }] } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromFirebase(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this firebase.json was not read: the import's work budget ran out.", name);
  }
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'firebase.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'firebase.json');
  assert.deepEqual(doc.blocks.map(short), [
    '## Hosting',
    ['Setting | Value', 'public | `dist`', 'cleanUrls | yes'],
    'Redirects are checked before rewrites, each in this order: the first rule that matches a request wins.',
    '### Redirects',
    ['Source | Destination | Type', '`/blog` | `/news` | 301'],
    '### Rewrites',
    ['Source | Goes to', '`/api/**` | function `api`', '`**` | `/index.html`'],
    '## Rules and indexes',
    'These files are named here, never read.',
    ['Firestore rules: `firestore.rules`'],
    '## Emulators',
    ['Service | Port', 'hosting | 5000'],
  ]);
  assert.equal(formatOf('firebase.json', format.sample)?.id, 'firebase');
});
