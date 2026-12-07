// SPDX-License-Identifier: Apache-2.0
// fromEslintrc reads a legacy ESLint config (eslintrc-import.js): JSON with comments and trailing commas, rules
// sorted with levels normalised and core rules linked, overrides by file glob, env, globals and ignorePatterns;
// code and YAML configs refused with a notice; a .json taken only by its root; text kept as text; and hostile
// inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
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
  assert.match(fromEslintrc('[\n  {\n    "a": 1\n  }\n]').failure.message, /not a JSON object/);
  const commented = format.read('{\n  /*\n  import rules for app\n  const x = 1\n  */\n  "extends": ["eslint:recommended"],\n  "rules": { "semi": "error" }\n}\n', { name: '.eslintrc.json' });
  assert.deepEqual(commented.notices, []);
  assert.ok(validate(commented.doc).ok);
});

test('a .json is taken only by its root: never a doc, a package.json or a rules key alone', () => {
  assert.deepEqual(format.ends, ['eslintrc', 'json']);
  assert.equal(eslintrcRoot('{"extends": "eslint:recommended", "rules": {"semi": 2}}', 'json'), true);
  assert.equal(eslintrcRoot('/* x */ {\n // y\n "plugins": ["react"], "rules": {},\n}', 'json'), true);
  assert.equal(eslintrcRoot('{"rules": {"semi": 2}}', 'json'), false);
  assert.equal(eslintrcRoot('{"extends": "x", "rules": ["semi"]}', 'json'), false);
  assert.equal(eslintrcRoot('{"a": {"extends": "x", "rules": {}}}', 'json'), false);
  assert.equal(eslintrcRoot('{"rules{": 1, "extends": "x"}', 'json'), false);
  assert.equal(eslintrcRoot('{"r\\u0075les":{"semi":2},"extends":"x"}', 'json'), true);
  assert.equal(eslintrcRoot('{"rules":{},"\\u0065xtends":"x"}', 'json'), true);
  assert.equal(eslintrcRoot('{"\\u0072\\u0075les":{},"\\u0070lugins":["react"]}', 'json'), true);
  assert.equal(eslintrcRoot('{"r\\u0075les{":1,"extends":"x"}', 'json'), false);
  assert.equal(eslintrcRoot('{"r\\x75les":{},"extends":"x"}', 'json'), false);
  assert.equal(eslintrcRoot('{"rules":{},"r\\u0075les":[],"extends":"x"}', 'json'), false);
  assert.equal(eslintrcRoot('{"rules":{},"rules":null,"extends":"x"}', 'json'), false);
  assert.equal(eslintrcRoot('{"rules":[],"r\\u0075les":{},"extends":"x"}', 'json'), true);
  assert.equal(eslintrcRoot('{"rules":{"rules":1},"extends":"x"}', 'json'), true);
  assert.equal(eslintrcRoot('{\r// comment\r"extends":"x",\r"rules":{}\r}', 'json'), true);
  assert.equal(eslintrcRoot('anything', 'eslintrc'), true);
  assert.equal(formatOf('doc.json', JSON.stringify({ title: 'Doc', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'rules extends' }] }] })), undefined);
  assert.notEqual(formatOf('package.json', JSON.stringify({ name: 'x', version: '1.0.0', eslintConfig: { extends: 'x', rules: {} } }))?.id, 'eslintrc');
  assert.equal(formatOf('.eslintrc.json', CONFIG)?.id, 'eslintrc');
  assert.equal(formatOf('.eslintrc.json', '{"rules": {"semi": 2}}')?.id, 'eslintrc');
  assert.equal(formatOf('config.json', '{"r\\u0075les":{"semi":2},"extends":"x"}')?.id, 'eslintrc');
  assert.equal(formatOf('config.json', '{"rules":{},"r\\u0075les":[],"extends":"x"}'), undefined);
  assert.equal(formatOf('.eslintrc', '{"rules": {}}')?.id, 'eslintrc');
  assert.equal(formatOf('.eslintrc.js', 'module.exports = { rules: { semi: 2 } };\n')?.id, 'eslintrc');
  assert.equal(formatOf('sub/.eslintrc.cjs', '{ "rules": {} }')?.id, 'eslintrc');
  assert.equal(formatOf('.eslintrc.yaml', 'rules:\n  semi: error\n')?.id, 'eslintrc');
  assert.equal(formatOf('sub/.eslintrc.yml', 'rules:\n  semi: error\n')?.id, 'eslintrc');
  assert.equal(formatOf('app.js', 'module.exports = { rules: { semi: 2 } };\n'), undefined);
  assert.equal(formatOf('config.yaml', 'rules:\n  semi: error\n'), undefined);
});

