// SPDX-License-Identifier: Apache-2.0
// fromEslintrc reads a legacy .eslintrc.json (eslintrc-import.js): comments and trailing commas allowed, root and
// parser as facts, extends and plugins as lists, rules as a sorted table with levels normalised and core rules
// linked, overrides by glob, env, globals and ignorePatterns; a .js config refused; a .json taken only by its
// root; text kept as text; and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { eslintrcRoot, fromEslintrc } from './eslintrc-import.js';
import { format } from './formats/eslintrc.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a
// table as its rows of cell words joined by ' | ', a list as its items' words.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content));
const read = (text) => fromEslintrc(text, undefined, { name: 'app/.eslintrc.json' });
const RULES = 'https://eslint.org/docs/latest/rules';

const RC = `{
  // The app's lint rules. /* not a comment here */
  "root": true,
  "parser": "@typescript-eslint/parser",
  "parserOptions": { "ecmaVersion": 2022, "sourceType": "module" },
  "extends": ["eslint:recommended", "plugin:react/recommended",],
  "plugins": ["react", "import"],
  /* Levels as numbers and words. */
  "rules": {
    "semi": 0,
    "no-console": "warn",
    "quotes": ["error", "single", { "avoidEscape": true }],
    "eqeqeq": [2],
    "import/no-cycle": "Error",
    "react/jsx-key": 1,
  },
  "overrides": [
    { "files": ["*.test.js", "*.spec.js"], "env": { "jest": true }, "rules": { "no-console": "off" } },
    { "files": "scripts/**", "excludedFiles": ["scripts/vendor/**"], "rules": { "no-process-exit": 1 } },
  ],
  "env": { "browser": true, "node": false },
  "globals": { "APP": "readonly", "BUILD": true, "OLD": "off" },
  "ignorePatterns": ["dist/", "// kept"],
}`;

test('an .eslintrc.json with comments, extends, plugins, rules at 0, "warn" and ["error", {...}], two overrides, env, globals and ignorePatterns imports to its tables, levels normalised and core rules linked', () => {
  const { doc, notices } = read(RC);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '.eslintrc.json');
  assert.deepEqual(doc.blocks.map(short), [
    ['Field | Value', 'root | true', 'parser | `@typescript-eslint/parser`', 'ecmaVersion | `2022`', 'sourceType | `module`'],
    '## Extends',
    ['`eslint:recommended`', '`plugin:react/recommended`'],
    '## Plugins',
    ['`react`', '`import`'],
    '## Rules',
    [
      'Rule | Level | Options',
      `[\`eqeqeq\`](${RULES}/eqeqeq) | error | `,
      '`import/no-cycle` | error | ',
      `[\`no-console\`](${RULES}/no-console) | warn | `,
      `[\`quotes\`](${RULES}/quotes) | error | \`"single", {"avoidEscape": true}\``,
      '`react/jsx-key` | warn | ',
      `[\`semi\`](${RULES}/semi) | off | `,
    ],
    '## Overrides',
    '### *.test.js, *.spec.js',
    ['Rule | Level | Options', `[\`no-console\`](${RULES}/no-console) | off | `],
    '### scripts/** (not scripts/vendor/**)',
    ['Rule | Level | Options', `[\`no-process-exit\`](${RULES}/no-process-exit) | warn | `],
    '## Environments',
    ['`browser`', '`node` (off)'],
    '## Globals',
    ['Name | Access', '`APP` | readonly', '`BUILD` | writable', '`OLD` | off'],
    '## Ignore patterns',
    ['`dist/`', '`// kept`'],
  ]);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('app/.eslintrc.json', RC), { doc, notices });
});

test('an .eslintrc.js is code: refused with a notice, never run; YAML and broken text are not JSON', () => {
  const js = 'module.exports = { rules: { semi: 2 }, extends: ["eslint:recommended"] };';
  for (const name of ['.eslintrc.js', 'app/.eslintrc.cjs']) {
    const out = fromEslintrc(js, undefined, { name });
    assert.equal(out.doc, null);
    assert.match(out.failure.message, /is code, and an ESLint config is never run: save it as \.eslintrc\.json/);
  }
  assert.match(importText('.eslintrc.js', js, { row: format }).failure.message, /never run/);
  assert.match(fromEslintrc('root: true\nrules:\n  semi: 2\n', undefined, { name: '.eslintrc' }).failure.message, /not JSON \(a YAML \.eslintrc is not read\)/);
  assert.match(fromEslintrc('[1]').failure.message, /root is not an object/);
  assert.match(fromEslintrc('{"rules": {}} /* open').failure.message, /never closed/);
});

