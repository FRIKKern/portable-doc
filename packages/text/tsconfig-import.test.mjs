// SPDX-License-Identifier: Apache-2.0
// fromTsconfig reads a tsconfig.json or jsconfig.json (tsconfig-import.js): JSONC comments and trailing commas,
// extends as a line, compiler options in tables grouped by purpose with words and notes, paths, include,
// exclude, files and references; a .json taken only by its root; text kept as text; and hostile inputs cut by
// the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/tsconfig.js';
import { fromTsconfig, tsconfigRoot } from './tsconfig-import.js';

// The doc's blocks in short: a heading as `## text`, inline code as `` `x` ``, a table as its rows of cell
// words joined by ' | ', a list as its items' words.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content));
const HEAD = 'Option | Value | What it does | Note';

const TSCONFIG = `{
  // Shared settings live in the base.
  "extends": ["./tsconfig.base.json", "@acme/tsconfig/strict.json"],
  "compilerOptions": {
    /* Catch more mistakes,
     * before they ship. */
    "strict": true,
    "noUncheckedIndexedAccess": true, // not a note: it follows a value
    "noUnusedLocals": false,
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "baseUrl": ".",
    "paths": {
      "@app/*": ["src/*"],
      "@lib": ["lib/index.ts", "vendor/lib.ts",],
    },
    "outDir": "dist",
    "declaration": true,
    "target": "es2022",
    "lib": ["es2022", "dom",],
    "composite": true,
    // A plugin of our own.
    "plugins": [{ "name": "acme-plugin", "strict": true }],
    "fancyNewOption": "yes",
  },
  "include": ["src/**/*", "types"],
  "exclude": ["node_modules", "dist",],
  "references": [{ "path": "../core" }, { "path": "../ui" },],
}
`;

test('a tsconfig with comments, trailing commas, extends, strict and module options, paths, include, exclude and two references imports to grouped tables with words and notes', () => {
  const { doc, notices } = fromTsconfig(TSCONFIG, undefined, { title: 'tsconfig.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'tsconfig.json');
  assert.deepEqual(doc.blocks.map(short), [
    'Extends: `./tsconfig.base.json`, `@acme/tsconfig/strict.json` (not read)',
    '## Type checking',
    [HEAD, '`strict` | `true` | Turns on every strict type check | Catch more mistakes, before they ship.', '`noUncheckedIndexedAccess` | `true` | An indexed read may be undefined | ', '`noUnusedLocals` | `false` | An unused local is an error | '],
    '## Modules',
    [HEAD, '`module` | `nodenext` | The module system of the output | ', '`moduleResolution` | `nodenext` | How imports are found | ', '`baseUrl` | `.` | The folder bare imports start from | '],
    '## Emit',
    [HEAD, '`outDir` | `dist` | The folder output goes to | ', '`declaration` | `true` | Writes .d.ts files | '],
    '## Language',
    [HEAD, '`target` | `es2022` | The JavaScript version of the output | ', '`lib` | `es2022, dom` | The built-in type libraries included | '],
    '## Projects',
    [HEAD, '`composite` | `true` | The project can be referenced and built by tsc --build | '],
    '## Other',
    [HEAD, '`plugins` | `[{"name": "acme-plugin", "strict": true}]` |  | A plugin of our own.', '`fancyNewOption` | `yes` |  | '],
    '## Paths',
    ['Alias | Targets', '`@app/*` | `src/*`', '`@lib` | `lib/index.ts, vendor/lib.ts`'],
    '## Include',
    ['`src/**/*`', '`types`'],
    '## Exclude',
    ['`node_modules`', '`dist`'],
    '## References',
    ['`../core`', '`../ui`'],
  ]);
  // import reads the same file the same way: the extends and references named are never opened.
  assert.deepEqual(importText('tsconfig.json', TSCONFIG), { doc, notices });
});

test('a jsconfig.json and a tsconfig.*.json are read; a doc, a package.json and broken JSONC are not', () => {
  const jsconfig = '{ "compilerOptions": { "checkJs": true, "jsx": "react-jsx" }, "exclude": ["node_modules"] }';
  assert.equal(formatOf('jsconfig.json', jsconfig)?.id, 'tsconfig');
  assert.equal(formatOf('tsconfig.build.json', '{ "extends": "./tsconfig.json", "include": ["src"] }')?.id, 'tsconfig');
  const { doc } = format.read(jsconfig, { name: 'web/jsconfig.json' });
  assert.equal(doc.title, 'jsconfig.json');
  assert.deepEqual(doc.blocks.map(short), ['## Modules', [HEAD, '`checkJs` | `true` | JavaScript files are type checked | '], '## Language', [HEAD, '`jsx` | `react-jsx` | How JSX is compiled | '], '## Exclude', ['`node_modules`']]);
  const NOT = [
    JSON.stringify({ type: 'doc', title: 'compilerOptions', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: '"compilerOptions": {}' }] }] }),
    JSON.stringify({ name: 'x', version: '1.0.0', scripts: { build: 'tsc' }, devDependencies: { typescript: '5' } }),
    '{ "extends": "./base.json" }',
    '[{ "compilerOptions": {} }]',
  ];
  for (const text of NOT) {
    assert.equal(tsconfigRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'tsconfig', text);
  }
  assert.match(fromTsconfig('{ "compilerOptions": ').failure.message, /not JSON/);
  assert.match(fromTsconfig('[1]').failure.message, /not a tsconfig/);
});

