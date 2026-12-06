// SPDX-License-Identifier: Apache-2.0
// fromPackageJson reads an npm package.json (packagejson-import.js): name and version as the title, the
// description, a facts table, scripts with pre/post noted, bin commands, a flattened exports map, engines and
// os/cpu lines, and each dependency kind sorted with its range as written; a .json taken only by its root; text
// kept as text; and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/packagejson.js';
import { fromPackageJson, packageJsonRoot } from './packagejson-import.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a
// table as its rows of cell words joined by ' | '.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const read = (pkg) => fromPackageJson(JSON.stringify(pkg), undefined, { title: 'package' });

const PKG = {
  name: '@acme/lights',
  version: '2.1.0',
  description: 'Turns   the lights on.',
  license: 'MIT',
  homepage: 'https://example.com/lights',
  repository: { type: 'git', url: 'https://github.com/acme/lights.git', directory: 'packages/lights' },
  type: 'module',
  main: './dist/index.cjs',
  types: './dist/index.d.ts',
  private: false,
  workspaces: ['packages/*', 'tools/*'],
  scripts: { prebuild: 'rm -rf dist', build: 'tsc -p .', postbuild: 'node scripts/stamp.js', test: 'node --test', deploy: 'API_TOKEN=abc123 ./deploy.sh', prepare: 'husky' },
  bin: { lights: './bin/lights.js', 'lights-dim': './bin/dim.js' },
  exports: {
    '.': { types: './dist/index.d.ts', node: { import: './dist/node.mjs', require: './dist/node.cjs' }, default: './dist/index.js' },
    './extra': ['./dist/extra.js', './dist/extra-old.js'],
    './internal/*': null,
    './package.json': './package.json',
  },
  engines: { node: '>=20', npm: '>=10' },
  os: ['darwin', 'linux'],
  cpu: ['x64', 'arm64'],
  dependencies: { zod: '^3.23.0', chalk: '^5.3.0', '@acme/core': 'workspace:*' },
  devDependencies: { typescript: '~5.6.0', 'local-tool': 'file:../tool' },
  peerDependencies: { react: '>=18 <20' },
  optionalDependencies: { fsevents: '2.3.3' },
};

test('a package.json with pre/post scripts, bin, a nested exports map, engines, workspaces and each dependency kind imports to its facts, tables and flattened exports', () => {
  const { doc, notices } = read(PKG);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '@acme/lights 2.1.0');
  assert.deepEqual(doc.blocks.map(short), [
    'Turns the lights on.',
    [
      'Field | Value',
      'license | MIT',
      'homepage | [https://example.com/lights](https://example.com/lights)',
      'repository | [https://github.com/acme/lights.git](https://github.com/acme/lights.git) (packages/lights)',
      'type | module',
      'main | `./dist/index.cjs`',
      'types | `./dist/index.d.ts`',
      'private | false',
      'workspaces | packages/*, tools/*',
    ],
    '## Scripts',
    [
      'Script | Runs | Note',
      '`prebuild` | `rm -rf dist` | runs before build',
      '`build` | `tsc -p .` | ',
      '`postbuild` | `node scripts/stamp.js` | runs after build',
      '`test` | `node --test` | ',
      '`deploy` | `API_TOKEN=(hidden) ./deploy.sh` | ',
      '`prepare` | `husky` | ',
    ],
    '## Commands',
    ['Command | File', '`lights` | `./bin/lights.js`', '`lights-dim` | `./bin/dim.js`'],
    '## Exports',
    [
      'Subpath | Condition | File',
      '`.` | types | `./dist/index.d.ts`',
      '`.` | node, import | `./dist/node.mjs`',
      '`.` | node, require | `./dist/node.cjs`',
      '`.` | default | `./dist/index.js`',
      '`./extra` | (any) | `./dist/extra.js`',
      '`./extra` | (any) | `./dist/extra-old.js`',
      '`./internal/*` | (any) | (blocked)',
      '`./package.json` | (any) | `./package.json`',
    ],
    'Engines: node >=20, npm >=10',
    'OS: darwin, linux',
    'CPU: x64, arm64',
    '## Dependencies',
    ['Package | Range', '`@acme/core` | `workspace:*`', '`chalk` | `^5.3.0`', '`zod` | `^3.23.0`'],
    '## Dev dependencies',
    ['Package | Range', '`local-tool` | `file:../tool`', '`typescript` | `~5.6.0`'],
    '## Peer dependencies',
    ['Package | Range', '`react` | `>=18 <20`'],
    '## Optional dependencies',
    ['Package | Range', '`fsevents` | `2.3.3`'],
  ]);
  assert.ok(!JSON.stringify(doc).includes('abc123'));
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('package.json', JSON.stringify(PKG)), { doc, notices });
});

