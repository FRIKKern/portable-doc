// SPDX-License-Identifier: Apache-2.0
// fromFirebase reads a firebase.json (firebase-import.js): per hosting site its facts, redirects, rewrites and
// headers in file order, functions with predeploy as code, the rules files named, emulator ports; secrets and
// Set-Cookie hidden; comments and trailing commas allowed; a .json taken only by its root; text kept as text; and
// hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { firebaseRoot, fromFirebase, stripJsonc } from './firebase-import.js';
import { format } from './formats/firebase.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a
// table as its rows of cell words joined by ' | '.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));

const FIREBASE = `{
  // Two sites, matched in file order.
  "hosting": [
    {
      "target": "web", "public": "dist", "cleanUrls": true, "trailingSlash": false, "ignore": ["firebase.json", "**/.*"],
      "redirects": [{"source": "/old/**", "destination": "/new", "type": 302}, {"regex": "^/blog/(\\\\d+)$", "destination": "https://blog.example.com/:1"}],
      "rewrites": [
        {"source": "/api/**", "function": {"functionId": "api", "region": "europe-west1"}},
        {"source": "/app/**", "run": {"serviceId": "app-svc", "region": "us-central1"}},
        {"source": "**", "destination": "/index.html"}, /* the fallback, last */
      ],
      "headers": [{"source": "**", "headers": [{"key": "Set-Cookie", "value": "sid=abc123"}, {"key": "X-Api-Key", "value": "k-999"}, {"key": "Cache-Control", "value": "max-age=60"}]}],
    },
    {"site": "acme-docs", "public": "docs/build"},
  ],
  "functions": [{"source": "functions", "codebase": "default", "runtime": "nodejs20", "predeploy": ["npm --prefix functions run lint", "DEPLOY_TOKEN=t0p npm run build"]}],
  "firestore": {"rules": "firestore.rules", "indexes": "firestore.indexes.json"},
  "storage": [{"bucket": "acme-files", "rules": "storage.rules"}],
  "emulators": {"auth": {"port": 9099}, "functions": {"port": 5001}, "ui": {"enabled": true}, "singleProjectMode": true},
}
`;