test('{ } < > in the text stay text, as written', () => {
  const text = '{\n  "compilerOptions": {\n    // Use {{ x }} or <script>.\n    "<b>{x}</b>": "<i>{}</i>",\n    "outDir": "<dist>"\n  },\n  "include": ["{a}/<b>"]\n}';
  const { doc, notices } = fromTsconfig(text, undefined, { title: '<t>.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<t>.json');
  assert.deepEqual(doc.blocks.map(short), ['## Emit', [HEAD, '`outDir` | `<dist>` | The folder output goes to | '], '## Other', [HEAD, '`<b>{x}</b>` | `<i>{}</i>` |  | Use {{ x }} or <script>.'], '## Include', ['`{a}/<b>`']]);
});

test('a 10,000-deep option, 100,000 paths entries and 5 MB strings end with the budget notice, an unclosed /* of 1 MB fails, each under 1 s', () => {
  const n = 10_000;
  const long = 'x'.repeat(5_000_000);
  const paths = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`@p${i}/*`, [`src/p${i}/*`]]));
  const CASES = {
    deep: JSON.stringify({ compilerOptions: { strict: true, plugins: 'DEEP' } }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    paths: JSON.stringify({ compilerOptions: { paths } }),
    long: JSON.stringify({ compilerOptions: { outDir: long, rootDir: long, declarationDir: long } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromTsconfig(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this tsconfig was not read: the import's work budget ran out.", name);
  }
  const unclosed = underBudget(1000, () => fromTsconfig(`{ "compilerOptions": { "strict": true } /*${'x'.repeat(1_000_000)}`));
  assert.equal(unclosed.doc, null);
  assert.match(unclosed.failure.message, /never closed/);
});

test('a /* note of 200,000 blank lines before its * line reads as the same note, under 1 s', () => {
  // /^\s*\*+ ?/gm ran from each line start of the blank run to its end, quadratic: about 17 s for this alone.
  const blank = '\n'.repeat(200_000);
  const text = `{ "compilerOptions": {\n  /*${blank}   * Catch more mistakes.\n\t\u00a0* Before they ship.${blank}*/\n  "strict": true } }`;
  const { doc, notices } = underBudget(1000, () => fromTsconfig(text));
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks.map(short), ['## Type checking', [HEAD, '`strict` | `true` | Turns on every strict type check | Catch more mistakes. Before they ship.']]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'tsconfig.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'tsconfig.json');
  assert.deepEqual(doc.blocks.map(short), [
    'Extends: `./tsconfig.base.json` (not read)',
    '## Type checking',
    [HEAD, '`strict` | `true` | Turns on every strict type check | Catch more mistakes.'],
    '## Modules',
    [HEAD, '`module` | `nodenext` | The module system of the output | '],
    '## Emit',
    [HEAD, '`outDir` | `dist` | The folder output goes to | '],
    '## Paths',
    ['Alias | Targets', '`@app/*` | `src/*`'],
    '## Include',
    ['`src`'],
  ]);
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its root.
  assert.deepEqual(format.ends, ['tsconfig', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.tsconfig', '{}')?.id, 'tsconfig');
});