test('a .json is taken only when its top has a rules object and extends or plugins; every other import sample stays its own', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ name: '@acme/lights', version: '1.0.0', scripts: { lint: 'eslint .' }, eslintConfig: { extends: 'x', rules: {} } }),
    JSON.stringify({ rules: { semi: 2 } }),
    JSON.stringify({ extends: 'x', rules: 'none' }),
    JSON.stringify({ meta: { extends: ['x'], rules: {} } }),
    JSON.stringify([{ extends: ['x'], rules: {} }]),
  ];
  for (const text of NOT) {
    assert.equal(eslintrcRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'eslintrc', text);
  }
  assert.equal(formatOf('doc.json', NOT[0]), undefined);
  assert.equal(formatOf('.eslintrc.json', RC)?.id, 'eslintrc');
  assert.equal(formatOf('a.json', '/* c */ {"plugins": ["x"], "rules": {}}')?.id, 'eslintrc');
  assert.equal(formatOf('.eslintrc', 'root: true')?.id, 'eslintrc');
  const folder = new URL('../cli/fixtures/import-claims/', import.meta.url);
  for (const file of fs.readdirSync(folder).filter((f) => f.endsWith('.json') && !f.startsWith('eslintrc.'))) {
    assert.equal(eslintrcRoot(fs.readFileSync(new URL(file, folder), 'utf8')), false, file);
  }
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = read('{"extends": ["<b>{x}</b>"], "rules": {"<r>": ["warn", "{{ a }} <script>"]}, "globals": {"{g}": "<w>"}, "overrides": [{"files": "<a>/{b,c}.js"}]}');
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    '## Extends',
    ['`<b>{x}</b>`'],
    '## Rules',
    ['Rule | Level | Options', '`<r>` | warn | `"{{ a }} <script>"`'],
    '## Overrides',
    '### <a>/{b,c}.js',
    '## Globals',
    ['Name | Access', '`{g}` | "<w>"'],
  ]);
});

test('a 10,000-deep options object, 100,000 rules, 5 MB strings and an unclosed /* of 1 MB each end under 1 s', () => {
  const n = 10_000;
  const rules = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`rule-${i}`, ['error', i]]));
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    deep: JSON.stringify({ plugins: ['p'], rules: { a: ['error', 'DEEP'], ...rules } }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    rules: JSON.stringify({ extends: 'x', rules }),
    long: JSON.stringify({ extends: 'x', rules: { a: ['warn', long], b: ['warn', long], c: ['warn', long] } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromEslintrc(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this .eslintrc was not read: the import's work budget ran out.", name);
  }
  // Within the budget a deep options value is cut at 8 levels, never walked to its end.
  const deep = fromEslintrc(`{"extends": "x", "rules": {"a": ["error", ${'{"a":'.repeat(n)}1${'}'.repeat(n)}]}}`);
  assert.deepEqual(deep.notices, []);
  assert.equal(deep.doc.blocks.at(-1).rows[0][2][0].value, `${'{"a": '.repeat(8)}{…}${'}'.repeat(8)}`);
  // An unclosed comment of 1 MB is not JSON, found in one pass.
  const open = underBudget(1000, () => fromEslintrc(`{"extends": "x", "rules": {}} /*${' "a" '.repeat(200_000)}`));
  assert.match(open.failure.message, /never closed/);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: '.eslintrc.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, '.eslintrc.json');
  assert.deepEqual(doc.blocks.map(short), [
    ['Field | Value', 'root | true'],
    '## Extends',
    ['`eslint:recommended`'],
    '## Plugins',
    ['`import`'],
    '## Rules',
    ['Rule | Level | Options', '`import/no-cycle` | warn | ', `[\`no-console\`](${RULES}/no-console) | warn | `, `[\`semi\`](${RULES}/semi) | error | \`"always"\``],
    '## Environments',
    ['`browser`'],
  ]);
  assert.deepEqual(format.ends, ['eslintrc', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.json', JSON.stringify({ title: 'Doc', blocks: [] })), undefined);
});
