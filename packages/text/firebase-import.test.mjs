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

/** `work`'s result, and how many bytes the heap grew by in it: read inside a budget, so a second reading does not add the first one's. */
const withHeap = (work) => {
  const before = process.memoryUsage().heapUsed;
  const result = work();
  return { result, grew: process.memoryUsage().heapUsed - before };
};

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

test('a 10,000-deep object, 100,000 rewrites, 500,000 sites or rules and 5 MB header values end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const rewrites = Array.from({ length: 100_000 }, (_, i) => ({ source: `/p${i}`, destination: '/index.html' }));
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    deep: JSON.stringify({ hosting: { public: 'DEEP', rewrites } }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    rewrites: JSON.stringify({ hosting: { rewrites } }),
    sites: `{"hosting":[${Array(500_000).fill('{}').join(',')}]}`,
    rules: `{"firestore":[${Array(500_000).fill('{"rules":"a"}').join(',')}]}`,
    ignore: `{"hosting":{"ignore":[${Array(500_000).fill('"a"').join(',')}]}}`,
    headers: `{"hosting":{"headers":[{"source":"**","headers":[${Array(500_000).fill('{"key":"X","value":"1"}').join(',')}]}]}}`,
    long: JSON.stringify({ hosting: { headers: [{ source: '**', headers: [{ key: 'X-A', value: long }, { key: 'X-B', value: long }] }] } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromFirebase(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this firebase.json was not read: the import's work budget ran out.", name);
  }
  assert.equal(underBudget(100, () => firebaseRoot(`{"${'\\"'.repeat(8000)}`)), false);
});

test('empty or over-budget ignore, predeploy and header lists emit no dangling separators', () => {
  const empty = JSON.stringify({
    hosting: { public: 'dist', ignore: ['', 'a', '', 'b', ''] },
    functions: [{ source: 'fn', predeploy: ['', 'npm run lint', '', 'npm run build', ''] }],
  });
  const res = fromFirebase(empty);
  assert.deepEqual(res.notices, []);
  assert.ok(validate(res.doc).ok);
  assert.deepEqual(res.doc.blocks.map(short), [
    '## Hosting',
    ['Setting | Value', 'public | `dist`', 'ignore | `a`, `b`'],
    '## Functions',
    'Predeploy commands are shown as written, never run.',
    ['Source | Codebase | Runtime | Predeploy', '`fn` |  |  | `npm run lint`, `npm run build`'],
  ]);

  const cutPredeploy = JSON.stringify({ functions: [{ source: 'fn', predeploy: Array.from({ length: 50 }, (_, i) => `cmd-${i}`) }] });
  const preRes = fromFirebase(cutPredeploy, { budget: cutPredeploy.length + 2500 });
  assert.ok(validate(preRes.doc).ok);
  assert.equal(preRes.notices.at(-1)?.code, 'import_work_spent');
  const preTable = preRes.doc.blocks.find((b) => b.type === 'table');
  assert.ok(preTable);
  const preCell = preTable.rows[0][3];
  assert.ok(preCell.length > 0 && preCell.length < 99);
  assert.equal(preCell.at(-1).type, 'code');
  assert.ok(!words(preCell).startsWith(', ') && !words(preCell).endsWith(', ') && !words(preCell).includes(', , '));

  const cutHeaders = JSON.stringify({
    hosting: {
      headers: [{ source: '**', headers: Array.from({ length: 50 }, (_, i) => ({ key: `X-H-${i}`, value: `v${i}` })) }],
    },
  });
  const hdrRes = fromFirebase(cutHeaders, { budget: cutHeaders.length + 3400 });
  assert.ok(validate(hdrRes.doc).ok);
  assert.equal(hdrRes.notices.at(-1)?.code, 'import_work_spent');
  const hdrTable = hdrRes.doc.blocks.find((b) => b.type === 'table');
  assert.ok(hdrTable);
  const hdrCell = hdrTable.rows[0][1];
  assert.ok(hdrCell.length > 0 && hdrCell.length < 99);
  assert.equal(hdrCell.at(-1).type, 'code');
  assert.ok(!words(hdrCell).startsWith('; ') && !words(hdrCell).endsWith('; ') && !words(hdrCell).includes('; ; '));
});

test('emulator names and X-Auth headers redact secrets, and BOM-prefixed JSON imports cleanly', () => {
  const text = `\uFEFF${JSON.stringify({
    hosting: {
      headers: [{
        source: '/api/**',
        headers: [
          { key: 'X-Auth', value: 'scheme secret_tail' },
          { key: 'Auth', value: 'bare_auth_secret' },
          { key: 'X-Author', value: 'public-author' },
        ],
      }],
    },
    emulators: {
      'https://u:emu_pass_secret@host': { port: 5000 },
      'API_KEY=emu_key_secret': { port: 5001 },
      '  multi\n  space  ': { port: 5002 },
    },
  })}`;
  assert.equal(firebaseRoot(text), true);
  const { doc, notices } = fromFirebase(text);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  const dumped = JSON.stringify(doc);
  for (const secret of ['secret_tail', 'bare_auth_secret', 'emu_pass_secret', 'emu_key_secret']) {
    assert.ok(!dumped.includes(secret), secret);
  }
  assert.deepEqual(doc.blocks.map(short), [
    '## Hosting',
    '### Headers',
    ['Source | Headers', '`/api/**` | `X-Auth: (hidden)`; `Auth: (hidden)`; `X-Author: public-author`'],
    '## Emulators',
    ['Service | Port', 'https://(hidden)@host | 5000', 'API_KEY=(hidden) | 5001', 'multi space | 5002'],
  ]);
});

test('function and Cloud Run rewrites preserve top-level region and never emit empty text or blank parens', () => {
  const text = JSON.stringify({
    hosting: {
      rewrites: [
        { source: '/a', function: 'api', region: 'europe-west1' },
        { source: '/b', function: 'plain' },
        { source: '/c', function: { functionId: 'ws', region: '   ' } },
        { source: '/d', run: { serviceId: 'svc', region: '   ' } },
        { source: '/e', run: { serviceId: 'svc2' } },
      ],
    },
  });
  const { doc, notices } = fromFirebase(text);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  const table = doc.blocks.find((b) => b.type === 'table');
  assert.deepEqual(short(table), [
    'Source | Goes to',
    '`/a` | function `api` (europe-west1)',
    '`/b` | function `plain`',
    '`/c` | function `ws`',
    '`/d` | Cloud Run service `svc`',
    '`/e` | Cloud Run service `svc2`',
  ]);
  for (const row of table.rows) {
    for (const cellNodes of row) {
      for (const node of cellNodes) {
        if (node.type === 'text') assert.ok(node.value.length > 0 && !node.value.includes('()'), JSON.stringify(node));
      }
    }
  }

  // Over-budget region also emits no blank " ()" or empty text node.
  const tight = JSON.stringify({
    hosting: { rewrites: [{ source: '/a', function: 'api', region: 'r'.repeat(400) }] },
  });
  const over = fromFirebase(tight, { budget: tight.length + 2300 });
  assert.ok(validate(over.doc).ok);
  assert.equal(over.notices.at(-1)?.code, 'import_work_spent');
  const overTable = over.doc.blocks.find((b) => b.type === 'table');
  assert.ok(overTable);
  assert.equal(words(overTable.rows[0][1]), 'function `api`');
  for (const node of overTable.rows[0][1]) {
    if (node.type === 'text') assert.ok(node.value.length > 0 && !node.value.includes('()'), JSON.stringify(node));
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

test('root detection rejects truncated JSON and block comments containing firebase keys', () => {
  const truncatedKey = JSON.stringify({ hosting: { ignore: ['x'.repeat(16_384)] }, name: 'unrelated' });
  const truncatedBetween = JSON.stringify({ hosting: { rewrites: Array(500).fill({ source: '/a', destination: '/b' }) }, name: 'unrelated' });
  const truncatedBlockComment = `{ /* "hosting": {} ${'a'.repeat(16_384)} */ }`;
  const hiddenKeyComment = `{"hosting": {}, /* ${'a'.repeat(16_384)} */ "name": "unrelated"}`;
  const NOT = [
    truncatedKey,
    truncatedBetween,
    truncatedBlockComment,
    hiddenKeyComment,
    '/* { "hosting": {}',
    '{ /* "hosting": {}',
    '{ /* "hosting": {} */ }',
    '{"hosting": {}} {"name": "unrelated"}',
    '{"hosting": {}]',
  ];
  for (const text of NOT) {
    assert.equal(firebaseRoot(text), false, text.slice(0, 80));
    assert.notEqual(formatOf('other.json', text)?.id, 'firebase', text.slice(0, 80));
  }
  const okWithComments = '{ /* note */ "hosting": { "public": "dist" } } // end\n';
  assert.equal(firebaseRoot(okWithComments), true);
  assert.equal(formatOf('firebase.json', okWithComments)?.id, 'firebase');
});

test('large (>16 KiB) valid firebase.json detects and imports cleanly as firebase.json or other.json, while multi-MB non-firebase and over-budget inputs stay rejected in O(1) extra memory', () => {
  const largeConfig = JSON.stringify({
    hosting: Array.from({ length: 4 }, (_, t) => ({
      target: `site-${t + 1}`,
      public: `dist/site-${t + 1}`,
      rewrites: Array.from({ length: 100 }, (_, r) => ({
        source: `/api/v1/target-${t + 1}/route-${String(r).padStart(3, '0')}`,
        destination: `/app/target-${t + 1}/index.html`,
      })),
    })),
  }, null, 2);
  assert.ok(largeConfig.length > 37_000, `expected >37 KiB, got ${largeConfig.length}`);
  assert.equal(firebaseRoot(largeConfig), true);

  for (const name of ['firebase.json', 'other.json']) {
    assert.equal(formatOf(name, largeConfig)?.id, 'firebase', name);
    const { doc, notices } = importText(name, largeConfig);
    assert.deepEqual(notices, [], name);
    assert.ok(validate(doc).ok, name);
    assert.equal(doc.title, name);
    assert.equal(doc.blocks.filter((b) => b.type === 'heading').length, 8, name);
  }

  // Large (>16 KiB) JSONC with inline comments and trailing commas also detects cleanly.
  const largeJsonc = `// large firebase config\n{\n  /* four targets */\n  "hosting" /* key comment */ : ${largeConfig.slice(largeConfig.indexOf('['), largeConfig.lastIndexOf(']') + 1)},\n} // trailing\n`;
  assert.ok(largeJsonc.length > 37_000, `expected >37 KiB, got ${largeJsonc.length}`);
  assert.equal(firebaseRoot(largeJsonc), true);
  assert.equal(formatOf('other.json', largeJsonc)?.id, 'firebase');

  // Deep nesting (>32 levels) checks bracket matching accurately.
  const deepValid = `{"hosting":${'[{"a":'.repeat(20)}1${'}]'.repeat(20)}}`;
  const deepMismatch = `{"hosting":${'[{"a":'.repeat(20)}1${']}'.repeat(20)}}`;
  assert.equal(firebaseRoot(deepValid), true);
  assert.equal(firebaseRoot(deepMismatch), false);
  assert.equal(firebaseRoot('{"hosting": {/*/*/}}'), true);
  assert.equal(firebaseRoot('{"hosting": {/*/}}'), false);
  assert.equal(firebaseRoot('{"hosting": {}} /* open'), false);

  // Multi-MB non-firebase config (disallowed key after >8 MB value) and over-budget (>16 MB) inputs stay fast and O(1) extra memory.
  const multiMbInvalid = `{"hosting":{"ignore":["${'x'.repeat(8_000_000)}"]},"name":"unrelated"}`;
  const overBudget = `{"hosting":{"ignore":["${'x'.repeat(16_000_050)}"]}}`;
  // Flatten V8 ConsStrings before measuring so heap delta reflects only firebaseRoot's own allocations.
  assert.equal(multiMbInvalid.charCodeAt(0), 123);
  assert.equal(overBudget.charCodeAt(0), 123);
  const invalid = underBudget(500, () => withHeap(() => firebaseRoot(multiMbInvalid)));
  const over = underBudget(100, () => withHeap(() => firebaseRoot(overBudget)));
  assert.deepEqual([invalid.result, over.result], [false, false]);
  const delta = invalid.grew + over.grew;
  assert.ok(delta < 4 * 1024 * 1024, `expected < 4 MiB heap growth, got ${(delta / 1024 / 1024).toFixed(1)} MiB`);
});

test('default budget cuts 110,000 hosting sites, firestore rules, rewrites or ignores well below six figures while passing normal configs', () => {
  const sitesRes = underBudget(1000, () => fromFirebase(JSON.stringify({ hosting: Array(110_000).fill({}) })));
  assert.ok(validate(sitesRes.doc).ok);
  assert.equal(sitesRes.notices.at(-1)?.code, 'import_work_spent');
  assert.ok(sitesRes.doc.blocks.length < 50_000, `expected < 50,000 blocks, got ${sitesRes.doc.blocks.length}`);

  const rulesRes = underBudget(1000, () => fromFirebase(JSON.stringify({ firestore: Array(110_000).fill({ rules: 'a' }) })));
  assert.ok(validate(rulesRes.doc).ok);
  assert.equal(rulesRes.notices.at(-1)?.code, 'import_work_spent');
  const rulesList = rulesRes.doc.blocks.find((b) => b.type === 'list');
  assert.ok(rulesList);
  assert.ok(rulesList.items.length < 50_000, `expected < 50,000 list items, got ${rulesList.items.length}`);

  const rewritesRes = underBudget(1000, () => fromFirebase(JSON.stringify({ hosting: { rewrites: Array(110_000).fill({}) } })));
  assert.ok(validate(rewritesRes.doc).ok);
  assert.equal(rewritesRes.notices.at(-1)?.code, 'import_work_spent');
  const rewritesTable = rewritesRes.doc.blocks.find((b) => b.type === 'table');
  assert.ok(rewritesTable);
  assert.ok(rewritesTable.rows.length < 50_000, `expected < 50,000 rewrite rows, got ${rewritesTable.rows.length}`);

  const ignoreRes = underBudget(1000, () => fromFirebase(JSON.stringify({ hosting: { ignore: Array(110_000).fill('a') } })));
  assert.ok(validate(ignoreRes.doc).ok);
  assert.equal(ignoreRes.notices.at(-1)?.code, 'import_work_spent');
  const ignoreTable = ignoreRes.doc.blocks.find((b) => b.type === 'table');
  const ignoreCodes = ignoreTable ? ignoreTable.rows[0][1].filter((n) => n.type === 'code').length : 0;
  assert.ok(ignoreCodes < 50_000, `expected < 50,000 ignore entries, got ${ignoreCodes}`);

  const headersRes = underBudget(1000, () => fromFirebase(JSON.stringify({ hosting: { headers: [{ source: '**', headers: Array(110_000).fill({ key: 'X', value: '1' }) }] } })));
  assert.ok(validate(headersRes.doc).ok);
  assert.equal(headersRes.notices.at(-1)?.code, 'import_work_spent');
  const headersTable = headersRes.doc.blocks.find((b) => b.type === 'table');
  const headerCodes = headersTable ? headersTable.rows[0][1].filter((n) => n.type === 'code').length : 0;
  assert.ok(headerCodes < 50_000, `expected < 50,000 header entries, got ${headerCodes}`);

  // A large but realistic Firebase config still imports completely without notices.
  const realistic = JSON.stringify({
    hosting: Array.from({ length: 10 }, (_, s) => ({
      target: `site-${s}`,
      public: `dist/site-${s}`,
      cleanUrls: true,
      ignore: ['firebase.json', '**/.*', '**/node_modules/**'],
      redirects: Array.from({ length: 10 }, (_, i) => ({ source: `/old-${i}`, destination: `/new-${i}`, type: 301 })),
      rewrites: Array.from({ length: 20 }, (_, i) => ({ source: `/api/${i}/**`, function: `fn${i}` })),
      headers: [{ source: '**/*.js', headers: [{ key: 'Cache-Control', value: 'max-age=3600' }] }],
    })),
    functions: Array.from({ length: 10 }, (_, i) => ({ source: `fn-${i}`, codebase: `cb-${i}`, runtime: 'nodejs20', predeploy: ['npm run lint', 'npm run build'] })),
    firestore: Array.from({ length: 10 }, (_, i) => ({ database: `db-${i}`, rules: `firestore-${i}.rules`, indexes: `firestore-${i}.indexes.json` })),
    emulators: { auth: { port: 9099 }, firestore: { port: 8080 }, hosting: { port: 5000 }, functions: { port: 5001 } },
  });
  const normalRes = fromFirebase(realistic);
  assert.deepEqual(normalRes.notices, []);
  assert.ok(validate(normalRes.doc).ok);
});

test('pre-parse budget rejection counts newlines in O(1) extra memory without splitting the input', () => {
  const huge = `{"hosting":[\n${'{},\n'.repeat(4_100_000)}{}]}`;
  const { result: { doc, notices }, grew: delta } = underBudget(1000, () => withHeap(() => fromFirebase(huge)));
  assert.ok(validate(doc).ok);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].code, 'import_work_spent');
  assert.equal(notices[0].lines, 4_100_002);
  assert.ok(delta < 20 * 1024 * 1024, `expected < 20 MiB heap growth, got ${(delta / 1024 / 1024).toFixed(1)} MiB`);
});

test('escaped top-level keys detect as firebase.json and match --from firebase while rejecting invalid escapes and unknown escaped keys', () => {
  const escaped = '{"\\u0068osting":{"public":"dist"}}';
  assert.equal(firebaseRoot(escaped), true);
  assert.equal(formatOf('firebase.json', escaped)?.id, 'firebase');
  const autoRes = importText('firebase.json', escaped);
  const directRes = fromFirebase(escaped, undefined, { title: 'firebase.json' });
  assert.deepEqual(autoRes, directRes);
  assert.deepEqual(autoRes.notices, []);
  assert.ok(validate(autoRes.doc).ok);
  assert.equal(autoRes.doc.blocks.filter((b) => b.type === 'heading').length, 1);

  const validEscaped = [
    '{"\\u0068\\u006f\\u0073\\u0074\\u0069\\u006e\\u0067":{"public":"dist"}}',
    '{"\\u0024schema":"https://example.com","\\u0066unctions":[{"source":"fn"}]}',
    '{"\\u0072\\u0065\\u006d\\u006f\\u0074\\u0065\\u0063\\u006f\\u006e\\u0066\\u0069\\u0067":{},"hosting":{}}',
  ];
  for (const text of validEscaped) {
    assert.equal(firebaseRoot(text), true, text);
    assert.equal(formatOf('firebase.json', text)?.id, 'firebase', text);
    assert.ok(!fromFirebase(text).failure, text);
  }

  const invalidEscaped = [
    '{"\\u123x":{"public":"dist"}}',
    '{"\\u123":{"public":"dist"}}',
    '{"\\q":{"public":"dist"}}',
    '{"hosting\n":{"public":"dist"}}',
    '{"\\\\u0068osting":{"public":"dist"}}',
    '{"\\u0065xtensions":{}}',
    '{"hosting":{},"\\u006eame":"unrelated"}',
    `{"${'\\u0061'.repeat(25)}":{}}`,
  ];
  for (const text of invalidEscaped) {
    assert.equal(firebaseRoot(text), false, text);
    assert.notEqual(formatOf('firebase.json', text)?.id, 'firebase', text);
  }
});

test('nested JSONC validation rejects malformed nested containers, numbers, literals and strings while keeping parity with fromFirebase', () => {
  const missingComma = '{"hosting":{"public":"dist" "cleanUrls":true}}';
  assert.equal(firebaseRoot(missingComma), false);
  assert.notEqual(formatOf('firebase.json', missingComma)?.id, 'firebase');
  assert.ok(fromFirebase(missingComma).failure);
  // Auto-import does not misclassify malformed JSON as Firebase and throw a Firebase usage failure.
  const fallback = importText('firebase.json', missingComma);
  assert.ok(fallback.doc && !fallback.failure);

  const malformed = [
    '{"hosting":[1 2]}',
    '{"hosting":{"a":}}',
    '{"hosting":{"a":]}}',
    '{"hosting":{"a":1,,}}',
    '{"hosting":[1,,]}',
    '{"hosting":{,}}',
    '{"hosting":[,]}',
    '{"hosting":{"a":{} "b":1}}',
    '{"hosting":[{} []]}',
    '{"hosting":{"a":1]}}',
    '{"hosting":[1}}',
    '{"hosting":{a:1}}',
    '{"hosting":{1:2}}',
    '{"hosting":{"a" 1}}',
    '{"hosting":{"a":01}}',
    '{"hosting":{"a":-01}}',
    '{"hosting":{"a":1.}}',
    '{"hosting":{"a":.5}}',
    '{"hosting":{"a":+1}}',
    '{"hosting":{"a":-}}',
    '{"hosting":{"a":1e}}',
    '{"hosting":{"a":1e+}}',
    '{"hosting":{"a":1.2.3}}',
    '{"hosting":01}',
    '{"hosting":1.}',
    '{"hosting":-}',
    '{"hosting":{"a":tru}}',
    '{"hosting":{"a":truee}}',
    '{"hosting":{"a":fals}}',
    '{"hosting":{"a":nul}}',
    '{"hosting":tru}',
    '{"hosting":truee}',
    '{"hosting":{"a":"\\u123x"}}',
    '{"hosting":{"a":"\\u123"}}',
    '{"hosting":{"a":"\\q"}}',
    '{"hosting":{"a":"\\x41"}}',
    '{"hosting":{"a":"raw\nline"}}',
    '{"hosting":{"a":"raw\ttab"}}',
    '{"hosting":{"a":"raw\u0000nul"}}',
    '{"hosting":{"a":"raw\u001fctl"}}',
    '{"hosting":{"a":"unterminated}}',
    '{"hosting":"\\u123x"}',
    '{"hosting":1/2}',
    '{"hosting":{/*/}}',
    '{"hosting":/* open}',
    '{"hosting":{} // c\r}',
  ];
  for (const text of malformed) {
    assert.equal(firebaseRoot(text), false, text);
    assert.notEqual(formatOf('firebase.json', text)?.id, 'firebase', text);
    // All malformed cases except leading-comma empty container artifacts fail downstream parsing too.
    if (text !== '{"hosting":{,}}' && text !== '{"hosting":[,]}') {
      assert.ok(fromFirebase(text).failure, text);
    }
  }

  const validJsonc = [
    '{"hosting":{"a":0,"b":-0,"c":123,"d":-45.67,"e":1e0,"f":1E+05,"g":-1.2e-3,"h":true,"i":false,"j":null}}',
    '{"hosting":{"esc":"\\"\\\\\\/\\b\\f\\n\\r\\t\\u0000\\u00ff\\uABCD"}}',
    '{"hosting":{"arr":[1, /* comment */ 2, // line\n],"obj":{"k":"v",},},}',
    '{"hosting":{/*/*/ "public": "dist" /*/*/}}',
  ];
  for (const text of validJsonc) {
    assert.equal(firebaseRoot(text), true, text);
    assert.equal(formatOf('firebase.json', text)?.id, 'firebase', text);
    assert.ok(!fromFirebase(text).failure, text);
  }
});

test('iterative nested validator handles 7.99M-depth and 16M-char inputs linearly with low heap', () => {
  const deepArrays = `{"hosting":${'['.repeat(7_990_000)}${']'.repeat(7_990_000)}}`;
  const deepObjects = `{"hosting":${'{"a":'.repeat(2_600_000)}1${'}'.repeat(2_600_000)}}`;
  const flat16m = `{"hosting":{"ignore":["${'x'.repeat(15_999_900)}"]}}`;
  // Flatten V8 ConsStrings before measuring heap growth.
  assert.equal(deepArrays.charCodeAt(0), 123);
  assert.equal(deepObjects.charCodeAt(0), 123);
  assert.equal(flat16m.charCodeAt(0), 123);

  const calls = [deepArrays, deepObjects, flat16m].map((text) => underBudget(500, () => withHeap(() => firebaseRoot(text))));
  assert.deepEqual(calls.map(({ result }) => result), [true, true, true]);
  const delta = calls.reduce((sum, { grew }) => sum + grew, 0);
  assert.ok(delta < 8 * 1024 * 1024, `expected < 8 MiB heap growth, got ${(delta / 1024 / 1024).toFixed(1)} MiB`);
});
