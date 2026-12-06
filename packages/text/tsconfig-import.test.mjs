// SPDX-License-Identifier: Apache-2.0
// fromTsconfig reads a tsconfig.json or jsconfig.json (tsconfig-import.js) as JSON with comments: the file's name
// as the title, extends as a line, compilerOptions as tables grouped by purpose with words and notes, paths
// aliases, files, include, exclude and references; a .json taken only by its name; text kept as text; and
// hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/tsconfig.js';
import { fromTsconfig, readJsonc, tsconfigName } from './tsconfig-import.js';

// The doc's blocks in short: a heading as `## text`, inline code as `` `x` ``, a table as its rows of cell words
// joined by ' | ', a list as its items.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content));

const TSCONFIG = `{
  // Shared settings; never read from here.
  "extends": ["@tsconfig/node20/tsconfig.json", "./tsconfig.base.json"],
  "compilerOptions": {
    /* Checks */
    "strict": true,
    "noUncheckedIndexedAccess": true, // reads may miss
    "module": "NodeNext",
    "moduleResolution": "nodenext",
    "baseUrl": ".",
    "paths": {
      "@app/*": ["./src/*"],
      "@lib": ["./lib/index.ts", "./vendor/lib.ts",],
    },
    "outDir": "./dist",
    "lib": ["es2023", "dom"],
    "composite": true,
    "myPluginFlag": "on",
    "plugins": [{ "name": "ts-plugin", "mode": "fast" }],
  },
  "include": ["src/**/*", "types"],
  "exclude": ["node_modules", "dist",],
  "references": [{ "path": "../core" }, { "path": "../ui" }],
}
`;

test('a tsconfig with comments and trailing commas imports to grouped tables with words, notes, paths and lists', () => {
  const { doc, notices } = importText('app/tsconfig.json', TSCONFIG);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.equal(doc.title, 'tsconfig.json');
  assert.deepEqual(doc.blocks.map(short), [
    'Extends `@tsconfig/node20/tsconfig.json`, `./tsconfig.base.json` (not read here).',
    '## Type checking',
    ['Option | Value | What it does | Note', '`strict` | true | turns on every strict check below | Checks', '`noUncheckedIndexedAccess` | true | an indexed read may be undefined | reads may miss'],
    '## Modules',
    ['Option | Value | What it does', '`module` | NodeNext | the module system of the output', '`moduleResolution` | nodenext | how imports are found', '`baseUrl` | . | the folder bare imports start from'],
    '## Emit',
    ['Option | Value | What it does', '`outDir` | ./dist | the folder output goes to'],
    '## Language',
    ['Option | Value | What it does', '`lib` | es2023, dom | the built-in APIs that are known'],
    '## Projects',
    ['Option | Value | What it does', '`composite` | true | this project can be referenced by others'],
    '## Other',
    ['Option | Value | What it does', '`myPluginFlag` | on | ', '`plugins` | name: ts-plugin, mode: fast | '],
    '## Paths',
    ['Alias | Targets', '`@app/*` | ./src/*', '`@lib` | ./lib/index.ts, ./vendor/lib.ts'],
    '## Include',
    ['`src/**/*`', '`types`'],
    '## Exclude',
    ['`node_modules`', '`dist`'],
    '## References',
    ['`../core`', '`../ui`'],
  ]);
});

test('a jsconfig.json and tsconfig.<name>.json are taken by name; a doc, a package.json or another .json is not', () => {
  const js = '{ "compilerOptions": { "checkJs": true, "jsx": "react-jsx" } }';
  assert.equal(formatOf('web/jsconfig.json', js)?.id, 'tsconfig');
  assert.equal(formatOf('tsconfig.build.json', js)?.id, 'tsconfig');
  assert.equal(formatOf('TSCONFIG.JSON', js)?.id, 'tsconfig');
  assert.deepEqual(importText('jsconfig.json', js).doc.blocks.map(short), [
    '## Language',
    ['Option | Value | What it does', '`checkJs` | true | JavaScript files are type checked', '`jsx` | react-jsx | how JSX is written out'],
  ]);
  for (const name of ['doc.json', 'my-tsconfig.json', 'tsconfig.json.bak', 'tsconfig/doc.json']) assert.equal(tsconfigName(name), false, name);
  assert.equal(formatOf('doc.json', JSON.stringify({ title: 'Doc', blocks: [] })), undefined);
  assert.equal(formatOf('doc.json', js), undefined);
  assert.equal(formatOf('package.json', JSON.stringify({ name: 'x', version: '1.0.0', scripts: { build: 'tsc' } }))?.id, 'packagejson');
  assert.equal(format.root(js, 'json'), false);
  assert.match(fromTsconfig('{ "compilerOptions": ').failure.message, /not a tsconfig/);
  assert.match(fromTsconfig('[1]').failure.message, /root is not an object/);
});

test('comments, strings holding // and /*, and trailing commas read as JSON', () => {
  const { json, notes } = readJsonc('{\n "compilerOptions": {\n  // above\n  "outDir": "a//b/*c*/", // after\n  "x": [1, 2,],\n },\n}');
  assert.deepEqual(JSON.parse(json), { compilerOptions: { outDir: 'a//b/*c*/', x: [1, 2] } });
  assert.deepEqual([...notes], [['outDir', 'above after']]);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromTsconfig('{ "compilerOptions": { // a <b>{note}</b>\n "<x>": "{y} < z" }, "include": ["<script>"] }', undefined, { title: '<t>.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<t>.json');
  assert.deepEqual(doc.blocks.map(short), ['## Other', ['Option | Value | What it does | Note', '`<x>` | {y} < z |  | a <b>{note}</b>'], '## Include', ['`<script>`']]);
});

test('a 10,000-deep value, 100,000 paths, 5 MB strings and an unclosed 1 MB comment end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const paths = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`@p${i}/*`, [`./p${i}/*`]]));
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    deep: [`{ "compilerOptions": { "plugins": ${'{"a":'.repeat(n)}1${'}'.repeat(n)} } }`],
    paths: [JSON.stringify({ compilerOptions: { paths } })],
    long: [JSON.stringify({ compilerOptions: { outDir: long, rootDir: long, baseUrl: long } })],
    comment: [`{ "compilerOptions": { "strict": true } } /*${'x'.repeat(1_000_000)}`, { budget: 500_000 }],
  };
  for (const [name, [text, limits]] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromTsconfig(text, limits));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this tsconfig was not read: the import's work budget ran out.", name);
  }
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'tsconfig.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'tsconfig.json');
  assert.deepEqual(doc.blocks.map(short), [
    'Extends `./tsconfig.base.json` (not read here).',
    '## Type checking',
    ['Option | Value | What it does | Note', '`strict` | true | turns on every strict check below | Every strict check.'],
    '## Modules',
    ['Option | Value | What it does', '`module` | nodenext | the module system of the output'],
    '## Emit',
    ['Option | Value | What it does', '`outDir` | dist | the folder output goes to'],
    '## Paths',
    ['Alias | Targets', '`@app/*` | ./src/*'],
    '## Include',
    ['`src`'],
  ]);
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its name.
  assert.deepEqual(format.ends, ['tsconfig', 'json']);
  assert.equal(formatOf('doc.tsconfig', '{}')?.id, 'tsconfig');
});
