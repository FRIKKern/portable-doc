// SPDX-License-Identifier: Apache-2.0
// fromTurbo reads a Turborepo turbo.json (turbo-import.js): the file's name as the title, a facts table, the
// Tasks table with ^name explained, a Run order list sorted by dependsOn, the 1.x pipeline key and a cycle
// each with a notice; comments and trailing commas allowed; env names only; a .json taken only by its root;
// text kept as text; and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/turbo.js';
import { CYCLE, PIPELINE, fromTurbo, turboRoot } from './turbo-import.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, a table as its rows of cell
// words joined by ' | ', a list as its items' words.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content);

const TURBO = `{
  // Turborepo 2
  "$schema": "https://turbo.build/schema.json",
  "globalDependencies": [".env", "tsconfig.json"],
  "globalEnv": ["CI", "NPM_TOKEN=abc123"],
  "tasks": {
    "test": { "dependsOn": ["build"], "inputs": ["src/**", "test/**"], },
    /* builds every package after its dependencies */
    "build": { "dependsOn": ["^build"], "outputs": ["dist/**", ".next/**"], "env": ["API_URL", "STRIPE_SECRET_KEY"] },
    "web#deploy": { "dependsOn": ["web#build", "test"], "cache": false, "passThroughEnv": ["DEPLOY_TOKEN"] },
    "web#build": { "dependsOn": ["^build"], "outputs": ["dist/**?token=xyz789"] },
    "dev": { "cache": false, "persistent": true },
  },
}`;

test('a turbo.json with build (^build), test, dev (persistent, no cache), a pkg#task dependency, outputs and env imports to its facts, tasks and run order', () => {
  const { doc, notices } = fromTurbo(TURBO, undefined, { title: 'turbo.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'turbo.json');
  assert.deepEqual(doc.blocks.map(short), [
    ['Field | Value', '$schema | [https://turbo.build/schema.json](https://turbo.build/schema.json)', 'globalDependencies | .env, tsconfig.json', 'globalEnv | CI, NPM_TOKEN'],
    '## Tasks',
    [
      'Task | Depends on | Outputs | Inputs | Cache | Persistent | Env',
      'test | build |  | src/**, test/** | yes | no | ',
      'build | ^build: build in each dependency first | dist/**, .next/** |  | yes | no | API_URL, STRIPE_SECRET_KEY',
      'web#deploy | web#build, test |  |  | no | no | DEPLOY_TOKEN',
      'web#build | ^build: build in each dependency first | dist/**?token=(hidden) |  | yes | no | ',
      'dev |  |  |  | no | yes | ',
    ],
    '## Run order',
    ['- build', '- dev', '- test', '- web#build', '- web#deploy'],
  ]);
  for (const secret of ['abc123', 'xyz789', 'Turborepo 2', 'builds every']) assert.ok(!JSON.stringify(doc).includes(secret), secret);
});

test('the 1.x pipeline key is read as tasks with its notice; a two-task cycle gives the cycle notice', () => {
  const old = fromTurbo(JSON.stringify({ pipeline: { build: { outputs: ['dist/**'] }, lint: {} } }));
  assert.ok(validate(old.doc).ok);
  assert.deepEqual(old.notices.map((n) => n.code), [PIPELINE]);
  assert.deepEqual(old.doc.blocks.map(short).slice(-1), [['- build', '- lint']]);
  const cycle = fromTurbo(JSON.stringify({ tasks: { a: { dependsOn: ['b'] }, b: { dependsOn: ['a'] }, c: {} } }));
  assert.ok(validate(cycle.doc).ok);
  assert.deepEqual(cycle.notices.map((n) => [n.code, n.path]), [[CYCLE, '/blocks/4']]);
  assert.deepEqual(cycle.doc.blocks.map(short).slice(-2), [['- c'], 'These tasks depend on each other in a cycle and have no run order: a, b']);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromTurbo(JSON.stringify({ tasks: { '<b>{x}</b>': { dependsOn: ['^{a}'], outputs: ['<out>/**'], env: ['<E>'] } } }), undefined, { title: '<t>{.json}' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<t>{.json}');
  assert.deepEqual(doc.blocks.map(short), [
    '## Tasks',
    ['Task | Depends on | Outputs | Inputs | Cache | Persistent | Env', '<b>{x}</b> | ^{a}: {a} in each dependency first | <out>/** |  | yes | no | <E>'],
    '## Run order',
    ['- <b>{x}</b>'],
  ]);
});

test('a .json is taken only when it holds a turbo $schema or tasks with task settings; not JSON fails', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ name: '@acme/lights', version: '1.0.0', scripts: { build: 'turbo run build' } }),
    JSON.stringify({ tasks: { build: { command: 'make' } } }),
    JSON.stringify([{ tasks: { build: { dependsOn: [] } } }]),
  ];
  for (const text of NOT) {
    assert.equal(turboRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'turbo', text);
  }
  assert.equal(formatOf('turbo.json', TURBO)?.id, 'turbo');
  assert.equal(formatOf('turbo.json', '// x\n{"tasks": {"build": {"outputs": []}}}')?.id, 'turbo');
  assert.equal(formatOf('pipeline.turbo', '{}')?.id, 'turbo');
  assert.match(fromTurbo('not json').failure.message, /not a turbo\.json: its text is not JSON/);
  assert.match(fromTurbo('[1]').failure.message, /its root is not an object/);
  // A comment marker inside a string is kept.
  assert.equal(fromTurbo('{"tasks": {"a": {"outputs": ["//x/*y*/", "a,]"]}}}').doc.blocks[1].rows[0][2][0].value, '//x/*y*/, a,]');
});

test('a 10,000-deep object, 100,000 tasks, a dependsOn chain of 50,000 and a 5 MB glob end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const many = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`t${i}`, { outputs: ['dist/**'] }]));
  const chain = Object.fromEntries(Array.from({ length: 50_000 }, (_, i) => [`t${i}`, { dependsOn: i ? [`t${i - 1}`] : [] }]));
  const CASES = {
    deep: JSON.stringify({ tasks: { a: { outputs: 'DEEP' }, ...many } }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    many: JSON.stringify({ tasks: many }),
    chain: JSON.stringify({ tasks: chain }),
    glob: JSON.stringify({ tasks: { build: { outputs: ['*'.repeat(5_000_000)] } } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromTurbo(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this turbo.json was not read: the import's work budget ran out.", name);
  }
  // A million comment openers and escapes are one linear scan: not JSON, said as much.
  assert.match(underBudget(1000, () => fromTurbo(`{${'/*'.repeat(1_000_000)}${'"\\\\'.repeat(1_000_000)}`)).failure.message, /not JSON/);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'repo/turbo.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'turbo.json');
  assert.deepEqual(doc.blocks.map(short).slice(1), [
    '## Tasks',
    ['Task | Depends on | Outputs | Inputs | Cache | Persistent | Env', 'build | ^build: build in each dependency first | dist/** |  | yes | no | ', 'test | build |  |  | yes | no | ', 'dev |  |  |  | no | yes | '],
    '## Run order',
    ['- build', '- dev', '- test'],
  ]);
  assert.deepEqual(format.ends, ['turbo', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.json', JSON.stringify({ title: 'Doc', blocks: [] })), undefined);
});
