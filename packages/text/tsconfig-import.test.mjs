// SPDX-License-Identifier: Apache-2.0
// fromTsconfig reads a tsconfig.json or jsconfig.json (tsconfig-import.js) as JSONC: compiler options in tables
// by purpose with plain words and comment notes, extends as a line, paths as a table, include, exclude and
// references as lists, nothing else read; a .json taken only by its root; text kept as text; and hostile
// inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/tsconfig.js';
import { fromTsconfig, tsconfigRoot } from './tsconfig-import.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a
// table as its rows of cell words joined by ' | ', a list as `- item` lines.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `## ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content));

const TSCONFIG = `{
  "$schema": "https://json.schemastore.org/tsconfig",
  // Shared settings.
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    /* Projects */
    // "incremental": true,                /* Save build info. */
    "composite": true,

    "target": "es2022",                    /* The JS version written. */
    "lib": ["ES2022", "DOM",],
    // Catch more mistakes.
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "module": "nodenext",
    "baseUrl": ".",
    "paths": {
      "@app/*": ["./src/*", "./gen/*"],
      "~": ["."],
    },
    "outDir": "dist",
    "declaration": true,
    "plugins": [{ "name": "ts-plugin" }],
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist",],
  "references": [{ "path": "../core" }, { "path": "../ui", "prepend": false }],
}
`;

test('a tsconfig with comments, trailing commas, extends, strict and module options, paths, include, exclude and references imports to grouped tables with words and notes', () => {
  const { doc, notices } = fromTsconfig(TSCONFIG, undefined, { title: 'tsconfig.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'tsconfig.json');
  assert.deepEqual(doc.blocks.map(short), [
    'Schema: [https://json.schemastore.org/tsconfig](https://json.schemastore.org/tsconfig)',
    'Extends `./tsconfig.base.json` (not read here).',
    '## Type checking',
    ['Option | Value | What it does | Note', '`strict` | true | turns on every strict check below | Catch more mistakes.', '`noUncheckedIndexedAccess` | true | an indexed value may be undefined | '],
    '## Modules',
    ['Option | Value | What it does', '`module` | nodenext | the module system the output uses', '`baseUrl` | . | the folder bare imports start from'],
    '## Emit',
    ['Option | Value | What it does', '`outDir` | dist | where compiled files go', '`declaration` | true | writes .d.ts files'],
    '## Language',
    ['Option | Value | What it does | Note', '`target` | es2022 | the JavaScript version written | The JS version written.', '`lib` | ES2022, DOM | the built-in type sets | '],
    '## Projects',
    ['Option | Value | What it does', '`composite` | true | the project can be referenced'],
    '## Other',
    ['Option | Value | What it does', '`plugins` | name: ts-plugin | '],
    '## Paths',
    ['Alias | Targets', '`@app/*` | `./src/*`, `./gen/*`', '`~` | `.`'],
    '## Include',
    ['- `src/**/*`'],
    '## Exclude',
    ['- `node_modules`', '- `dist`'],
    '## References',
    ['- `../core`', '- `../ui`'],
  ]);
  // The same through the format file, titled by the file's name.
  assert.deepEqual(format.read(TSCONFIG, { name: 'app/tsconfig.json' }), { doc, notices });
});

test('a jsconfig works; a .json is taken only when its top keys are tsconfig keys', () => {
  const jsconfig = '{ "compilerOptions": { "checkJs": true, "jsx": "react-jsx" } }';
  assert.equal(formatOf('jsconfig.json', jsconfig)?.id, 'tsconfig');
  assert.deepEqual(format.read(jsconfig, { name: 'jsconfig.json' }).doc.blocks.map(short), [
    '## Type checking',
    ['Option | Value | What it does', '`checkJs` | true | checks JavaScript files too'],
    '## Language',
    ['Option | Value | What it does', '`jsx` | react-jsx | how JSX is written out'],
  ]);
  assert.equal(formatOf('tsconfig.json', TSCONFIG)?.id, 'tsconfig');
  assert.equal(formatOf('tsconfig.build.json', '{ "extends": "./tsconfig.json" }')?.id, 'tsconfig');
  for (const text of ['{"title":"Doc","blocks":[]}', '{"name":"a","version":"1.0.0","scripts":{"build":"tsc"},"compilerOptions":{}}', '{"include":["src"]}', '[{"compilerOptions":{}}]']) {
    assert.equal(tsconfigRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'tsconfig', text);
  }
  assert.equal(formatOf('doc.json', '{"title":"Doc","blocks":[]}'), undefined);
  assert.match(fromTsconfig('not json').failure.message, /not JSON/);
  assert.match(fromTsconfig('[1]').failure.message, /not a tsconfig/);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromTsconfig('{ "compilerOptions": { /* <b>{x}</b> */ "jsxFactory": "<h>{}" }, "include": ["{a}/<b>"] }');
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), ['## Other', ['Option | Value | What it does | Note', '`jsxFactory` | <h>{} |  | <b>{x}</b>'], '## Include', ['- `{a}/<b>`']]);
});

test('a 10,000-deep option, 100,000 paths and a 5 MB string end with the budget notice, an unclosed /* of 1 MB fails, each under 1 s', () => {
  const n = 10_000;
  const CASES = {
    deep: `{ "compilerOptions": { "plugins": ${'{"a":'.repeat(n)}1${'}'.repeat(n)} } }`,
    paths: JSON.stringify({ compilerOptions: { paths: Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`@p${i}/*`, [`./p${i}/*`]])) } }),
    long: JSON.stringify({ compilerOptions: { outDir: 'x'.repeat(5_000_000) } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromTsconfig(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this tsconfig was not read: the import's work budget ran out.", name);
  }
  const unclosed = underBudget(1000, () => fromTsconfig(`{ "compilerOptions": { "strict": true } } /*${'x'.repeat(1_000_000)}`));
  assert.match(unclosed.failure.message, /never closed/);
});

test('the format file reads its sample; its own ending first, a .json only by its root', () => {
  const { doc, notices } = format.read(format.sample, { name: 'tsconfig.json' });
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks.map(short), [
    'Extends `./tsconfig.base.json` (not read here).',
    '## Type checking',
    ['Option | Value | What it does | Note', '`strict` | true | turns on every strict check below | Catch more mistakes.'],
    '## Modules',
    ['Option | Value | What it does', '`module` | nodenext | the module system the output uses'],
    '## Emit',
    ['Option | Value | What it does', '`outDir` | dist | where compiled files go'],
    '## Paths',
    ['Alias | Targets', '`@app/*` | `./src/*`'],
    '## Include',
    ['- `src`'],
    '## References',
    ['- `../core`'],
  ]);
  assert.deepEqual(format.ends, ['tsconfig', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.tsconfig', '{}')?.id, 'tsconfig');
});