test('a Bearer header, an _authToken setting, a quoted secret setting and a --password value in scripts are hidden', () => {
  const scripts = {
    hook: 'curl -H "Authorization: Bearer planted-one" https://example.com/hook',
    login: 'npm config set //registry.example.com/:_authToken=planted-two',
    serve: 'cross-env "SECRET_KEY=planted-three" node server.js',
    seed: 'mysql --password planted-four -u root < seed.sql',
  };
  const { doc } = read({ name: 'leaky', version: '1.0.0', scripts });
  assert.ok(validate(doc).ok);
  for (const planted of ['planted-one', 'planted-two', 'planted-three', 'planted-four']) assert.ok(!JSON.stringify(doc).includes(planted), planted);
  assert.deepEqual(short(doc.blocks.find((b) => b.type === 'table' && words(b.head[0]) === 'Script')), [
    'Script | Runs | Note',
    '`hook` | `curl -H "Authorization: Bearer (hidden)" https://example.com/hook` | ',
    '`login` | `npm config set //registry.example.com/:_authToken=(hidden)` | ',
    '`serve` | `cross-env "SECRET_KEY=(hidden)" node server.js` | ',
    '`seed` | `mysql --password (hidden) -u root < seed.sql` | ',
  ]);
});

test('a bin string names the package without its scope; an exports string is the "." subpath; a conditions-only map is "."', () => {
  const { doc } = read({ name: '@acme/dim', version: '1.0.0', bin: './cli.js', exports: { import: './a.mjs', require: './a.cjs' } });
  assert.deepEqual(doc.blocks.map(short), [
    '## Commands',
    ['Command | File', '`dim` | `./cli.js`'],
    '## Exports',
    ['Subpath | Condition | File', '`.` | import | `./a.mjs`', '`.` | require | `./a.cjs`'],
  ]);
  assert.deepEqual(read({ name: 'x', version: '1.0.0', exports: './x.js' }).doc.blocks.map(short).at(-1), ['Subpath | Condition | File', '`.` | (any) | `./x.js`']);
});

test('a .json is taken only when its root has name, version and scripts, dependencies, exports or bin', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ openapi: '3.1.0', info: { title: 'Pets', version: '1.0' }, paths: {} }),
    JSON.stringify({ name: 'lights', version: '1.0.0', description: 'no scripts' }),
    JSON.stringify({ name: 'lights', scripts: { build: 'tsc' } }),
    JSON.stringify({ meta: { name: 'lights', version: '1.0.0', scripts: {} } }),
    JSON.stringify([{ name: 'lights', version: '1.0.0', scripts: {} }]),
  ];
  for (const text of NOT) {
    assert.equal(packageJsonRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'packagejson', text);
  }
  assert.equal(formatOf('doc.json', NOT[0]), undefined);
  assert.equal(formatOf('openapi.json', NOT[1])?.id, 'openapi');
  assert.equal(formatOf('package.json', JSON.stringify(PKG))?.id, 'packagejson');
  assert.equal(formatOf('package.json', JSON.stringify({ name: 'x', version: '0.1.0', bin: 'x.js' }))?.id, 'packagejson');
  assert.match(fromPackageJson('not json').failure.message, /not JSON/);
  assert.match(fromPackageJson('[1]').failure.message, /not a package\.json/);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = read({ name: '<b>{x}</b>', version: '1.0.0', description: 'Use {{ name }} or <script>', scripts: { '<s>': 'echo "{}" > out.txt < in.txt' }, dependencies: { '{a}': '<2 || >3' } });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<b>{x}</b> 1.0.0');
  assert.deepEqual(doc.blocks.map(short), [
    'Use {{ name }} or <script>',
    '## Scripts',
    ['Script | Runs | Note', '`<s>` | `echo "{}" > out.txt < in.txt` | '],
    '## Dependencies',
    ['Package | Range', '`{a}` | `<2 || >3`'],
  ]);
});

test('a 10,000-deep exports map, 100,000 dependencies and 5 MB script commands end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const dependencies = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`dep-${i}`, `^${i}.0.0`]));
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    deep: JSON.stringify({ name: 'deep', version: '1.0.0', exports: 'DEEP' }).replace('"DEEP"', `${'{"a":'.repeat(n)}"./a.js"${'}'.repeat(n)}`),
    dependencies: JSON.stringify({ name: 'many', version: '1.0.0', dependencies }),
    long: JSON.stringify({ name: 'long', version: '1.0.0', scripts: { a: long, b: long, c: long } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPackageJson(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this package.json was not read: the import's work budget ran out.", name);
  }
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'package.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, '@acme/lights 1.2.0');
  assert.deepEqual(doc.blocks.map(short), [
    'Turns the lights on.',
    ['Field | Value', 'license | MIT', 'type | module'],
    '## Scripts',
    ['Script | Runs | Note', '`pretest` | `npm run build` | runs before test', '`test` | `node --test` | '],
    '## Commands',
    ['Command | File', '`lights` | `./bin/lights.js`'],
    '## Exports',
    ['Subpath | Condition | File', '`.` | types | `./index.d.ts`', '`.` | import | `./index.js`'],
    'Engines: node >=20',
    '## Dependencies',
    ['Package | Range', '`chalk` | `^5.3.0`', '`zod` | `^3.23.0`'],
  ]);
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its root.
  assert.deepEqual(format.ends, ['packagejson', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.packagejson', '{}')?.id, 'packagejson');
});