test('a firebase.json with two hosting sites, functions with predeploy, rules files and emulators imports to its headings and tables, cookie and secrets hidden', () => {
  const { doc, notices } = fromFirebase(FIREBASE, undefined, { title: 'firebase.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'firebase.json');
  assert.deepEqual(doc.blocks.map(short), [
    '## Hosting: web',
    ['Field | Value', 'public | `dist`', 'cleanUrls | true', 'trailingSlash | false', 'ignore | `firebase.json`, `**/.*`'],
    '### Redirects',
    ['Source | Destination | Status', '`/old/**` | `/new` | 302', '`^/blog/(\\d+)$` (regex) | [https://blog.example.com/:1](https://blog.example.com/:1) | 301'],
    '### Rewrites',
    ['Source | Goes to | Target', '`/api/**` | function | `api` (europe-west1)', '`/app/**` | Cloud Run service | `app-svc` (us-central1)', '`**` | destination | `/index.html`'],
    '### Headers',
    ['Source | Header | Value', '`**` | `Set-Cookie` | (hidden)', '`**` | `X-Api-Key` | (hidden)', '`**` | `Cache-Control` | `max-age=60`'],
    '## Hosting: acme-docs',
    ['Field | Value', 'public | `docs/build`'],
    '## Functions',
    ['Source | Codebase | Runtime | Predeploy', '`functions` | default | nodejs20 | `npm --prefix functions run lint`, `DEPLOY_TOKEN=(hidden) npm run build`'],
    '## Rules and indexes',
    ['Service | Target | Kind | File', 'Firestore |  | rules | `firestore.rules`', 'Firestore |  | indexes | `firestore.indexes.json`', 'Storage | acme-files | rules | `storage.rules`'],
    'Each file is named only: none was read.',
    '## Emulators',
    ['Service | Port', 'auth | 9099', 'functions | 5001', 'ui | (default)'],
  ]);
  for (const secret of ['abc123', 'k-999', 't0p']) assert.ok(!JSON.stringify(doc).includes(secret), secret);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('firebase.json', FIREBASE), { doc, notices });
});

test('comments and trailing commas go, strings keep them as written', () => {
  assert.deepEqual(JSON.parse(stripJsonc('{"a": "// no, /* no */", /* x */ "b": [1, 2,], // y\n}')), { a: '// no, /* no */', b: [1, 2] });
  assert.deepEqual(JSON.parse(stripJsonc('{"a": "q\\"," , }')), { a: 'q",' });
});

test('a .json is taken only when its root keys are all firebase.json keys and one names a service', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ name: 'lights', version: '1.0.0', scripts: { build: 'tsc' } }),
    JSON.stringify({ openapi: '3.1.0', info: { title: 'Pets', version: '1.0' }, paths: {} }),
    JSON.stringify({ hosting: { public: 'dist' }, title: 'mixed' }),
    JSON.stringify({ $schema: 'x' }),
    JSON.stringify([{ hosting: {} }]),
  ];
  for (const text of NOT) {
    assert.equal(firebaseRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'firebase', text);
  }
  assert.equal(formatOf('doc.json', NOT[0]), undefined);
  assert.equal(formatOf('package.json', NOT[1])?.id, 'packagejson');
  assert.equal(formatOf('firebase.json', FIREBASE)?.id, 'firebase');
  assert.equal(formatOf('firebase.json', '{"emulators": {"auth": {"port": 9099}}}')?.id, 'firebase');
  assert.match(fromFirebase('not json').failure.message, /not a firebase\.json/);
  assert.match(fromFirebase('[1]').failure.message, /not a firebase\.json/);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromFirebase(JSON.stringify({ hosting: { site: '<b>{x}</b>', public: '{{ dir }}', rewrites: [{ source: '<script>', destination: '/{a}>b' }] }, functions: { source: 'f', runtime: '<n>' } }));
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    '## Hosting: <b>{x}</b>',
    ['Field | Value', 'public | `{{ dir }}`'],
    '### Rewrites',
    ['Source | Goes to | Target', '`<script>` | destination | `/{a}>b`'],
    '## Functions',
    ['Source | Codebase | Runtime | Predeploy', '`f` |  | <n> | '],
  ]);
});

test('a 10,000-deep object, 100,000 rewrites and 5 MB header values end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const rewrites = Array.from({ length: 100_000 }, (_, i) => ({ source: `/r${i}`, destination: `/d${i}` }));
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    // Deep but small: under a budget of 50,000 its own text runs the meter out.
    deep: [JSON.stringify({ hosting: { public: 'dist', rewrites: 'DEEP' } }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`), { budget: 50_000 }],
    rewrites: [JSON.stringify({ hosting: { rewrites } })],
    long: [JSON.stringify({ hosting: { headers: [{ source: '**', headers: ['A', 'B', 'C'].map((key) => ({ key, value: long })) }] } })],
  };
  for (const [name, [text, limits]] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromFirebase(text, limits));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this firebase.json was not read: the import's work budget ran out.", name);
  }
  // Read whole under the default budget, the deep object is passed over: no rewrite in it.
  const { doc } = underBudget(1000, () => fromFirebase(CASES.deep[0]));
  assert.deepEqual(doc.blocks.map(short), ['## Hosting', ['Field | Value', 'public | `dist`']]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'site/firebase.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'firebase.json');
  assert.deepEqual(doc.blocks.map(short), [
    '## Hosting: acme-web',
    ['Field | Value', 'public | `dist`', 'cleanUrls | true'],
    '### Redirects',
    ['Source | Destination | Status', '`/old` | `/new` | 301'],
    '### Rewrites',
    ['Source | Goes to | Target', '`/api/**` | function | `api`', '`**` | destination | `/index.html`'],
    '## Functions',
    ['Source | Codebase | Runtime | Predeploy', '`functions` |  | nodejs20 | `npm --prefix functions run build`'],
    '## Rules and indexes',
    ['Service | Target | Kind | File', 'Firestore |  | rules | `firestore.rules`'],
    'Each file is named only: none was read.',
    '## Emulators',
    ['Service | Port', 'hosting | 5000', 'functions | 5001'],
  ]);
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its root.
  assert.deepEqual(format.ends, ['firebase', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('site.firebase', '{}')?.id, 'firebase');
});
