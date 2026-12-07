// SPDX-License-Identifier: Apache-2.0
// fromRenovate reads a Renovate config (renovate-import.js): comments and trailing commas allowed, the file name as
// the title, a facts table with the schedule in words, package rules in order, grouping, host rules with their
// credentials hidden and other settings by name; a .json taken only by its root; text kept as text; and hostile
// inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/renovate.js';
import { fromRenovate, renovateRoot, stripJsonc } from './renovate-import.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a table as
// its rows of cell words joined by ' | ', a list as its items' words.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content));

const CONFIG = `{
  // Renovate for the lights app.
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": ["config:recommended", ":semanticCommits", "group:monorepos"],
  "timezone": "Europe/Oslo",
  "schedule": ["before 6am on monday", "0 3 * * 6"], /* weekly, plus Saturday night */
  "automerge": false,
  "rangeStrategy": "bump",
  "prConcurrentLimit": 5,
  "labels": ["dependencies", "renovate"],
  "lockFileMaintenance": { "enabled": true, "schedule": ["before 4am on the first day of the month"] },
  "npmToken": "npm_abc123",
  "dependencyDashboard": true,
  "packageRules": [
    { "matchUpdateTypes": ["minor", "patch"], "matchCurrentVersion": "!/^0/", "automerge": true },
    { "matchPackageNames": ["eslint", "/^@typescript-eslint/"], "groupName": "lint tools", "schedule": ["every weekend"] },
    { "matchDepTypes": ["devDependencies"], "addLabels": ["dev"] },
    { "matchPackageNames": ["react"], "matchUpdateTypes": ["major"], "enabled": false, }, // later wins
  ],
  "hostRules": [
    { "matchHost": "https://deploy:hunter2@npm.example.com/", "hostType": "npm", "token": "tok_abc123" },
    { "matchHost": "github.com", "username": "bot", "password": "s3cret" },
    { "hostType": "docker", "encrypted": { "password": "wcFMA" } },
  ],
}`;

test('a renovate.json with comments, presets, a schedule, automerge, four package rules and host rules imports to its facts, rules and groups, every credential hidden', () => {
  const { doc, notices } = fromRenovate(CONFIG, undefined, { title: 'renovate.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'renovate.json');
  assert.deepEqual(doc.blocks.map(short), [
    [
      'Setting | Value',
      'extends | `config:recommended`, `:semanticCommits`, `group:monorepos`',
      'timezone | Europe/Oslo',
      'schedule | `before 6am on monday`, `0 3 * * 6`',
      'schedule in words | before 6am on monday; at 03:00 on Saturday',
      'automerge | no',
      'rangeStrategy | `bump`',
      'prConcurrentLimit | 5',
      'labels | dependencies, renovate',
      'lock file maintenance | on, before 4am on the first day of the month',
    ],
    '## Package rules',
    'Rules apply in this order: where two rules match a package, the later one wins.',
    [
      '# | Matches | Effect',
      '1 | `matchUpdateTypes: minor, patch`; `matchCurrentVersion: !/^0/` | automerge',
      '2 | `matchPackageNames: eslint, /^@typescript-eslint/` | group "lint tools"; schedule every weekend',
      '3 | `matchDepTypes: devDependencies` | adds labels dev',
      '4 | `matchPackageNames: react`; `matchUpdateTypes: major` | disabled',
    ],
    '## Grouping',
    ['lint tools: rule 2', '`group:monorepos`: a preset, not read'],
    '## Host rules',
    ['Host | Type | Settings', 'https://(hidden)@npm.example.com/ | npm | token: (hidden)', 'github.com |  | username: bot, password: (hidden)', '(any host) | docker | encrypted: (hidden)'],
    'Other settings: npmToken, dependencyDashboard',
  ]);
  for (const secret of ['hunter2', 'tok_abc123', 's3cret', 'wcFMA', 'npm_abc123']) assert.ok(!JSON.stringify(doc).includes(secret), secret);
  // The same through import's table, by the .json's root, and a .renovaterc by its name.
  assert.deepEqual(importText('renovate.json', CONFIG), { doc, notices });
  assert.equal(importText('.renovaterc', CONFIG).doc.title, '.renovaterc');
});

test('a .json is taken only by a Renovate $schema, packageRules or a Renovate preset first in extends', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ name: '@acme/lights', version: '1.0.0', scripts: { build: 'tsc' }, dependencies: { zod: '^3.0.0' } }),
    JSON.stringify({ name: 'acme/lights', require: { php: '^8' } }),
    JSON.stringify({ extends: './tsconfig.base.json', compilerOptions: { strict: true } }),
    JSON.stringify({ extends: ['eslint:recommended'], rules: {} }),
    JSON.stringify({ meta: { packageRules: [] } }),
    JSON.stringify([{ packageRules: [] }]),
    JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object' }),
  ];
  for (const text of NOT) {
    assert.equal(renovateRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'renovate', text);
  }
  assert.equal(formatOf('doc.json', NOT[0]), undefined);
  for (const text of [CONFIG, '{"extends": ["config:recommended"]}', '{"extends": ["github>acme/renovate-config"]}', '// c\n{"packageRules": [],}']) assert.equal(formatOf('renovate.json', text)?.id, 'renovate', text);
  assert.equal(formatOf('.renovaterc', '{}')?.id, 'renovate');
  assert.match(fromRenovate('not json').failure.message, /not JSON/);
  assert.match(fromRenovate('[1]').failure.message, /not an object/);
  // Comments and trailing commas go; a // or /* inside a string stays.
  assert.deepEqual(JSON.parse(stripJsonc('{"a": "x // y /* z */", /* c */ "b": [1, 2,], // d\n}')), { a: 'x // y /* z */', b: [1, 2] });
});

