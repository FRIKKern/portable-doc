// SPDX-License-Identifier: Apache-2.0
// fromEditorconfig reads an .editorconfig file (editorconfig-import.js) as text only: root noted, a table per
// section of each property, its value and its plain words, tool keys in a second table, comments as notes, a
// notice for an unknown value; { } < > kept as text; and hostile files cut by the import's one work meter in
// under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { BAD_VALUE, fromEditorconfig } from './editorconfig-import.js';
import { format } from './formats/editorconfig.js';

const FILE = `# Shared style for every file.
root = true

# Everything.
[*]
indent_style = space
indent_size = 2
end_of_line = LF
charset = utf-8
trim_trailing_whitespace = true
insert_final_newline = true

; Scripts are wider.
[*.{js,ts}]
# The team agreed on 100.
max_line_length = 100
ij_javascript_use_double_quotes = false

[Makefile]
indent_style = tab
indent_size = 4

[*.md]
indent_style = tab3
trim_trailing_whitespace = unset
`;

const words = (nodes) => nodes.map((n) => n.value).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const HEAD = 'Property | Value | In words | Note';
const TOOLS = 'Tool-specific settings, read only by the tools that know them:';

test('an .editorconfig with root, comments, a * section, a {js,ts} section, a Makefile with tabs, an ij_ key and one bad value imports to its tables, words and notice', () => {
  const { doc, notices } = fromEditorconfig(FILE, undefined, { title: '.editorconfig' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '.editorconfig');
  assert.deepEqual(doc.blocks.map(short), [
    'This is the root .editorconfig: editors stop looking in the folders above it.',
    '# *',
    'Everything.',
    [
      HEAD,
      'indent_style | space | indent with 2 spaces | ',
      'indent_size | 2 | indent levels are 2 columns | ',
      'end_of_line | LF | LF line endings | ',
      'charset | utf-8 | UTF-8 | ',
      'trim_trailing_whitespace | true | trim trailing spaces | ',
      'insert_final_newline | true | end with a newline | ',
    ],
    '# *.{js,ts}',
    'Scripts are wider.',
    [HEAD, 'max_line_length | 100 | lines up to 100 characters | The team agreed on 100.'],
    TOOLS,
    ['Key | Value | Note', 'ij_javascript_use_double_quotes | false | '],
    '# Makefile',
    [HEAD, 'indent_style | tab | indent with tabs | ', 'indent_size | 4 | tabs, shown 4 wide | '],
    '# *.md',
    [HEAD, 'indent_style | tab3 | not a known value: editors ignore it | ', "trim_trailing_whitespace | unset | the editor's default | "],
  ]);
  // Globs, properties and values are code.
  assert.equal(doc.blocks[1].content[0].type, 'code');
  assert.deepEqual(doc.blocks[3].rows[0].slice(0, 2).map((c) => c[0].type), ['code', 'code']);
  assert.deepEqual(notices, [{ code: BAD_VALUE, path: '/blocks/12', line: 24, fix: 'indent_style is space or tab (or unset), not "tab3"; editors ignore this value' }]);
});

test('a file not marked root says so; stray lines are counted in one notice', () => {
  const { doc, notices } = fromEditorconfig('indent_size = 2\n[*.py]\ntab_width = 8\nnonsense\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    'Not marked as the root: editors also read .editorconfig files in the folders above this one.',
    '# *.py',
    [HEAD, 'tab_width | 8 | tabs, shown 8 wide | '],
  ]);
  assert.deepEqual(notices.map((n) => [n.code, n.line, n.count]), [['editorconfig_lines_skipped', 1, 2]]);
});

test('the format takes a file named .editorconfig through its reader; its sample imports', () => {
  assert.equal(formatOf('.editorconfig', FILE)?.id, 'editorconfig');
  assert.equal(formatOf('app/.editorconfig', FILE)?.id, 'editorconfig');
  assert.equal(fileRow('editorconfig'), formatOf('x.editorconfig', FILE));
  assert.equal(format.read(FILE, { name: 'app/.editorconfig' }).doc.title, '.editorconfig');
  assert.equal(format.read(FILE).doc.title, '.editorconfig');
  const sample = format.read(format.sample);
  assert.deepEqual(sample.notices, []);
  assert.ok(validate(sample.doc).ok);
  assert.deepEqual(sample.doc.blocks.filter((b) => b.type === 'heading').map(short), ['# *', '# Makefile']);
});

test('{ } < > in globs, keys, values and notes stay text', () => {
  const { doc } = fromEditorconfig('# Use <script>alert(1)</script> {{ here }}\n[<b>{x}</b>]\n; <i>{n}</i>\nij_<s>{k}</s> = <img src=x>{v}\ncharset = <u>{c}</u>\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    'Not marked as the root: editors also read .editorconfig files in the folders above this one.',
    '# <b>{x}</b>',
    'Use <script>alert(1)</script> {{ here }}',
    [HEAD, 'charset | <u>{c}</u> | not a known value: editors ignore it | '],
    TOOLS,
    ['Key | Value | Note', 'ij_<s>{k}</s> | <img src=x>{v} | <i>{n}</i>'],
  ]);
  const nodes = JSON.stringify(doc.blocks).match(/"type":"[a-z]+"/g);
  for (const n of new Set(nodes)) assert.ok(['"type":"paragraph"', '"type":"table"', '"type":"heading"', '"type":"text"', '"type":"code"'].includes(n), n);
});

test('100,000 sections, 50,000 keys in one section and a 5 MB glob of 20,000 nested braces end with the budget notice, each under 1 s', () => {
  const braces = `${'{a,'.repeat(20_000)}b${'}'.repeat(20_000)}`;
  const CASES = {
    sections: Array.from({ length: 100_000 }, (_, i) => `[*.e${i}]\nindent_size = 2`).join('\n'),
    keys: `[*]\n${Array.from({ length: 50_000 }, (_, i) => `ij_key_${i} = value ${i}`).join('\n')}\n`,
    glob: `[${braces}${'x'.repeat(5_000_000 - braces.length)}]\nindent_style = tab\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromEditorconfig(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  // Under the default budget each still ends in time.
  for (const text of Object.values(CASES)) assert.ok(validate(underBudget(1000, () => fromEditorconfig(text)).doc).ok);
});
