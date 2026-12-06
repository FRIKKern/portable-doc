// SPDX-License-Identifier: Apache-2.0
// fromEslintrc reads a legacy ESLint config (eslintrc-import.js): JSON with comments and trailing commas, rules
// sorted with levels normalised and core rules linked, overrides by file glob, env, globals and ignorePatterns;
// code and YAML configs refused with a notice; a .json taken only by its root; text kept as text; and hostile
// inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { REFUSED, eslintrcRoot, fromEslintrc } from './eslintrc-import.js';
import { format } from './formats/eslintrc.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a table
// as its rows of cell words joined by ' | ', a list as its items' words joined by ', '.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)).join(', ') : words(b.content);
const RULE = 'https://eslint.org/docs/latest/rules/';

const CONFIG = `// Lint rules for the lights repo.
{
  "root": true,
  "parser": "@typescript-eslint/parser",
  /* Shared sets first. */
  "extends": ["eslint:recommended", "plugin:react/recommended"],
  "plugins": ["react"],
  "rules": {
    "semi": ["error", { "omitLastInOneLineBlock": true }],
    "no-console": 0, // allowed while we debug
    "eqeqeq": "warn",
    "react/jsx-key": 2,
  },
  "overrides": [
    { "files": ["*.test.js", "*.spec.js"], "rules": { "no-unused-expressions": "off" } },
    { "files": "scripts/**", "excludedFiles": "scripts/vendor/**", "rules": { "no-console": [1], } },
  ],
  "env": { "browser": true, "node": true, "jest": false },
  "globals": { "lights": "readonly", "debug": "writable" },
  "ignorePatterns": ["dist/", "*.min.js"],
}
`;

test('an .eslintrc.json with comments, extends, plugins, rules, two overrides, env, globals and ignorePatterns imports to tables', () => {
  const { doc, notices } = format.read(CONFIG, { name: 'lights/.eslintrc.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '.eslintrc.json');
  assert.deepEqual(doc.blocks.map(short), [
    'root: yes, ESLint looks in no folder above this one, parser: @typescript-eslint/parser',
    '# Extends',
    'Named here only: no extended config is read.',
    '`eslint:recommended`, `plugin:react/recommended`',
    '# Plugins',
    'Named here only: no plugin is loaded.',
    '`react`',
    '# Rules',
    ['Rule | Level | Options', `[\`eqeqeq\`](${RULE}eqeqeq) | warn | `, `[\`no-console\`](${RULE}no-console) | off | `, '`react/jsx-key` | error | ', `[\`semi\`](${RULE}semi) | error | \`{"omitLastInOneLineBlock": true}\``],
    '# Overrides',
    '## `*.test.js, *.spec.js`',
    ['Rule | Level | Options', `[\`no-unused-expressions\`](${RULE}no-unused-expressions) | off | `],
    '## `scripts/**`',
    'Not for: `scripts/vendor/**`',
    ['Rule | Level | Options', `[\`no-console\`](${RULE}no-console) | warn | `],
    '# Environments',
    '`browser`, `node`',
    '# Globals',
    ['Name | Setting', '`lights` | readonly', '`debug` | writable'],
    '# Ignored',
    '`dist/`, `*.min.js`',
  ]);
});

test('an .eslintrc.js and a YAML .eslintrc are refused with a notice, nothing read', () => {
  for (const [name, text] of [['.eslintrc.js', 'module.exports = { rules: { semi: 2 } };\n'], ['.eslintrc.cjs', '{ "rules": {} }'], ['.eslintrc', 'export default { rules: {} };\n']]) {
    const js = format.read(text, { name });
    assert.ok(validate(js.doc).ok, name);
    assert.deepEqual(js.notices.map((n) => n.code), [REFUSED], name);
    assert.match(short(js.doc.blocks[0]), /is code, so it was not read/, name);
  }
  const yaml = format.read('# Lint\nrules:\n  semi: error\n', { name: '.eslintrc' });
  assert.deepEqual(yaml.notices.map((n) => n.code), [REFUSED]);
  assert.match(short(yaml.doc.blocks[0]), /is YAML, so it was not read/);
  assert.match(fromEslintrc('{ "rules": ').failure.message, /not JSON/);
  assert.match(fromEslintrc('[1]').failure.message, /not a JSON object/);
});

test('a .json is taken only by its root: never a doc, a package.json or a rules key alone', () => {
  assert.deepEqual(format.ends, ['eslintrc', 'json']);
  assert.equal(eslintrcRoot('{"extends": "eslint:recommended", "rules": {"semi": 2}}', 'json'), true);
  assert.equal(eslintrcRoot('/* x */ {\n // y\n "plugins": ["react"], "rules": {},\n}', 'json'), true);
  assert.equal(eslintrcRoot('{"rules": {"semi": 2}}', 'json'), false);
  assert.equal(eslintrcRoot('{"extends": "x", "rules": ["semi"]}', 'json'), false);
  assert.equal(eslintrcRoot('{"a": {"extends": "x", "rules": {}}}', 'json'), false);
  assert.equal(eslintrcRoot('anything', 'eslintrc'), true);
  assert.equal(formatOf('doc.json', JSON.stringify({ title: 'Doc', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'rules extends' }] }] })), undefined);
  assert.notEqual(formatOf('package.json', JSON.stringify({ name: 'x', version: '1.0.0', eslintConfig: { extends: 'x', rules: {} } }))?.id, 'eslintrc');
  assert.equal(formatOf('.eslintrc.json', CONFIG)?.id, 'eslintrc');
  assert.equal(formatOf('.eslintrc', '{"rules": {}}')?.id, 'eslintrc');
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromEslintrc('{"parser": "<b>{x}</b>", "plugins": ["{{ p }}"], "rules": {"<k>": ["warn", "<i>{v}</i>"]}, "overrides": [{"files": "<script>{}</script>", "rules": {}}], "globals": {"{g}": "<w>"}}', undefined, { title: '<t>{x}' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<t>{x}');
  assert.deepEqual(doc.blocks.map(short), [
    'parser: <b>{x}</b>',
    '# Plugins',
    'Named here only: no plugin is loaded.',
    '`{{ p }}`',
    '# Rules',
    ['Rule | Level | Options', '`<k>` | warn | `"<i>{v}</i>"`'],
    '# Overrides',
    '## `<script>{}</script>`',
    'No rules set here.',
    '# Globals',
    ['Name | Setting', '`{g}` | not a setting ESLint knows'],
  ]);
});

test('a 10,000-deep option, 100,000 rules, a 5 MB string and an unclosed /* of 1 MB end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const rules = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`rule-${i}`, 'warn']));
  const CASES = {
    deep: [JSON.stringify({ extends: 'x', rules: { a: ['error', 'DEEP'], ...rules } }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`)],
    rules: [JSON.stringify({ extends: 'x', rules })],
    long: [JSON.stringify({ extends: 'x', rules: { semi: ['error', 'x'.repeat(5_000_000)] } })],
    // The comment's bytes are charged before any pass over them: a budget below three times its length cuts at once.
    comment: [`{"rules": {}}\n/*${' '.repeat(1_000_000)}`, { budget: 2_000_000 }],
  };
  for (const [name, [text, limits]] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromEslintrc(text, limits));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this config was not read: the import's work budget ran out.", name);
  }
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: '.eslintrc.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.blocks.length, 8);
  assert.equal(format.root(format.sample, 'json'), true);
});
