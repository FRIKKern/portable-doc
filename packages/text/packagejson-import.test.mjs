// SPDX-License-Identifier: Apache-2.0
// fromPackageJson reads an npm package.json (packagejson-import.js): name and version as the title, description as
// the intro, a facts table, Scripts with pre and post noted, Commands from bin, Exports flattened, engines, os and
// cpu as lines, and each kind of dependencies sorted with ranges as written; { } < > kept as text; a doc or an
// OpenAPI JSON never taken; and hostile files cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { fromPackageJson } from './packagejson-import.js';
import { format } from './formats/packagejson.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `# ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const CUT = "The rest of this package was not read: the import's work budget ran out.";

const PKG = {
  name: '@acme/pets',
  version: '2.1.0',
  description: 'Pets for   everyone.',
  license: 'MIT',
  homepage: 'https://pets.example.com',
  repository: { type: 'git', url: 'git+https://example.com/acme/pets.git' },
  type: 'module',
  main: './dist/index.cjs',
  types: './dist/index.d.ts',
  private: true,
  workspaces: ['packages/*', 'tools/cli'],
  scripts: { prebuild: 'rimraf dist', build: 'tsc -p .', postbuild: 'node copy.js', prepare: 'husky', pretest: 'npm run lint', test: 'node --test', postinstall: 'node setup.js' },
  bin: { pets: './bin/pets.js', 'pets-admin': './bin/admin.js' },
  exports: {
    '.': { types: './dist/index.d.ts', import: { node: './dist/node.mjs', default: './dist/index.mjs' }, require: './dist/index.cjs' },
    './feed': ['./dist/feed.mjs', './dist/feed.js'],
    './internal/*': null,
    './package.json': './package.json',
  },
  engines: { node: '>=18', npm: '>=9' },
  os: ['darwin', 'linux'],
  cpu: ['x64', 'arm64'],
  dependencies: { zod: '^3.22.0', 'left-pad': '~1.3.0', '@acme/core': 'workspace:^' },
  devDependencies: { typescript: '5.4.5', local: 'file:../local' },
  peerDependencies: { react: '>=18' },
  optionalDependencies: { fsevents: '*' },
};

