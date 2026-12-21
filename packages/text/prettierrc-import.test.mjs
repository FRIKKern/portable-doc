// SPDX-License-Identifier: Apache-2.0
// fromPrettierrc reads a Prettier config (prettierrc-import.js): JSON with comments and trailing commas, an
// Options table in words with defaults marked, plugins named only, overrides by file glob; code and YAML configs
// refused with a notice; a .json taken only by its root; text kept as text; and hostile inputs cut by the
// import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { REFUSED, fromPrettierrc, prettierrcRoot } from './prettierrc-import.js';
import { format } from './formats/prettierrc.js';

// The doc's blocks in short: a heading as `## text`, inline code as `` `x` ``, a table as its rows of cell
// words joined by ' | ', a list as its items' words joined by ', '.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)).join(', ') : words(b.content);

const CONFIG = `// House style for the lights repo.
{
  /* Wide lines. */
  "printWidth": 100,
  "tabWidth": 2, // the default
  "useTabs": false,
  "semi": false,
  "singleQuote": true,
  "trailingComma": "es5",
  "arrowParens": "avoid",
  "endOfLine": "crlf",
  "plugins": ["prettier-plugin-tailwindcss"],
  "overrides": [
    { "files": ["*.md", "*.mdx"], "options": { "proseWrap": "always", "printWidth": 80, } },
    { "files": "*.json", "excludeFiles": "package.json", "options": { "tabWidth": 4 } },
  ],
}
`;

