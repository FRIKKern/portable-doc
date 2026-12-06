// SPDX-License-Identifier: Apache-2.0
// fromTurbo reads a Turborepo turbo.json (turbo-import.js): the file's name as the title, a facts table, a Tasks
// table in file order with ^ dependencies explained, a Run order sorted from dependsOn, a cycle and 1.x's pipeline
// key each with a notice; env names only and secret-named settings hidden; JSONC read; a .json taken only by its
// root; text kept as text; and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/turbo.js';
import { fromTurbo, stripJsonc, turboRoot } from './turbo-import.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a
// table as its rows of cell words joined by ' | ', a list as its items' words.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content));
const HEAD = 'Task | Depends on | Outputs | Inputs | Cache | Persistent | Env';

const TURBO = `{
  "$schema": "https://turbo.build/schema.json",
  // Shared by every task.
  "globalDependencies": [".env", "tsconfig.json"],
  "globalEnv": ["CI", "API_TOKEN=abc123"],
  "ui": "tui",
  "remoteCache": { "enabled": true, "token": "s3cret", },
  "tasks": {
    "build": { "dependsOn": ["^build"], "outputs": ["dist/**", "!dist/cache/**"], "env": ["NODE_ENV"] },
    /* tests need the build */
    "test": { "dependsOn": ["build"], "inputs": ["src/**", "test/**"] },
    "dev": { "cache": false, "persistent": true },
    "deploy": { "dependsOn": ["test", "docs#build"] },
    "lint": {},
  },
}`;

test('a turbo.json with build (^build), test, dev (persistent, no cache), a pkg#task dependency, outputs and env imports to its facts, Tasks table and Run order', () => {
  const { doc, notices } = fromTurbo(TURBO, undefined, { title: 'turbo.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'turbo.json');
  assert.deepEqual(doc.blocks.map(short), [
    ['Setting | Value', '$schema | [https://turbo.build/schema.json](https://turbo.build/schema.json)', 'ui | tui', 'remoteCache.enabled | true', 'remoteCache.token | (hidden)', 'globalDependencies | `.env`, `tsconfig.json`', 'globalEnv | `CI`, `API_TOKEN`'],
    '## Tasks',
    'A ^ before a task in Depends on means this task in each dependency first.',
    [HEAD, '`build` | `^build` | `dist/**`, `!dist/cache/**` |  | yes | no | `NODE_ENV`', '`test` | `build` |  | `src/**`, `test/**` | yes | no | ', '`dev` |  |  |  | no | yes | ', '`deploy` | `test`, `docs#build` |  |  | yes | no | ', '`lint` |  |  |  | yes | no | '],
    '## Run order',
    ['`build`', '`dev`', '`lint`', '`test`', '`deploy`'],
  ]);
  assert.doesNotMatch(JSON.stringify(doc), /abc123|s3cret/);
});

test("1.x's pipeline key is read with its notice, a $NAME dependency as an env name", () => {
  const { doc, notices } = fromTurbo(JSON.stringify({ pipeline: { build: { dependsOn: ['^build', '$GITHUB_SHA'] }, lint: { outputs: [] } } }));
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices.map((n) => n.code), ['turbo_pipeline']);
  assert.deepEqual(doc.blocks.map(short).at(2), [HEAD, '`build` | `^build` |  |  | yes | no | `GITHUB_SHA`', '`lint` |  |  |  | yes | no | ']);
});

test('a two-task cycle gives the cycle notice, a task after it said with it; the tasks outside it keep their order', () => {
  const { doc, notices } = fromTurbo(JSON.stringify({ tasks: { a: { dependsOn: ['b'] }, b: { dependsOn: ['a'] }, c: {}, d: { dependsOn: ['a'] } } }));
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices.map((n) => [n.code, n.tasks]), [['turbo_cycle', ['a', 'b', 'd']]]);
  assert.deepEqual(doc.blocks.map(short).slice(-3), ['## Run order', ['`c`'], 'These tasks are in a dependsOn cycle or wait on one, so they have no order: `a`, `b`, `d`']);
});

