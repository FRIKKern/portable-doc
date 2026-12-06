// SPDX-License-Identifier: Apache-2.0
// fromPackageJson reads an npm package.json (packagejson-import.js): name and version as the title, the
// description, a facts table, scripts with their pre/post pairs noted, bin commands, the exports map flattened
// to subpath, condition and file, engines/os/cpu lines and each dependency kind as a sorted table of ranges as
// written; a .json taken only by its root; text kept as text; and hostile inputs cut by the import's one work
// meter in under a second.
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
  repository: { type: 'git', url: 'https://example.com/acme/repo.git', directory: 'packages/lights' },
  type: 'module',
  main: './dist/index.cjs',
  types: './dist/index.d.ts',
  private: false,
  workspaces: ['packages/*', 'tools/*'],
  scripts: { prebuild: 'rm -rf dist', build: 'tsc -p .', postbuild: 'node copy.js', test: 'node --test', prepare: 'npm run build' },
  bin: { lights: './bin/lights.js', 'lights-off': './bin/off.js' },
  exports: {
    '.': { types: './dist/index.d.ts', import: { node: './dist/node.js', default: './dist/index.js' }, require: './dist/index.cjs' },
    './extra': './dist/extra.js',
    './internal/*': null,
  },
  engines: { node: '>=20', npm: '>=10' },
  os: ['darwin', 'linux'],
  cpu: ['x64', 'arm64'],
  dependencies: { zod: '^3.22.0', chalk: '^5.3.0' },
  devDependencies: { typescript: '~5.4.0', '@acme/tools': 'workspace:*' },
  peerDependencies: { react: '>=18 <20' },
  optionalDependencies: { fsevents: 'file:../fsevents' },
};

test('a package.json with pre/post scripts, bin, a nested exports map, engines, workspaces and each dependency kind imports to its facts and tables', () => {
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
      'repository | [https://example.com/acme/repo.git](https://example.com/acme/repo.git) (packages/lights)',
      'type | module',
      'main | ./dist/index.cjs',
      'types | ./dist/index.d.ts',
      'private | no',
      'workspaces | packages/*, tools/*',
    ],
    '## Scripts',
    ['Script | Command | Note', '`prebuild` | `rm -rf dist` | runs before build', '`build` | `tsc -p .` | prebuild runs first, postbuild runs after', '`postbuild` | `node copy.js` | runs after build', '`test` | `node --test` | ', '`prepare` | `npm run build` | '],
    '## Commands',
    ['Command | File', '`lights` | `./bin/lights.js`', '`lights-off` | `./bin/off.js`'],
    '## Exports',
    ['Subpath | Condition | File', '`.` | types | `./dist/index.d.ts`', '`.` | import + node | `./dist/node.js`', '`.` | import + default | `./dist/index.js`', '`.` | require | `./dist/index.cjs`', '`./extra` |  | `./dist/extra.js`', '`./internal/*` |  | (not exported)'],
    'Engines: node >=20, npm >=10',
    'OS: darwin, linux',
    'CPU: x64, arm64',
    '## Dependencies',
    ['Package | Range', '`chalk` | `^5.3.0`', '`zod` | `^3.22.0`'],
    '## Dev dependencies',
    ['Package | Range', '`@acme/tools` | `workspace:*`', '`typescript` | `~5.4.0`'],
    '## Peer dependencies',
    ['Package | Range', '`react` | `>=18 <20`'],
    '## Optional dependencies',
    ['Package | Range', '`fsevents` | `file:../fsevents`'],
  ]);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('package.json', JSON.stringify(PKG)), { doc, notices });
});

test('a string bin is the package name without its scope; a string exports is the "." subpath; a repository that is no web address stays text', () => {
  const { doc } = read({ name: '@x/tool', version: '1.0.0', bin: 'cli.js', exports: './index.js', repository: 'github:x/tool', homepage: 'javascript:alert(1)' });
  assert.deepEqual(doc.blocks.map(short), [['Field | Value', 'homepage | javascript:alert(1)', 'repository | github:x/tool'], '## Commands', ['Command | File', '`tool` | `cli.js`'], '## Exports', ['Subpath | Condition | File', '`.` |  | `./index.js`']]);
  assert.ok(!JSON.stringify(doc).includes('"link"'));
});