test('a .prettierrc with comments, eight options (two at the default), a plugin and two overrides imports to tables in words', () => {
  const { doc, notices } = format.read(CONFIG, { name: 'lights/.prettierrc' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '.prettierrc');
  assert.deepEqual(doc.blocks.map(short), [
    '# Options',
    [
      'Option | Value | In words',
      '`printWidth` | `100` | lines up to 100 characters',
      '`tabWidth` | `2` | indent levels are 2 spaces wide (the default)',
      '`useTabs` | `false` | indent with spaces (the default)',
      '`semi` | `false` | no semicolons',
      '`singleQuote` | `true` | single quotes',
      '`trailingComma` | `es5` | trailing commas where ES5 allows them',
      '`arrowParens` | `avoid` | no parentheses around a lone arrow function parameter',
      '`endOfLine` | `crlf` | CRLF line endings',
    ],
    '# Plugins',
    'Named here only: no plugin is loaded.',
    '`prettier-plugin-tailwindcss`',
    '# Overrides',
    '## `*.md, *.mdx`',
    ['Option | Value | In words', '`proseWrap` | `always` | prose wrapped at the print width', '`printWidth` | `80` | lines up to 80 characters (the default)'],
    '## `*.json`',
    'Not for: `package.json`',
    ['Option | Value | In words', '`tabWidth` | `4` | indent levels are 4 spaces wide'],
  ]);
});

test('a YAML .prettierrc and a .prettierrc.js are refused with a notice, nothing read', () => {
  const yaml = format.read('# House style\nsemi: false\nsingleQuote: true\n', { name: '.prettierrc' });
  assert.ok(validate(yaml.doc).ok);
  assert.deepEqual(yaml.notices.map((n) => n.code), [REFUSED]);
  assert.match(short(yaml.doc.blocks[0]), /is YAML, so it was not read/);
  for (const [name, text] of [['.prettierrc.js', 'module.exports = { semi: false };\n'], ['prettier.config.cjs', '{ "semi": false }'], ['.prettierrc', 'export default { semi: false };\n']]) {
    const js = format.read(text, { name });
    assert.deepEqual(js.notices.map((n) => n.code), [REFUSED], name);
    assert.match(short(js.doc.blocks[0]), /is code, so it was not read/, name);
  }
  assert.match(fromPrettierrc('{ "semi": ').failure.message, /not JSON/);
  assert.match(fromPrettierrc('[1]').failure.message, /not a JSON object/);
});

test('a .json is taken only by its root: never a doc, a package.json or one Prettier key', () => {
  assert.deepEqual(format.ends, ['prettierrc', 'json']);
  assert.equal(prettierrcRoot('{"semi": false, "tabWidth": 4}', 'json'), true);
  assert.equal(prettierrcRoot('/* x */ {\n // y\n "semi": false, "useTabs": true,\n}', 'json'), true);
  assert.equal(prettierrcRoot('{"semi": false}', 'json'), false);
  assert.equal(prettierrcRoot('{"a": {"semi": false, "tabWidth": 4}}', 'json'), false);
  assert.equal(prettierrcRoot('{"title": "semi", "blocks": [{"type": "paragraph", "content": [{"type": "text", "value": "tabWidth"}]}]}', 'json'), false);
  assert.equal(prettierrcRoot('anything', 'prettierrc'), true);
  assert.equal(formatOf('doc.json', JSON.stringify({ title: 'Doc', blocks: [] })), undefined);
  assert.notEqual(formatOf('package.json', JSON.stringify({ name: 'x', version: '1.0.0', scripts: { test: 'node --test' } }))?.id, 'prettierrc');
  assert.equal(formatOf('.prettierrc.json', '{"semi": false, "singleQuote": true}')?.id, 'prettierrc');
  assert.equal(formatOf('.prettierrc', CONFIG)?.id, 'prettierrc');
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromPrettierrc('{"parser": "<b>{x}</b>", "plugins": ["{{ p }}"], "overrides": [{"files": "<script>{}</script>", "options": {"<k>": "{v}"}}]}', undefined, { title: '<t>{x}' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<t>{x}');
  assert.deepEqual(doc.blocks.map(short), [
    '# Options',
    ['Option | Value | In words', '`parser` | `<b>{x}</b>` | files parsed as <b>{x}</b>'],
    '# Plugins',
    'Named here only: no plugin is loaded.',
    '`{{ p }}`',
    '# Overrides',
    '## `<script>{}</script>`',
    ['Option | Value | In words', '`<k>` | `{v}` | not a Prettier option: a plugin may read it'],
  ]);
});

test('a 10,000-deep option, 100,000 overrides and a 5 MB string end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const overrides = Array.from({ length: 100_000 }, (_, i) => ({ files: `*.${i}`, options: { tabWidth: 4 } }));
  const CASES = {
    deep: JSON.stringify({ semi: false, deep: 'DEEP', overrides }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    overrides: JSON.stringify({ semi: false, overrides }),
    long: JSON.stringify({ semi: false, parser: 'x'.repeat(5_000_000) }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPrettierrc(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this config was not read: the import's work budget ran out.", name);
  }
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: '.prettierrc' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.blocks.length, 5);
  assert.equal(format.root(format.sample, 'json'), true);
});

test('a config of 16 kB of blank lines is read once: the code and YAML checks do not rescan the run from each line', () => {
  // Each line break, CR or line separator starts a line for /^…/m, and a free \s* at each start ran on over the
  // whole run after it: a square over the 16 kB those checks look at, hundreds of ms per config.
  for (const ch of ['\n', '\r', '\r\n', ' \n', '\t\n', ' ']) {
    const blanks = underBudget(20, () => fromPrettierrc(ch.repeat(16_000)));
    assert.equal(blanks.doc, null, JSON.stringify(ch));
    assert.match(blanks.failure?.message ?? '', /not JSON/, JSON.stringify(ch));
  }
  // After the run, a code or YAML config is still told by its first word, indented or not, by any space but a
  // line break (a no-break space, a vertical tab, a form feed).
  const pad = '\n'.repeat(8_000);
  for (const [text, what] of [[`${pad}module.exports = {};`, 'code'], [`${pad}  const x = 1;`, 'code'], [`${pad}semi: false`, 'YAML'], [`${pad}\t"semi": false`, 'YAML'], ['\u00a0export default {};', 'code'], ['\vmodule.exports = {};', 'code'], ['\u00a0semi: false', 'YAML'], [`${pad}\u00a0export default {};`, 'code'], [`${pad}\f\u00a0semi: false`, 'YAML']]) {
    const { doc, notices } = underBudget(20, () => fromPrettierrc(text));
    assert.ok(validate(doc).ok, what);
    assert.equal(notices[0]?.code, REFUSED, what);
    assert.match(doc.blocks[0].content[0].value, new RegExp(`is ${what}, so it was not read`), what);
  }
});