test('portable-doc import and convert route named ESLint configs (.eslintrc.json, .js, .cjs, .yaml, .yml)', () => {
  const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-eslintrc-cli-'));
  try {
    // Rules-only .eslintrc.json imports as a lint rules doc (not Markdown) and converts without --from.
    const rulesOnly = path.join(tmp, '.eslintrc.json');
    fs.writeFileSync(rulesOnly, '{ "rules": { "semi": 2 } }\n');
    const jsonRes = spawnSync(process.execPath, [bin, 'import', rulesOnly, '--json'], { encoding: 'utf8' });
    assert.equal(jsonRes.status, 0, jsonRes.stderr);
    const jsonOut = JSON.parse(jsonRes.stdout);
    assert.equal(jsonOut.ok, true);
    assert.deepEqual(jsonOut.notices, []);
    assert.ok(validate(jsonOut.doc).ok);
    assert.deepEqual(jsonOut.doc.blocks.map(short), ['# Rules', ['Rule | Level | Options', `[\`semi\`](${RULE}semi) | error | `]]);
    const rulesMd = path.join(tmp, 'rules.md');
    const rulesConv = spawnSync(process.execPath, [bin, 'convert', rulesOnly, rulesMd], { encoding: 'utf8' });
    assert.equal(rulesConv.status, 0, rulesConv.stderr);
    assert.match(fs.readFileSync(rulesMd, 'utf8'), /semi.*error/);

    // Extensionless .eslintrc containing valid Psych-compatible YAML flow mappings/sequences emits eslintrc_refused.
    const flowRc = path.join(tmp, '.eslintrc');
    for (const flow of [
      '{rules: {semi: error}}\n',
      '{"rules": {"semi": error}}\n',
      '{rules: {semi: error}} # comment with } inside\n',
      '{"rules": {"semi": [error, always]}}\n',
      '# header\n{\nextends: ./base,\nrules: {semi: error}\n}\n',
      '---\n{extends: ./base, rules: {semi: error}}\n...\n',
      '%YAML 1.1\n---\n{extends: ./base, rules: {semi: error}}\n',
      `%YAML 1.1 # ${'x'.repeat(200)}\n---\n{extends: ./base, rules: {semi: error}}\n`,
      '# comment\n%YAML 1.1 # ver\n---\n{extends: ./base, rules: {semi: error}}\n',
      '{ignorePatterns: [dist/**], rules: {semi: error}}\n',
      '{ignorePatterns: [/**], rules: {semi: error}}\n',
      '{ignorePatterns: [/**/], rules: {semi: error}}\n',
      '{ignorePatterns: [/**/dist/**/], rules: {semi: error}}\n',
      '{ignorePatterns: [/**/foo], rules: {semi: error}}\n',
      '{ignorePatterns: [a/**/b], rules: {semi: error}}\n',
      '{"ignorePatterns": [/**/dist/**/]}\n',
      '{extends: //server/share, rules: {semi: error}}\n',
      '{extends: ./base,#comment\nrules: {semi: error}}\n',
      '{#comment\nextends: ./base, rules: {semi: error}}\n',
      '[#comment\n./base]\n',
      '{extends: ./base, rules: {semi: error}}#comment\n',
      '{"a":#comment\n1}\n',
      '{a: foo#bar}\n',
      '{"extends": ./shared config, "rules": {"semi": "error"}}\n',
      '{"extends": ./base, "rules": {"semi": "line1\n  line2"}}\n',
      '{"extends": ./base, "rules": {\'semi\': \'line1\n  line2\'}}\n',
      '{a: , b: 1}\n',
      '{a: }\n',
      '{"a":, "b": 1}\n',
      '[a: 1]\n',
      '[a: ]\n',
      '[extends: ./base]\n',
      `{${'a'.repeat(1024)}: 1, rules: {semi: error}}\n`,
      `{"${'a'.repeat(1022)}": 1, rules: {semi: error}}\n`,
      `{${'🌲'.repeat(1024)}: test, rules: {semi: error}}\n`,
      `{"${'🌲'.repeat(1022)}": test, rules: {semi: error}}\n`,
      '{"extends": ./base, "rules": {"semi": "\\U0010FFFF"}}\n',
      '"extends": "eslint:recommended"\n"rules": {"semi": 2}\n',
      '"extends": "eslint:recommended" # comment\n"rules": {"semi": 2}\n',
      '"extends": "eslint:recommended"#comment\n"rules": {"semi": 2}\n',
      '"extends": \'eslint:recommended\' # comment\n"rules": {"semi": 2}\n',
      '"extends": "line1\n  line2" # ok\n"rules": {"semi": 2}\n',
      '"extends": \'line1\n  line2\' # ok\n"rules": {"semi": 2}\n',
      '"rules": {\n  "semi": 2\n}\n"extends": "a"\n',
      'extends:\n  "eslint:recommended" # ok\nrules:\n  semi: error\n',
      'extends:\n  ["a", "b"] # ok\nrules:\n  semi: error\n',
      'extends:\n  - "a" # ok\n  - {"b": 1} # ok\n',
      'extends:\n- a\n- b\nrules:\n  semi: error\n',
      'overrides:\n  - files: ["*.test.js"]\n    rules:\n      semi: off\n',
      'extends: |\n  "a": "b",\nrules:\n  semi: 2\n',
      'extends: |2\n    first\n  second\nrules: {}\n',
      'extends: >2\n  text\n # tail\nrules: {}\n',
      '--- |1\n hello',
      '|1\n hello\n',
      '--- &root\n|1\n hello\n',
      '---\n!!str |1\n hello\n',
      'rules:\n  ? [a, b]: error\n  : warn\n',
      '--- hello\nworld',
      '%TAG !demo! tag:yaml.org,2002:\n--- {rules: {semi: !demo!str error}}\n',
      'id: &id semi\nrules:\n  *id : error\n',
      'rules: {? semi : error}\n',
      'rules: {[semi, eqeqeq]: error}\n',
      'rules:\n  ? semi\n  : error\n',
      'rules: {semi: !test%C3%A9 error}\n',
      'extends: >-\n  "a": "b",\nrules:\n  semi: 2\n',
      'rules:\n  "semi": "error"\n  "eqeqeq": "warn"\n',
      'rules: {semi: &a error}\n',
      'rules: [&a 1, *a]\n',
      'rules: &a !foo {semi: error}\n',
      'rules: {semi, eqeqeq: error}\n',
      '{semi, eqeqeq: error}\n',
      '--- {rules: {semi: error}}\n',
      '--- &a {rules: {semi: error}}\n',
      '--- |\n  hello\n',
      '--- # comment\nrules: {}\n',
      '  # comment\nrules: {}\n',
    ]) {
      fs.writeFileSync(flowRc, flow);
      const flowRes = spawnSync(process.execPath, [bin, 'import', flowRc, '--json'], { encoding: 'utf8' });
      assert.equal(flowRes.status, 0, `${flow}: ${flowRes.stderr}`);
      const flowOut = JSON.parse(flowRes.stdout);
      assert.equal(flowOut.ok, true, flow);
      assert.ok(validate(flowOut.doc).ok, flow);
      assert.deepEqual(flowOut.notices.map((n) => n.code), [REFUSED], flow);
      assert.match(short(flowOut.doc.blocks[0]), /is YAML, so it was not read/, flow);
    }
    assert.match(fromEslintrc('{rules: {semi: error}} /* unclosed', undefined, { name: '.eslintrc' }).failure?.message ?? '', /not JSON/);
    assert.match(fromEslintrc('{rules: {semi: error}}\n', undefined, { name: '.eslintrc.json' }).failure?.message ?? '', /not JSON/);
    assert.match(fromEslintrc('{"rules": {"semi": error}}\n', undefined, { name: '.eslintrc.json' }).failure?.message ?? '', /not JSON/);
    assert.match(fromEslintrc('{ "rules": ', undefined, { name: '.eslintrc' }).failure?.message ?? '', /not JSON/);

    // Invalid YAML/JSONC (bare colons, control chars in comments/scalars, multiline/>1024 implicit keys, indented ---/%YAML, duplicate commas, bad escapes) fails with exit 2 JSON error.
    for (const bad of [
      '{a:, b: 1}\n',
      '[a:]\n',
      '{extends: [plugin:react/recommended], rules: {semi: error}}\n',
      '# header\x00\n{extends: ./base, rules: {semi: error}}\n',
      '{extends: ./base, # in-flow\x07\nrules: {semi: error}}\n',
      '{extends: ./base, rules: {semi: error}} # trailing\x7f\n',
      '{"ex\n tends": ./base, rules: {semi: error}}\n',
      '{\'ex\n tends\': ./base, rules: {semi: error}}\n',
      '{ex\n tends: ./base, rules: {semi: error}}\n',
      `{${'a'.repeat(1025)}: 1, rules: {semi: error}}\n`,
      `{"${'a'.repeat(1023)}": 1, rules: {semi: error}}\n`,
      `{${'🌲'.repeat(1025)}: test, rules: {semi: error}}\n`,
      `{"${'🌲'.repeat(1023)}": test, rules: {semi: error}}\n`,
      `[${'a'.repeat(1025)}: 1]\n`,
      '  ---\n{extends: ./base, rules: {semi: error}}\n',
      '  ---\n{\n  extends: ./base,\n  rules: {semi: error}\n}\n',
      '%YAML 1.1\n{extends: ./base, rules: {semi: error}}\n',
      '%YAML 1.2\n---\n{extends: ./base, rules: {semi: error}}\n',
      '  %YAML 1.1\n---\n{extends: ./base, rules: {semi: error}}\n',
      '%YAML 2.0\n---\n{extends: ./base, rules: {semi: error}}\n',
      '{extends: ./base, rules: {semi:#comment\nerror}}\n',
      '---\n{extends: ./base}\n  ...\n',
      '# header\n{\nextends: ./base,,\nrules: {semi: error}\n}\n',
      '---\n{extends: ./base,, rules: {semi: error}}\n',
      '{"rules":{"semi":[2/*x*/,,]}}\n',
      '{"rules":{"semi":[2//x\n,,]}}\n',
      '{"rules": {"semi": [/**/, ]}}\n',
      '{"rules": {"semi": [/* c */, ]}}\n',
      '{"rules": {"semi": [/* c, d */, 2]}}\n',
      '{"rules": {"semi": [/**/, 2]}}\n',
      '{"rules": {"semi": [2, /* c */,]}}\n',
      '{"rules": {/* c */: 2}}\n',
      '{"rules": {"semi": /**/ , "a": 1}}\n',
      'extends: |\n    first\n  second\nrules: {}\n',
      'extends: |\n  text\n \t\nrules: {}\n',
      'extends: |\n    \n  first\nrules: {}\n',
      'extends: |2\n  first\n second\nrules: {}\n',
      'overrides:\n-\tfiles: ["*.ts"]\nrules: {}\n',
      'overrides:\n- \tfiles: ["*.ts"]\nrules: {}\n',
      '\t# comment\nrules: {}\n',
      ' \t# comment\nrules: {}\n',
      'rules: &a &b {semi: error}\n',
      'rules: [&a/b error, *a/b]\n',
      'rules: {semi: !demo!str error}\n',
      'rules: - semi\n',
      '--- |1\nhello',
      '|1\nhello\n',
      '--- >2\n hello\n',
      'rules: {semi: !test%FF error}\n',
      '%TAG !d! tag:a%FF\n---\nrules: {}\n',
      'extends: a # tail\n  text\nrules: {}\n',
      'extends: a\n  # mid\n  text\nrules: {}\n',
      'rules: {semi: &a &b error}\n',
      'rules: [&a 1, *missing]\n',
      '--- rules: {}\n',
      '--- - a\n',
      '--- "hello",\n',
      '--- &a &b {rules: {semi: error}}\n',
      '"extends": "eslint:recommended",\n"rules": {"semi": 2}\n',
      '"extends": \'eslint:recommended\',\n"rules": {"semi": 2}\n',
      '"extends": "eslint:recommended" trailing\n',
      '"extends": "eslint:recommended" // comment\n',
      '"extends": "eslint:recommended" /* comment */\n',
      '"extends": "line1\n  line2",\n"rules": {"semi": 2}\n',
      '"extends": \'line1\n  line2\',\n"rules": {"semi": 2}\n',
      '"extends": "unterminated\n"rules": {"semi": 2}\n',
      '"extends": "bad\\q"\n',
      '"extends": ["a", "b"],\n"rules": {"semi": 2}\n',
      '"rules": {"semi": 2},\n"extends": "a"\n',
      '"rules": {\n  "semi": 2\n},\n"extends": "a"\n',
      '"rules": {"semi": 2\n',
      'extends:\n  "eslint:recommended",\nrules:\n  semi: error\n',
      'extends:\n  ["a", "b"],\nrules:\n  semi: error\n',
      'extends:\n  - "a",\n',
      'extends:\n  - {"a": 1},\n',
      'overrides:\n  - "files": "*.test.js",\n',
      'overrides:\n  - files: ["*.test.js"],\n    rules:\n      semi: off\n',
      'rules:\n  "semi": "error",\n  "eqeqeq": "warn"\n',
      '"extends": "eslint:recommended"\n  "rules": {"semi": 2}\n',
      'rules:\n\tsemi: error\n',
      'extends: a: b\n',
      '"extends":"eslint:recommended",\n"rules":{"semi":2}\n',
      '{"extends": ./base,, "rules": {"semi": error}}\n',
      '{"extends": ./base, "rules": {"semi": "bad\\q"}}\n',
      '{"extends": ./base, "rules": {"semi": "\\u123"}}\n',
      '{"extends": ./base, "rules": {"semi": "\\U00110000"}}\n',
      '{"extends": ./base, "rules": {"semi": "\\uD800"}}\n',
      '{"extends": ./base, "rules": {"semi": "a\x00b"}}\n',
      '{"extends": ./base, "rules": {"semi": \'a\x00b\'}}\n',
      '{extends: a\x00b}\n',
      '{"extends": ./base, "rules": {"semi": "a\x07b"}}\n',
      '[../base, @scope/pkg]\n',
      '{a: 1 b: 2}\n',
    ]) {
      fs.writeFileSync(flowRc, bad);
      const badRes = spawnSync(process.execPath, [bin, 'import', flowRc, '--json'], { encoding: 'utf8' });
      assert.equal(badRes.status, 2, `${bad}: ${badRes.stdout} ${badRes.stderr}`);
      const badOut = JSON.parse(badRes.stdout);
      assert.equal(badOut.ok, false, bad);
      assert.match(badOut.error?.message ?? '', /not JSON/, bad);
    }

    // 2 MB whitespace/quoted padding in extensionless flow & block YAML and 1000/1001 depth boundary stay linear and bounded.
    const pad = ' '.repeat(2_000_000);
    for (const padded of [
      `{${pad}rules: {semi: error}}\n`,
      `{${pad}"rules": {"semi": error}}\n`,
      `{${pad}extends: ./base, rules: {semi: error}}\n`,
      `{${pad}"extends": ./base, "rules": {"semi": error}}\n`,
      `{${pad}extends: [../base, '@scope/pkg', 'plugin:foo/bar'], rules: {semi: error}}\n`,
      `[${pad}../base, '@scope/pkg', 'plugin:foo/bar']\n`,
      `"extends": "${'a'.repeat(2_000_000)}" # ok\n`,
      `{ignorePatterns: [/**/${'a'.repeat(2_000_000)}/**/], rules: {semi: error}}\n`,
      `[${'['.repeat(999)}a${']'.repeat(999)}]`,
      `rules: ${'['.repeat(1000)}1${']'.repeat(1000)}\n`,
      `extends: |\n  ${'a'.repeat(2_000_000)}\nrules: {}\n`,
      `{${'a'.repeat(2_000_000)}, eqeqeq: error}\n`,
      `rules: {semi: &a ${'x'.repeat(2_000_000)}}\n`,
      `%TAG !demo! tag:yaml.org,2002:\n--- {rules: {semi: !demo!${'a'.repeat(2_000_000)} error}}\n`,
      `--- ${'a'.repeat(1_000_000)}\n${'b'.repeat(1_000_000)}\n`,
      `rules: {? ${'a'.repeat(2_000_000)} : error}\n`,
      `{? ${'['.repeat(999)}a${']'.repeat(999)} : 1}`,
      `rules:\n  ? ${'['.repeat(1000)}1${']'.repeat(1000)}\n  : error\n`,
      `${Array.from({ length: 999 }, (_, k) => `${'  '.repeat(k)}?\n`).join('')}${'  '.repeat(999)}? k\n${'  '.repeat(999)}: v\n`,
      `rules: {semi: !${'%C3%A9'.repeat(333_333)} error}\n`,
      `rules:\n  ? ${'a'.repeat(1_000_000)}\n  : ${'b'.repeat(1_000_000)}\n`,
      `--- &root\n|1\n ${'a'.repeat(2_000_000)}\n`,
      `rules:\n  ? [a, b]: ${'x'.repeat(2_000_000)}\n  : warn\n`,
      `rules:\n  ? ${'['.repeat(511)}a${']'.repeat(511)}: error\n  : warn\n`,
    ]) {
      const out = underBudget(1000, () => fromEslintrc(padded, undefined, { name: '.eslintrc' }));
      assert.ok(validate(out.doc).ok);
      assert.deepEqual(out.notices.map((n) => n.code), [REFUSED]);
      assert.match(short(out.doc.blocks[0]), /is YAML, so it was not read/);
    }
    for (const rejected of [
      `"extends": "${'a'.repeat(2_000_000)}",\n`,
      `{"rules":{"semi":[/* ${'a,'.repeat(1_000_000)} */, 2]}}\n`,
      `extends: |\n    ${'a'.repeat(2_000_000)}\n  second\nrules: {}\n`,
      `[${'['.repeat(1000)}a${']'.repeat(1000)}]`,
      `rules: ${'['.repeat(1001)}1${']'.repeat(1001)}\n`,
      `{? ${'['.repeat(1000)}a${']'.repeat(1000)} : 1}`,
      `rules:\n  ? ${'['.repeat(1001)}1${']'.repeat(1001)}\n  : error\n`,
      `${Array.from({ length: 1000 }, (_, k) => `${'  '.repeat(k)}?\n`).join('')}${'  '.repeat(1000)}? k\n${'  '.repeat(1000)}: v\n`,
      `rules: {semi: !${'%C3%A9'.repeat(333_333)}%FF error}\n`,
      `extends: ${'a'.repeat(2_000_000)} # tail\n  text\nrules: {}\n`,
      `rules:\n  ? ${'['.repeat(512)}a${']'.repeat(512)}: error\n  : warn\n`,
    ]) {
      const out = underBudget(1000, () => fromEslintrc(rejected, undefined, { name: '.eslintrc' }));
      assert.equal(out.doc, null);
      assert.match(out.failure?.message ?? '', /not JSON/);
    }
    // Fast in-process neighbor parity matrix for block scalars, tabs, anchors/tags/aliases, omitted flow values, and inline --- markers.
    for (const validYaml of [
      'extends: |\n  text\n  \t\nrules: {}\n',
      'extends: |\n  \n    first\nrules: {}\n',
      'rules:\n  a: |2\n    first\n    second\n',
      'rules:\n  semi:\t"error"\n',
      'rules:\n  semi:\t|\n    hi\n',
      '{\n\t"rules": {"semi": error}\n}\n',
      'rules: !foo &a {semi: error}\n',
      'rules: {semi: !str error}\n',
      'rules: {&a semi: error}\n',
      'rules: {semi: &a, eqeqeq: *a}\n',
      'rules:\n  &a semi: error\n',
      'rules:\n  a: &x 1\n  b: *x\n',
      '{semi}\n',
      '{"semi", "eqeqeq": 2}\n',
      '{semi: error, eqeqeq}\n',
      '{&a semi, eqeqeq: error}\n',
      '{"ex\n tends"}\n',
      '--- [1, 2]\n',
      '--- >\n  hello\n  world\n',
      '--- "hello" # ok\n',
      '--- hello\n  world\n',
      '--- &a\nrules: {}\n',
      '---\t{rules: {semi: error}}\n',
      '---\t# comment\nrules: {}\n',
      'extends: |\n    first\n  # tail\nrules: {}\n',
      'extends: |2\n # comment\nrules: {}\n',
      'rules:\n  a: >2\n    text\n   # tail\n  b: 1\n',
      '--- |1\n hello\n',
      '--- |\n  hello\n # tail\n',
      '%YAML 1.1\n%TAG !demo! tag:yaml.org,2002:\n---\nrules: {semi: !demo!str error}\n',
      '%TAG !demo! tag:yaml.org,2002: # comment\n---\nrules: {semi: !demo!str error}\n',
      '%TAG !d_1-a! tag:a%20b\n---\nrules: {semi: !d_1-a!x%20y error}\n',
      'rules: {semi: !<tag:yaml.org,2002:str> error}\n',
      'rules: {semi: !a/b!x error}\n',
      'id: &id_1-b semi\nrules:\n  *id_1-b: error\n',
      'id: &id semi\nrules:\n  *id\n',
      'rules: {? semi: error}\n',
      'rules: {? semi, eqeqeq: error}\n',
      'rules: {? [a, b] : error}\n',
      'rules: {? [a,\n b]: 1}\n',
      'rules: {? "a\n b" : 1}\n',
      'rules: {? : error}\n',
      'rules: {?}\n',
      'rules: {[semi, eqeqeq]:error}\n',
      'rules: {{a: 1}: error}\n',
      'rules: {[a, b], c: 1}\n',
      'rules: {?a: 1}\n',
      'rules: [? a : b]\n',
      'rules: -semi\n',
      'rules: -1\n',
      'rules: ?semi\n',
      'rules: :semi\n',
      '--- hello\n\nworld\n',
      '--- hello\n- a\n',
      '--- >2\n  hello\n # tail\n',
      '---\n|1\n hello\n',
      'rules: {semi: !test%E2%82%AC error}\n',
      'rules: {semi: !test%F0%9F%98%80 error}\n',
      '%TAG !d! tag:a%C3%A9\n---\nrules: {semi: !d!x error}\n',
      'rules: {semi: !<tag:a%C3%A9> error}\n',
      'extends: a\n  text\n  more\nrules: {}\n',
      'extends: a # tail\nrules: {}\n',
      'extends: a\n  # comment\nrules: {}\n',
      'extends:\n  a\n  text\n',
      'rules:\n  ? semi\n  : error\n  eqeqeq: warn\n',
      '? rules\n: {semi: error}\n',
      '? rules\n:\n  semi: error\n',
      '? semi\n',
      'rules:\n  ? semi\n  ? eqeqeq\n  : warn\n',
      'rules:\n  ?\n    semi\n  :\n    error\n',
      'rules:\n  ? [a, b]\n  : error\n',
      'rules:\n  ? {a: 1}\n  : error\n',
      'rules:\n  ? "semi"\n  : "error"\n',
      'rules:\n  ? |\n    semi\n  : error\n',
      'rules:\n  ?\n    - a\n    - b\n  : error\n',
      'rules:\n  ? - a\n  : error\n',
      'rules:\n  ? a: 1\n  : error\n',
      'rules:\n  ? semi\n  : - error\n',
      'rules:\n  ? semi\n  :\n  - a\n',
      'rules:\n  ? semi\n  : a: 1\n',
      'overrides:\n  - ? files\n    : ["*.ts"]\n    rules: {}\n',
      'rules:\n  ? &k semi\n  : *k\n',
      '? \n  ? a\n  : 1\n: 2\n',
      '? ? a\n  : 1\n: 2\n',
      '---\n? semi\n: error\n',
      '|\n hello\n',
      '>2\n  hello\n',
      '&a !!str >2\n  hello\n',
      '!!str &a >2\n  hello\n',
      '!!str\n&a\n|1\n hello\n',
      '--- !!str |1\n hello\n',
      '--- &a\n!!str\n|1\n hello\n',
      '%TAG !d! tag:yaml.org,2002:\n--- !d!str\n|1\n hello\n',
      '---\n&a\nrules: {semi: *a}\n',
      '---\n&a\n{semi: *a}\n',
      '&a\n&b rules: *b\n',
      '&a [1, 2]: *a\n',
      '&a\n&b [1, 2]: *b\n',
      '!!map\n!!str rules: {}\n',
      'rules:\n  ? {a: 1}: error\n  : warn\n',
      'rules:\n  ? "a": error\n  : warn\n',
      'rules:\n  ? \'a\': error\n  : warn\n',
      'rules:\n  ? [a, b]: error\n    c: 1\n  : warn\n',
      '[a, b]: error\n',
      '{a: 1}: error\n',
      'rules:\n  [a, b]: error\n',
      'rules:\n  {a: 1}: error\n',
      'rules:\n  ? &k [a, b]: *k\n  : warn\n',
      'rules:\n  &k [a, b]: *k\n',
      'overrides:\n  - [a, b]: error\n',
      'overrides:\n  - {a: 1}: error\n',
      'rules:\n  [a, b]\n',
      'rules:\n  [a, b] : error\n',
    ]) {
      const out = fromEslintrc(validYaml, undefined, { name: '.eslintrc' });
      assert.ok(validate(out.doc).ok, validYaml);
      assert.deepEqual(out.notices.map((n) => n.code), [REFUSED], validYaml);
    }
    for (const invalidInput of [
      '{"rules":{"semi":[/* a, b */ /* c, d */, ]}}\n',
      '{"rules":{"semi":[// c, d\n, 2]}}\n',
      '{"rules":{"semi": /* a, b */, "eqeqeq": 2}}\n',
      '{"rules":{/* c, d */: 2}}\n',
      'rules:\n  a: |2\n    first\n   second\n',
      'extends: |\n\tfirst\n',
      'extends: |\n  first\n\tsecond\n',
      'overrides:\n  -\t"a"\n',
      'overrides:\n  - \t"a"\n',
      'overrides:\n  -\t# comment\n    files: a\n',
      '\t\nrules: {}\n',
      'rules: {}\n\t# comment\n',
      '\t{rules: {semi: error}}\n',
      '{rules: {semi: error}}\n\t# trailing\n',
      'rules: !foo !bar {semi: error}\n',
      'rules: &a !foo &b {semi: error}\n',
      'rules: {semi: !a !b error}\n',
      'rules: {&a &b semi: error}\n',
      'rules:\n  &a &b semi: error\n',
      'rules:\n  a: &x 1\n  b: *y\n',
      '{semi: *a}\n',
      '{semi: !str, eqeqeq: error}\n',
      '{, semi}\n',
      '{semi, , eqeqeq: error}\n',
      '--- "rules": {}\n',
      '---\trules: {}\n',
      '--- |\n    first\n  second\n',
      '--- hello\nrules: {}\n',
      '--- &a &b\nrules: {}\n',
      '%YAML 1.1\n--- rules: {}\n',
      'extends: |\n    first\n  # tail\n    second\n',
      'rules: [&a.b error, *a.b]\n',
      'rules: [&a#b error]\n',
      '%TAG !a! tag:a\n%TAG !a! tag:b\n---\nrules: {}\n',
      '%TAG !demo! tag:a\nrules: {semi: !demo!str error}\n',
      '%TAG !demo! tag:a%ZZb\n---\nrules: {}\n',
      '%TAG !d/a! tag:a\n---\nrules: {}\n',
      'rules: {semi: !foo%ZZbar error}\n',
      'rules: {semi: !<bad tag> error}\n',
      'rules: {semi: !! error}\n',
      '%TAG !demo! tag:a\n---\nrules: {semi: !demo! error}\n',
      'id: &id semi\nrules:\n  *missing : error\n',
      'id: &id semi\nrules:\n  *id extra: error\n',
      'rules: {? semi:error}\n',
      'rules: {[a,\n b]: 1}\n',
      'rules: {:a: 1}\n',
      'rules: -\n',
      'rules: -\tsemi\n',
      'rules: ? semi\n',
      'rules: : semi\n',
      'overrides:\n  - a: - b\n',
      '--- hello\n# comment\nworld\n',
      '--- hello # comment\nworld\n',
      '--- hello\nworld: 1\n',
      '--- |\nhello\n',
      '--- |2\n hello\n',
      '---\n|1\nhello\n',
      'extends: |1\nhello\n',
      'rules: {semi: !test%80 error}\n',
      'rules: {semi: !test%C0%AF error}\n',
      'rules: {semi: !test%C1%BF error}\n',
      'rules: {semi: !test%C3 error}\n',
      'rules: {semi: !test%C3%20 error}\n',
      'rules: {semi: !test%E0%80%AF error}\n',
      'rules: {semi: !test%ED%A0%80 error}\n',
      'rules: {semi: !test%F0%80%80%AF error}\n',
      'rules: {semi: !test%F4%90%80%80 error}\n',
      'rules: {semi: !test%F5%80%80%80 error}\n',
      '%TAG !d! tag:a%C3\n---\nrules: {}\n',
      '%TAG !d! tag:a%ED%A0%80\n---\nrules: {semi: !d!x error}\n',
      'rules: {semi: !<tag:a%FF> error}\n',
      'extends: a\n# mid\n  text\nrules: {}\n',
      'extends: a\n  text # tail\n  more\nrules: {}\n',
      'extends:\n  - a # tail\n    text\n',
      'extends:\n  - a\n    # mid\n    text\n',
      'extends:\n  a # tail\n  text\n',
      'rules:\n  ? "semi",\n  : "error"\n',
      'rules:\n  ? [a, b],\n  : error\n',
      'rules:\n  ? semi # comment\n    more\n  : error\n',
      'rules:\n  ? semi\n   : error\n',
      'rules:\n  ? semi\n : error\n',
      'rules:\n  ? semi\n  : error\n  : extra\n',
      'rules:\n  : orphan\n',
      'rules:\n  ?\tsemi\n  : error\n',
      '|\nhello\n',
      '>2\n hello\n',
      '--- &root\n|1\nhello\n',
      '---\n!!str |1\nhello\n',
      '&a &b >2\n  hello\n',
      '--- &a\n&b\n|1\n hello\n',
      '--- !test%FF\n|1\n hello\n',
      '%YAML 1.2\n--- &a\n|1\n hello\n',
      '!!str\n!!map\n|1\n hello\n',
      '--- &a [1, 2]: *a\n',
      'rules:\n  ? [a, b]:error\n  : warn\n',
      'rules:\n  ? {a: 1}:error\n  : warn\n',
      'rules:\n  ? "a":error\n  : warn\n',
      'rules:\n  ? "a": "b",\n  : warn\n',
      'rules:\n  [a, b]:error\n',
      'rules:\n  [a,\n  b]: error\n',
      'rules:\n  ? [a,\n    b]: error\n  : warn\n',
      'rules:\n  [a, b],\n',
      'rules:\n  ? semi\n  :\terror\n',
      'rules:\n  ? semi\n  - bad\n',
      '--- ? semi\n: error\n',
      'rules:\n  ? !test%FF semi\n  : error\n',
    ]) {
      const out = fromEslintrc(invalidInput, undefined, { name: '.eslintrc' });
      assert.equal(out.doc, null, invalidInput);
      assert.match(out.failure?.message ?? '', /not JSON/, invalidInput);
    }
    // Verify CLI exit 0 + eslintrc_refused on 2 MB whitespace-padded `.eslintrc` flow mappings and standalone flow sequence.
    for (const padded of [
      `{${pad}extends: ./base, rules: {semi: error}}\n`,
      `{${pad}"extends": ./base, "rules": {"semi": error}}\n`,
      `[${pad}../base, '@scope/pkg', 'plugin:foo/bar']\n`,
    ]) {
      fs.writeFileSync(flowRc, padded);
      const cliRes = spawnSync(process.execPath, [bin, 'import', flowRc, '--json'], { encoding: 'utf8' });
      assert.equal(cliRes.status, 0, cliRes.stderr);
      const cliOut = JSON.parse(cliRes.stdout);
      assert.equal(cliOut.ok, true);
      assert.ok(validate(cliOut.doc).ok);
      assert.deepEqual(cliOut.notices.map((n) => n.code), [REFUSED]);
      assert.match(short(cliOut.doc.blocks[0]), /is YAML, so it was not read/);
    }

    // Invalid .eslintrc.json with YAML, JS, or TiddlyWiki-shaped array fails cleanly with exit 2 (never eslintrc_refused or TiddlyWiki).
    const badJsonDir = path.join(tmp, 'bad-json');
    fs.mkdirSync(badJsonDir);
    const badJsonFile = path.join(badJsonDir, '.eslintrc.json');
    for (const [body, msg] of [
      ['rules:\n  semi: error\n', /not JSON/],
      ['module.exports = { rules: {} };\n', /not JSON/],
      ['[{"title":"Fixture","text":"Synthetic note."}]\n', /not a JSON object/],
    ]) {
      fs.writeFileSync(badJsonFile, body);
      const r = spawnSync(process.execPath, [bin, 'import', badJsonFile, '--json'], { encoding: 'utf8' });
      assert.equal(r.status, 2, `${body}: ${r.stdout} ${r.stderr}`);
      const out = JSON.parse(r.stdout);
      assert.equal(out.ok, false, body);
      assert.match(out.error?.message ?? '', msg, body);
    }

    for (const [name, body, why] of [
      ['.eslintrc.js', 'module.exports = { rules: { semi: 2 } };\n', /is code, so it was not read/],
      ['.eslintrc.cjs', '{ "rules": { "semi": 2 } }\n', /is code, so it was not read/],
      ['.eslintrc.yaml', 'rules:\n  semi: error\n', /is YAML, so it was not read/],
      ['.eslintrc.yml', '# Lint config\nrules:\n  semi: error\n', /is YAML, so it was not read/],
    ]) {
      const file = path.join(tmp, name);
      fs.writeFileSync(file, body);
      const r = spawnSync(process.execPath, [bin, 'import', file, '--json'], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
      const out = JSON.parse(r.stdout);
      assert.equal(out.ok, true, name);
      assert.ok(validate(out.doc).ok, name);
      assert.deepEqual(out.notices.map((n) => n.code), [REFUSED], name);
      assert.match(short(out.doc.blocks[0]), why, name);
      const outFile = path.join(tmp, `${name}.out.json`);
      const conv = spawnSync(process.execPath, [bin, 'convert', file, outFile, '--from', 'eslintrc'], { encoding: 'utf8' });
      assert.equal(conv.status, 0, `convert ${name}: ${conv.stderr}`);
      assert.match(conv.stderr, new RegExp(REFUSED), `convert ${name}`);
      const convDoc = JSON.parse(fs.readFileSync(outFile, 'utf8'));
      assert.ok(validate(convDoc).ok, `convert ${name}`);
      assert.match(short(convDoc.blocks[0]), why, `convert ${name}`);
      const outMd = path.join(tmp, `${name}.md`);
      const convAuto = spawnSync(process.execPath, [bin, 'convert', file, outMd], { encoding: 'utf8' });
      assert.equal(convAuto.status, 0, `convert auto ${name}: ${convAuto.stderr}`);
      assert.match(convAuto.stderr, new RegExp(REFUSED), `convert auto ${name}`);
      assert.match(fs.readFileSync(outMd, 'utf8'), why, `convert auto ${name}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('malformed JSONC (unclosed block comments and lone/leading/duplicate commas) is rejected while valid JSONC succeeds', () => {
  for (const bad of [
    '{ "rules": { "semi": 2 } } /* never closed',
    '{"extends":"x","rules":{}} // comment\r/* unclosed',
    '{ "rules": {} } /*/',
    '/* never closed\n{\n  "rules": {}\n}',
    '{ "rules": { "semi": [,] } }',
    '{ "rules": { , } }',
    '{ "rules": { "semi": [1,,] } }',
    '{ "rules": { "semi": [/* c */, ] } }',
    '{ "rules": { "semi": [/* c, d */, 2] } }',
    '{ "rules": { "semi": [/**/, ] } }',
    '{ "rules": { "semi": :, } }',
  ]) {
    const out = fromEslintrc(bad);
    assert.equal(out.doc, null, bad);
    assert.match(out.failure?.message ?? '', /not JSON/, bad);
  }
  // Unclosed /* repeated many times and 16k blank lines must still fail in linear time.
  const many = underBudget(1000, () => fromEslintrc('/*'.repeat(50_000)));
  assert.equal(many.doc, null);
  assert.match(many.failure?.message ?? '', /not JSON/);
  const blanks = underBudget(1000, () => fromEslintrc('\n'.repeat(16_000)));
  assert.equal(blanks.doc, null);
  assert.match(blanks.failure?.message ?? '', /not JSON/);
  // CR-terminated // line comments, closed block comments and genuine trailing commas still import cleanly.
  const cr = fromEslintrc('{\r// comment\r"extends":"x",\r"rules":{}\r}');
  assert.deepEqual(cr.notices, []);
  assert.ok(validate(cr.doc).ok);
  const ok = fromEslintrc('/**/ { "extends": ["eslint:recommended",], "rules": { "semi": ["error", /* opt */ "always",], }, }');
  assert.deepEqual(ok.notices, []);
  assert.ok(validate(ok.doc).ok);
  assert.match(short(ok.doc.blocks[4])[1], /error \| `"always"`/);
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

test('non-primitive levels and globals (including {toString: 1} and arrays) never throw and are reported as unknown', () => {
  const src = JSON.stringify({
    rules: {
      a: { toString: 1 },
      b: [{ toString: 1 }],
      c: [[{ toString: 1 }]],
    },
    globals: {
      obj: { toString: 1 },
      arrBool: [true],
      arrReadonly: ['readonly'],
      arrOff: ['off'],
      okBool: true,
      okFalse: false,
      okOff: 'off',
    },
  });
  const { doc, notices } = fromEslintrc(src);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    '# Rules',
    [
      'Rule | Level | Options',
      `[\`a\`](${RULE}a) | not a level ESLint knows: {"toString": 1} | `,
      `[\`b\`](${RULE}b) | not a level ESLint knows: {"toString": 1} | `,
      `[\`c\`](${RULE}c) | not a level ESLint knows: [{"toString": 1}] | `,
    ],
    '# Globals',
    [
      'Name | Setting',
      '`obj` | not a setting ESLint knows',
      '`arrBool` | not a setting ESLint knows',
      '`arrReadonly` | not a setting ESLint knows',
      '`arrOff` | not a setting ESLint knows',
      '`okBool` | writable',
      '`okFalse` | readonly',
      '`okOff` | off',
    ],
  ]);
});

test('standalone 10,000-deep options and 20,000-deep arrays in rules and globals never overflow the stack, each under 1 s', () => {
  const deepObj = `${'{"a":'.repeat(10_000)}1${'}'.repeat(10_000)}`;
  const deepArr = `${'['.repeat(20_000)}1${']'.repeat(20_000)}`;
  const CASES = {
    deepOption: `{"rules": {"semi": ["error", ${deepObj}]}}`,
    deepRuleArray: `{"rules": {"semi": ${deepArr}}}`,
    deepGlobalArray: `{"rules": {}, "globals": {"x": ${deepArr}}}`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromEslintrc(text));
    assert.deepEqual(notices, [], name);
    assert.ok(validate(doc).ok, name);
  }
  const optDoc = fromEslintrc(CASES.deepOption).doc;
  assert.match(short(optDoc.blocks[1])[1], /\{\u2026\}/);
  const arrDoc = fromEslintrc(CASES.deepRuleArray).doc;
  assert.match(short(arrDoc.blocks[1])[1], /not a level ESLint knows: \[\[.*\[\u2026\]/);
  const globDoc = fromEslintrc(CASES.deepGlobalArray).doc;
  assert.deepEqual(short(globDoc.blocks[3]), ['Name | Setting', '`x` | not a setting ESLint knows']);
});

test('100,000 rules, a 5 MB string and an unclosed /* of 1 MB end with the budget notice, each under 1 s', () => {
  const rules = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`rule-${i}`, 'warn']));
  const CASES = {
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