test('JSONC: comments and trailing commas go, strings keep // and , as written', () => {
  assert.deepEqual(JSON.parse(stripJsonc('{"a": "x // y, ]", /* c */ "b": [1, 2, ], // d\n "c": "/*",}')), { a: 'x // y, ]', b: [1, 2], c: '/*' });
});

test('a .json is taken only when its root has a turbo $schema, or only turbo.json keys with tasks or pipeline', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ name: 'web', version: '1.0.0', scripts: { build: 'turbo run build' }, dependencies: { turbo: '^2' } }),
    JSON.stringify({ tasks: { a: {} }, name: 'tasks-app' }),
    JSON.stringify({ meta: { tasks: {} } }),
    JSON.stringify([{ tasks: {} }]),
    JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object' }),
  ];
  for (const text of NOT) {
    assert.equal(turboRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'turbo', text);
  }
  assert.equal(formatOf('turbo.json', TURBO)?.id, 'turbo');
  assert.equal(formatOf('turbo.json', '{ "tasks": { "build": {} } }')?.id, 'turbo');
  assert.equal(formatOf('turbo.json', '{ "$schema": "https://turborepo.com/schema.json", "extends": ["//"] }')?.id, 'turbo');
  assert.match(fromTurbo('not json').failure.message, /not JSON/);
  assert.match(fromTurbo('{"ui": "tui"}').failure.message, /no tasks/);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromTurbo(JSON.stringify({ ui: '<b>{x}</b>', tasks: { '<script>': { dependsOn: ['{{ a }}'], outputs: ['<out>/{a,b}/**'] }, '{{ a }}': {} } }), undefined, { title: '<t>{x}.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<t>{x}.json');
  assert.deepEqual(doc.blocks.map(short), [
    ['Setting | Value', 'ui | <b>{x}</b>'],
    '## Tasks',
    [HEAD, '`<script>` | `{{ a }}` | `<out>/{a,b}/**` |  | yes | no | ', '`{{ a }}` |  |  |  | yes | no | '],
    '## Run order',
    ['`{{ a }}`', '`<script>`'],
  ]);
});

test('a 10,000-deep object, 100,000 tasks, a 50,000-long dependsOn chain and a 5 MB glob end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const many = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`t${i}`, { outputs: ['dist/**'] }]));
  const chain = Object.fromEntries(Array.from({ length: 50_000 }, (_, i) => [`t${i}`, { dependsOn: i ? [`t${i - 1}`] : [] }]));
  const glob = 'a/'.repeat(2_500_000);
  const CASES = {
    deep: JSON.stringify({ remoteCache: 'DEEP', tasks: many }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    tasks: JSON.stringify({ tasks: many }),
    chain: JSON.stringify({ tasks: chain }),
    glob: JSON.stringify({ tasks: { a: { outputs: [glob] }, b: { inputs: [glob] }, c: { outputs: [glob] } } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromTurbo(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this turbo.json was not read: the import's work budget ran out.", name);
  }
  // One 5 MB glob within the budget is read whole.
  const one = underBudget(1000, () => fromTurbo(JSON.stringify({ tasks: { a: { outputs: [glob] } } })));
  assert.deepEqual(one.notices, []);
  assert.equal(one.doc.blocks[1].rows[0][2][0].value.length, 5_000_000);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'apps/web/turbo.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'turbo.json');
  assert.deepEqual(doc.blocks.map(short), [
    ['Setting | Value', '$schema | [https://turbo.build/schema.json](https://turbo.build/schema.json)', 'globalEnv | `CI`'],
    '## Tasks',
    'A ^ before a task in Depends on means this task in each dependency first.',
    [HEAD, '`build` | `^build` | `dist/**` |  | yes | no | ', '`test` | `build` |  |  | yes | no | `NODE_ENV`', '`dev` |  |  |  | no | yes | '],
    '## Run order',
    ['`build`', '`dev`', '`test`'],
  ]);
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its root.
  assert.deepEqual(format.ends, ['turbo', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.turbo', '{}')?.id, 'turbo');
  assert.equal(formatOf('doc.json', JSON.stringify({ title: 'Doc', blocks: [] })), undefined);
});