test('{ } < > in the text stay text, as written', () => {
  const text = JSON.stringify({ extends: ['config:recommended'], timezone: '<b>{x}</b>', labels: ['{{ name }}', '<script>'], packageRules: [{ matchPackageNames: ['<a>', '{b}'], groupName: '<g>{}' }] });
  const { doc, notices } = fromRenovate(text);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    ['Setting | Value', 'extends | `config:recommended`', 'timezone | <b>{x}</b>', 'labels | {{ name }}, <script>'],
    '## Package rules',
    'Rules apply in this order: where two rules match a package, the later one wins.',
    ['# | Matches | Effect', '1 | `matchPackageNames: <a>, {b}` | group "<g>{}"'],
    '## Grouping',
    ['<g>{}: rule 1'],
  ]);
});

test('a 10,000-deep object, 100,000 package rules and 5 MB strings end with the budget notice, and an unclosed 1 MB /* fails, each under 1 s', () => {
  const n = 10_000;
  const packageRules = Array.from({ length: 100_000 }, (_, i) => ({ matchPackageNames: [`dep-${i}`], automerge: true }));
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    deep: JSON.stringify({ extends: ['config:recommended'], x: 'DEEP', packageRules }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    rules: JSON.stringify({ packageRules }),
    long: JSON.stringify({ timezone: long, labels: [long, long] }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromRenovate(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this Renovate config was not read: the import's work budget ran out.", name);
  }
  const open = underBudget(1000, () => fromRenovate(`{"extends": ["config:recommended"] /*${' x'.repeat(500_000)}`));
  assert.match(open.failure.message, /never closed/);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'renovate.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'renovate.json');
  assert.deepEqual(doc.blocks.map(short), [
    ['Setting | Value', 'extends | `config:recommended`, `group:monorepos`', 'timezone | Europe/Oslo', 'schedule | `before 6am on monday`', 'schedule in words | before 6am on monday'],
    '## Package rules',
    'Rules apply in this order: where two rules match a package, the later one wins.',
    ['# | Matches | Effect', '1 | `matchUpdateTypes: minor, patch` | automerge', '2 | `matchPackageNames: eslint, prettier` | group "lint tools"'],
    '## Grouping',
    ['lint tools: rule 2', '`group:monorepos`: a preset, not read'],
  ]);
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its root.
  assert.deepEqual(format.ends, ['renovaterc', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
});
