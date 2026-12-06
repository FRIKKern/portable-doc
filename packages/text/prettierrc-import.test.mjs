// SPDX-License-Identifier: Apache-2.0
// fromPrettierrc reads a Prettier config (prettierrc-import.js): comments and trailing commas allowed, each
// option with its value and words, defaults noted, plugins listed and never loaded, an options table per
// override; code and YAML configs refused with a notice; a .json taken only by its root; text kept as text;
// and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/prettierrc.js';
import { CODE, YAML, fromPrettierrc, prettierRoot } from './prettierrc-import.js';

const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.value)).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content));

const CONFIG = `// Shared style for the repo.
{
  /* Wide lines. */ "printWidth": 100,
  "tabWidth": 2, // the default
  "useTabs": false, "semi": false, "singleQuote": true, "trailingComma": "es5", "arrowParens": "avoid", "endOfLine": "crlf",
  "plugins": ["prettier-plugin-tailwindcss"],
  "overrides": [
    { "files": ["*.md", "*.mdx"], "options": { "proseWrap": "always", "printWidth": 80, } },
    { "files": "*.test.js", "excludeFiles": "legacy/**", "options": { "semi": true } },
  ],
}
`;

test('a .prettierrc with comments, eight options (two at default), a plugin and two overrides imports to its tables and words', () => {
  const { doc, notices } = fromPrettierrc(CONFIG, undefined, { name: 'site/.prettierrc' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '.prettierrc');
  assert.deepEqual(doc.blocks.map(short), [
    '## Options',
    ['Option | Value | Meaning', '`printWidth` | 100 | wrap lines at 100 characters', '`tabWidth` | 2 | indent levels 2 columns wide (default)', '`useTabs` | false | indent with spaces (default)', '`semi` | false | no semicolons', '`singleQuote` | true | single quotes', '`trailingComma` | es5 | trailing commas where ES5 allows them', '`arrowParens` | avoid | no parentheses around a lone arrow function parameter where possible', '`endOfLine` | crlf | CRLF line endings'],
    '## Plugins', 'Listed as written: no plugin is loaded.', ['`prettier-plugin-tailwindcss`'], '## Overrides', '### *.md, *.mdx',
    ['Option | Value | Meaning', '`proseWrap` | always | wrap prose at the print width', '`printWidth` | 80 | wrap lines at 80 characters (default)'],
    '### *.test.js, except legacy/**', ['Option | Value | Meaning', '`semi` | true | semicolons at the ends of statements (default)'],
  ]);
  // The same through import's table, by its ending.
  assert.deepEqual(importText('.prettierrc', CONFIG), fromPrettierrc(CONFIG, undefined, { name: '.prettierrc' }));
});

test('a config written as code or as YAML is refused with a notice', () => {
  const CONFIGS = [['.prettierrc.js', 'module.exports = { semi: false };\n', CODE], ['prettier.config.cjs', '{}', CODE], ['.prettierrc', 'export default { semi: false };\n', CODE]];
  for (const [name, text, code] of [...CONFIGS, ['.prettierrc', '# YAML\nsemi: false\nsingleQuote: true\n', YAML]]) {
    const { doc, notices } = fromPrettierrc(text, undefined, { name });
    assert.deepEqual(doc.blocks, [], name);
    assert.deepEqual(notices.map((x) => x.code), [code], name);
  }
  assert.match(fromPrettierrc('{ "semi": false "tabWidth": 2 }').failure.message, /not JSON/);
  assert.match(fromPrettierrc('[1]').failure.message, /root is not an object/);
});

test('a .json is taken only when its top holds two of the six common options', () => {
  const doc = { title: 'Doc', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'semi singleQuote' }] }] };
  const pkg = { name: 'lights', version: '1.0.0', scripts: { build: 'tsc' }, prettier: { semi: false, singleQuote: true } };
  for (const text of [doc, pkg, { semi: false }, [{ semi: false, tabWidth: 2 }]].map((v) => JSON.stringify(v))) {
    assert.equal(prettierRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'prettierrc', text);
  }
  assert.equal(formatOf('.prettierrc.json', CONFIG)?.id, 'prettierrc');
  assert.equal(formatOf('.prettierrc', '{}')?.id, 'prettierrc');
});

test('{ } < > in the text stay text, as written', () => {
  const { doc } = fromPrettierrc('{ "parser": "<b>{x}</b>", "<s>": "{{ y }} > z", "overrides": [{ "files": "<a>/{b,c}", "options": {} }] }', undefined, { name: '<t>' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<t>');
  assert.deepEqual(doc.blocks.map(short), ['## Options', ['Option | Value | Meaning', '`parser` | <b>{x}</b> | read every file with the <b>{x}</b> parser', '`<s>` | {{ y }} > z | '], '## Overrides', '### <a>/{b,c}']);
});

test('a 10,000-deep object, 100,000 overrides and 5 MB strings end with the budget notice, each under 1 s', () => {
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    deep: `{ "semi": false, "x": ${'{"a":'.repeat(10_000)}1${'}'.repeat(10_000)} }`,
    overrides: JSON.stringify({ semi: false, overrides: Array.from({ length: 100_000 }, (_, i) => ({ files: `*.${i}`, options: { semi: true } })) }),
    long: JSON.stringify({ parser: long, overrides: [{ files: long, options: { parser: long } }] }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPrettierrc(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: '.prettierrc' });
  assert.deepEqual(notices, []);
  const table = (...rows) => ['Option | Value | Meaning', ...rows];
  const options = table('`tabWidth` | 2 | indent levels 2 columns wide (default)', '`semi` | false | no semicolons', '`singleQuote` | true | single quotes');
  assert.deepEqual(doc.blocks.map(short), ['## Options', options, '## Overrides', '### *.md', table('`proseWrap` | always | wrap prose at the print width')]);
  assert.deepEqual(format.ends, ['prettierrc', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
});