test('a .json is taken only when its root has name and version strings and a scripts, dependencies, exports or bin key', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ openapi: '3.1.0', info: { title: 'Pets', version: '1.0', name: 'x' }, paths: {} }),
    JSON.stringify({ name: 'x', version: '1.0.0', description: 'no scripts' }),
    JSON.stringify({ name: 'x', scripts: {} }),
    JSON.stringify({ name: { first: 'x' }, version: '1', scripts: {} }),
    JSON.stringify({ meta: { name: 'x', version: '1', scripts: {} } }),
    JSON.stringify([{ name: 'x', version: '1', scripts: {} }]),
  ];
  for (const text of NOT) {
    assert.equal(packageJsonRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'packagejson', text);
  }
  assert.equal(formatOf('doc.json', NOT[0]), undefined);
  assert.equal(formatOf('openapi.json', NOT[1])?.id, 'openapi');
  assert.equal(formatOf('package.json', JSON.stringify(PKG))?.id, 'packagejson');
  assert.match(fromPackageJson('not json').failure.message, /not JSON/);
  assert.match(fromPackageJson('[1]').failure.message, /not a package\.json/);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = read({ name: '<b>{x}</b>', version: '1.0.0', description: 'Use {{ name }} or <script>', scripts: { '<s>': 'echo "{}" > out.txt < in.txt' }, dependencies: { '{a}': '<2 || >3' } });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<b>{x}</b> 1.0.0');
  assert.deepEqual(doc.blocks.map(short), ['Use {{ name }} or <script>', '## Scripts', ['Script | Command | Note', '`<s>` | `echo "{}" > out.txt < in.txt` | '], '## Dependencies', ['Package | Range', '`{a}` | `<2 || >3`']]);
});

test('a 10,000-deep exports map, 100,000 dependencies and 5 MB script commands end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const deps = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`dep-${i}`, `^${i}.0.0`]));
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    deep: JSON.stringify({ name: 'deep', version: '1.0.0', exports: 'DEEP', dependencies: deps }).replace('"DEEP"', `{".":${'{"import":'.repeat(n)}"./a.js"${'}'.repeat(n)}}`),
    deps: JSON.stringify({ name: 'many', version: '1.0.0', dependencies: deps }),
    long: JSON.stringify({ name: 'long', version: '1.0.0', scripts: { a: long, b: long, c: long } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPackageJson(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this package.json was not read: the import's work budget ran out.", name);
  }
  // The deep map's row stops at EXPORT_LAYERS layers and says so.
  const exports = fromPackageJson(CASES.deep).doc.blocks.find((b) => b.type === 'table' && words(b.head[0]) === 'Subpath');
  assert.deepEqual(exports.rows.map((r) => r.map(words)), [['`.`', Array(16).fill('import').join(' + '), '(nested too deep)']]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'package.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'lights 1.2.0');
  assert.deepEqual(doc.blocks.map(short), [
    'Turns the lights on.',
    ['Field | Value', 'license | MIT'],
    '## Scripts',
    ['Script | Command | Note', '`prebuild` | `rm -rf dist` | runs before build', '`build` | `tsc` | prebuild runs first'],
    '## Commands',
    ['Command | File', '`lights` | `bin/lights.js`'],
    '## Dependencies',
    ['Package | Range', '`chalk` | `^5.0.0`', '`zod` | `^3.0.0`'],
  ]);
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its root.
  assert.deepEqual(format.ends, ['packagejson', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.packagejson', format.sample)?.id, 'packagejson');
  assert.equal(formatOf('doc.json', JSON.stringify({ title: 'Doc', blocks: [] })), undefined);
});