test('a package.json with each part imports to its facts, scripts, commands, flattened exports, platform and sorted dependencies', () => {
  const { doc, notices } = format.read(JSON.stringify(PKG), { name: 'package.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '@acme/pets 2.1.0');
  assert.deepEqual(doc.blocks.map(short), [
    'Pets for everyone.',
    ['Field | Value', 'License | MIT', 'Homepage | [https://pets.example.com](https://pets.example.com)', 'Repository | [git+https://example.com/acme/pets.git](https://example.com/acme/pets.git)', 'Type | module', 'Main | `./dist/index.cjs`', 'Types | `./dist/index.d.ts`', 'Private | yes', 'Workspaces | packages/*, tools/cli'],
    '# Scripts',
    ['Script | Command | Note', '`prebuild` | `rimraf dist` | runs before build', '`build` | `tsc -p .` | ', '`postbuild` | `node copy.js` | runs after build', '`prepare` | `husky` | ', '`pretest` | `npm run lint` | runs before test', '`test` | `node --test` | ', '`postinstall` | `node setup.js` | runs after install'],
    '# Commands',
    ['Command | File', '`pets` | `./bin/pets.js`', '`pets-admin` | `./bin/admin.js`'],
    '# Exports',
    ['Subpath | Condition | File', '`.` | types | `./dist/index.d.ts`', '`.` | import > node | `./dist/node.mjs`', '`.` | import > default | `./dist/index.mjs`', '`.` | require | `./dist/index.cjs`', '`./feed` |  | `./dist/feed.mjs`', '`./feed` |  | `./dist/feed.js`', '`./internal/*` |  | (not exported)', '`./package.json` |  | `./package.json`'],
    '# Platform', 'Engines: node >=18; npm >=9.', 'OS: darwin, linux.', 'CPU: x64, arm64.',
    '# Dependencies', ['Package | Range', '`@acme/core` | `workspace:^`', '`left-pad` | `~1.3.0`', '`zod` | `^3.22.0`'],
    '# Dev dependencies', ['Package | Range', '`local` | `file:../local`', '`typescript` | `5.4.5`'],
    '# Peer dependencies', ['Package | Range', '`react` | `>=18`'],
    '# Optional dependencies', ['Package | Range', '`fsevents` | `*`'],
  ]);
  // A bin given as one file is the package's command, its scope left off; an exports string is the . subpath.
  const one = fromPackageJson(JSON.stringify({ name: '@acme/tool', version: '1.0.0', bin: 'cli.js', exports: './main.js' })).doc;
  assert.deepEqual(one.blocks.map(short), ['# Commands', ['Command | File', '`tool` | `cli.js`'], '# Exports', ['Subpath | Condition | File', '`.` |  | `./main.js`']]);
});

test('{ } < > in the package text stay text, and an unsafe address is no link', () => {
  const { doc, notices } = fromPackageJson(JSON.stringify({ name: '<b>{x}</b>', version: '1.0.0', description: '<script>alert(1)</script> {{ name }}', homepage: 'javascript:alert(1)', scripts: { '{a}': 'echo "<p>{b}</p>" > out.html' } }));
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<b>{x}</b> 1.0.0');
  assert.deepEqual(doc.blocks.map(short), ['<script>alert(1)</script> {{ name }}', ['Field | Value', 'Homepage | javascript:alert(1)'], '# Scripts', ['Script | Command | Note', '`{a}` | `echo "<p>{b}</p>" > out.html` | ']]);
  assert.ok(!JSON.stringify(doc).includes('"href":"javascript'));
});

test('a package.json is taken by its root or --from packagejson; a doc, an OpenAPI and other JSON are not', () => {
  assert.equal(formatOf('package.json', JSON.stringify(PKG))?.id, 'packagejson');
  assert.equal(formatOf('x.packagejson', '{}')?.id, 'packagejson');
  const doc = JSON.stringify({ title: 'Packing list', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Pack water.' }] }] });
  const openapi = JSON.stringify({ openapi: '3.0.3', info: { title: 'Pets', version: '1.0' }, paths: {} });
  for (const text of [doc, openapi, '{"name": "x", "version": "1"}', '{"data": {"name": "x", "version": "1", "scripts": {}}}', '[]']) assert.equal(format.root(text, 'json'), false, text);
  assert.equal(formatOf('openapi.json', openapi)?.id, 'openapi');
  assert.match(fromPackageJson('not json').failure.message, /not JSON/);
  assert.match(fromPackageJson('[1]').failure.message, /not an object/);
  const { doc: sample, notices } = format.read(format.sample, { name: 'package.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(sample).ok);
  assert.equal(sample.title, 'pets-cli 1.2.0');
});

test('a 10,000-deep exports map, 100,000 dependencies and a 5 MB script command end with the budget notice, each under 1 s', () => {
  const head = '{"name": "x", "version": "1.0.0", ';
  const CASES = {
    deep: `${head}"exports": ${'{"c": '.repeat(10_000)}"./a.js"${'}'.repeat(10_000)}}`,
    deps: JSON.stringify({ name: 'x', version: '1.0.0', dependencies: Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`dep-${i}`, `^${i}.0.0`])) }),
    script: JSON.stringify({ name: 'x', version: '1.0.0', scripts: { build: `echo ${'y'.repeat(5_000_000)}` } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPackageJson(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), CUT, name);
  }
  // Under the default budget each still ends in time; the deep map runs out on its paths, never on the call stack.
  for (const [name, text] of Object.entries(CASES)) assert.ok(validate(underBudget(1000, () => fromPackageJson(text)).doc).ok, name);
  assert.equal(fromPackageJson(CASES.deep).notices.at(-1)?.code, 'import_work_spent');
});
