// SPDX-License-Identifier: Apache-2.0
// render --format djot: the Djot writer (writers/djot.js) pins its page form, its one escape, and its writer
// file's rows. The Djot reader (djot-import.js) reads escaped text back as written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDjot } from './djot-import.js';
import { keeps, toDjot, writer } from './writers/djot.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });

const DOC = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Getting started')] },
    { type: 'heading', level: 3, id: 'install', content: [t('Setup')] },
    p(t('Read '), t('this', 'strong'), t(', '), t('then', 'em'), t(' run '), t('npm test', 'code'), t(', skip '), t('that', 'strike'), t(', mind '), t('this', 'highlight'), t(', x'), t('2', 'sup'), t(' and H'), t('2', 'sub'), t('O, see '), t('the site', { type: 'link', href: 'https://example.com/docs' }), t(' and a note[1].')),
    { type: 'figure', caption: 'The map', child: { type: 'image', src: 'images/map.png', alt: 'A map of the park' } },
    { type: 'list', ordered: true, items: [{ content: [t('Pack')], children: [{ type: 'list', task: true, items: [{ content: [t('Water')], checked: true }, { content: [t('Map')] }] }] }, 'Walk'] },
    { type: 'figure', caption: 'Opening hours', child: { type: 'table', head: ['Day', 'Hours'], rows: [['Monday', '9–5'], ['Sunday', 'closed']] } },
    { type: 'code', lang: 'js', value: 'console.log(1);\n' },
    { type: 'callout', tone: 'warning', title: 'Back up first', content: [t('Copy the folder.')] },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The rangers' },
    { type: 'equation', tex: 'a^2 + b^2' },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Seen at dawn.' }] },
  ],
};

const EXPECTED = `# Field guide

## Getting started

{#install}
### Setup

Read *this*, _then_ run \`npm test\`, skip {-that-}, mind {=this=}, x^2^ and H~2~O, see [the site](https://example.com/docs) and a note[^1].

![A map of the park](images/map.png)

_The map_

1. Pack

   - [x] Water
   - [ ] Map
2. Walk

| Day | Hours |
|---|---|
| Monday | 9–5 |
| Sunday | closed |

^ Opening hours

\`\`\`js
console.log(1);
\`\`\`

::: warning
*Warning — Back up first*

Copy the folder.
:::

> Leave no trace.
>
> — The rangers

$\`a^2 + b^2\`

$$\`E = mc^2\`

***

[^1]: Seen at dawn.
`;

test('a doc writes the expected Djot: headings, marks, a link, an image, a nested list, a captioned table, code, a warning callout, a quote, math and a footnote', () => {
  assert.equal(toDjot(DOC), EXPECTED);
});

test('doc text holding _ * { } < > and other markup is escaped, so it stays text', () => {
  const s = 'a_b *c* {=x=} {#id} <b>x</b> `y` [z](w) ^s^ ~t~ | :smile: \\ $`x` [^1] {- d -}';
  const out = toDjot([p(t(s))]);
  assert.equal(out, 'a\\_b \\*c\\* \\{=x=\\} \\{#id\\} \\<b\\>x\\</b\\> \\`y\\` \\[z\\](w) \\^s\\^ \\~t\\~ \\| \\:smile: \\\\ $\\`x\\` \\[\\^1\\] \\{- d -\\}\n');
  // The Djot reader reads it back as the same words, one text run: no mark, attribute, raw HTML or link.
  assert.deepEqual(fromDjot(out).doc.blocks, [p(t(s))]);
  // A line of text that would open a heading, item, definition, break, quote, caption or div stays text.
  assert.equal(toDjot([p(t('# no\n- a\n1. b\na) c\n: d\n***\n> q\n^ cap\n::: warning\n(i) e'))]), '\\# no\n\\- a\n1\\. b\na\\) c\n\\: d\n\\*\\*\\*\n\\> q\n\\^ cap\n\\::: warning\n\\(i) e\n');
  // A heading, a caption and a code file name keep { } < > as text too; a file name is a quoted attribute.
  assert.equal(toDjot([{ type: 'heading', level: 2, content: [t('{#id} <hr>')] }, { type: 'figure', caption: '{c} <d>', child: { type: 'image', src: 'a.png', alt: '<x>' } }, { type: 'code', filename: 'a "b".js', value: 'x' }]),
    '## \\{#id\\} \\<hr\\>\n\n![\\<x\\>](a.png)\n\n_\\{c\\} \\<d\\>_\n\n{title="a \\"b\\".js"}\n```\nx\n```\n');
  // A link to an unsafe address is its words alone.
  assert.equal(toDjot([p(t('go', { type: 'link', href: 'javascript:alert(1)' }))]), 'go\n');
});

test('words that end in a backslash keep their mark or link: the escaped backslash before a closer does not escape it', () => {
  const link = { type: 'link', href: 'https://example.com/a' };
  const out = toDjot([p(t('C:\\', 'strong'), t(' '), t('dir\\', 'em'), t(' '), t('a\\', 'underline'), t(' '), t('b\\', 'strike'), t(' '), t('C:\\', link), t(' x'), t('2\\', 'sup'), t(' H'), t('2\\', 'sub'))]);
  assert.equal(out, '*C:\\\\* _dir\\\\_ {+a\\\\+} {-b\\\\-} [C:\\\\](https://example.com/a) x^2\\\\^ H~2\\\\~\n');
  const w = (type, value) => ({ type, children: [t(value)] });
  assert.deepEqual(fromDjot(out), { doc: { blocks: [p(w('strong', 'C:\\'), t(' '), w('em', 'dir\\'), t(' '), w('underline', 'a\\'), t(' '), w('strikethrough', 'b\\'), t(' '), { type: 'link', href: 'https://example.com/a', children: [t('C:\\')] }, t(' x'), t('2\\', 'sup'), t(' H'), t('2\\', 'sub'))] }, notices: [] });
  // Plain prose and addresses stay unescaped; an address as a link's words, code by a mark and nested marks read back whole.
  const prose = toDjot([p(t('See https://example.com/a?b=c, a:b and '), t('https://example.com/x', { type: 'link', href: 'https://example.com/x' }), t(' then '), t('npm *', 'code'), t('*bold*', 'strong'), t(' and '), t('em', 'em', 'strong'), t('\\', 'em'), t('!'))]);
  assert.equal(prose, 'See https://example.com/a?b=c, a:b and [https://example.com/x](https://example.com/x) then `npm *`*\\*bold\\** and _*em*__\\\\_!\n');
  assert.deepEqual(fromDjot(prose), { doc: { blocks: [p(t('See https://example.com/a?b=c, a:b and '), { type: 'link', href: 'https://example.com/x', children: [t('https://example.com/x')] }, t(' then '), { type: 'code', value: 'npm *' }, w('strong', '*bold*'), t(' and '), { type: 'em', children: [w('strong', 'em')] }, w('em', '\\'), t('!'))] }, notices: [] });
});

test('a table cell holding a backtick, as text or as code, reads back as its own cell', () => {
  const cell = (...content) => content;
  const code = (value) => ({ type: 'code', value });
  const rows = [[cell(t('a`b')), cell(t('c'))], [cell(code('x`y')), cell(t('d|e'))], [cell(code('``')), cell(t('f\\'))], [cell(t('`')), cell(code('g|h'))]];
  const written = toDjot({ blocks: [{ type: 'table', rows }] });
  assert.equal(written, '| a\\`b | c |\n| ``x`y`` | d\\|e |\n| ``` `` ``` | f\\\\ |\n| \\` | `g|h` |\n');
  assert.deepEqual(fromDjot(written).doc.blocks, [{ type: 'table', rows }]);
});

test('a heading gets an {#id} line only when its id is not the one Djot gives its words; a callout in a callout gets a longer fence', () => {
  assert.equal(toDjot([{ type: 'heading', level: 2, id: 'Getting-started', content: [t('Getting started')] }]), '## Getting started\n');
  assert.equal(toDjot([{ type: 'callout', tone: 'note', content: [t('Out')], slots: { body: [{ type: 'callout', tone: 'tip', content: [t('In')] }] } }]), ':::: info\n*Info*\n\nOut\n\n::: success\n*Success*\n\nIn\n:::\n::::\n');
});

test('an empty doc writes nothing, and a doc writes the same text twice', () => {
  assert.equal(toDjot([]), '');
  assert.equal(toDjot([{ type: 'paragraph', content: [] }, { type: 'table', head: [], rows: [] }, { type: 'code', lang: '', value: '' }]), '');
  assert.equal(toDjot(DOC), toDjot(structuredClone(DOC)));
});

test('the writer file is render --format djot and the Djot registry writer, with its keeps', () => {
  assert.equal(writer.format.name, 'djot');
  assert.equal(writer.format.write(DOC), EXPECTED);
  assert.deepEqual(writer.registry.map((w) => [w.name, w.writes, w.write(DOC.blocks).output]), [['Djot', 'djot', toDjot(DOC.blocks)]]);
  assert.deepEqual(Object.keys(keeps), ['Djot']);
});

// A text run's marks wrap it in one pass. Each mark used to trim the whole run again, so a long run under
// many marks took their product: 50,000 spaces under 50,000 marks took seconds.
const RUN = 50_000;
// One mark set many times wraps the words once: __x__ would read back as words and marks, not the em.
test('a long run under many marks is written in linear time, the mark once round the words and the spaces outside', () => {
  const lead = ' '.repeat(RUN);
  const run = (value, mark) => [p(t(value, ...Array(RUN).fill(mark)))];
  assert.equal(underBudget(250, () => toDjot(run(`${lead}x `, 'em'))), '_x_\n');
  assert.equal(underBudget(250, () => toDjot(run(`a${lead}b`, 'strong'))), `*a${lead}b*\n`);
  assert.equal(underBudget(250, () => toDjot(run(`${lead}\t${lead}`, 'underline'))), '');
});

test('marks on one run nest as written: the first outermost, the white space round the words outside them all', () => {
  assert.equal(toDjot([p(t('a'), t(' \t b c\u00a0', 'strong', 'em', 'sup', { type: 'mark' }, 'underline'), t('z'))]), 'a \t *_^{={+b c+}=}^_*\u00a0z\n');
  assert.equal(toDjot([p(t('see '), t(' docs ', 'em', { type: 'link', attrs: { href: 'https://example.com' } }, 'strong'))]), 'see  _*[docs](https://example.com)*_\n');
  assert.equal(toDjot([p(t('a'), t(' \n ', 'strong', 'em'), t('b'))]), 'a\nb\n');
  assert.equal(toDjot([p(t('x'), t('😀\ud83d', 'strong', 'sub'), t('y'))]), 'x*~😀\ud83d~*y\n');
});

// A keyed table's columns may share a key, so a row holds one value in each of them. Each cell value is
// written once: writing it again per column took the value's length times the column count.
const COLUMNS = 30_000;
test('a keyed table of many columns sharing a key and one long value is written in linear time', () => {
  const columns = Array.from({ length: COLUMNS }, () => ({ key: 'x', text: 'X' }));
  const rows = [{ x: ' '.repeat(COLUMNS) }, { x: `a${' '.repeat(COLUMNS)}b` }];
  const expected = ['| X |'.repeat(COLUMNS).replaceAll('||', '|'), `|${'---|'.repeat(COLUMNS)}`, `|${'  |'.repeat(COLUMNS)}`, `|${' a b |'.repeat(COLUMNS)}`].join('\n');
  assert.equal(underBudget(250, () => toDjot([{ type: 'table', columns, rows }])), `${expected}\n`);
});

test('a table cell value shared by many cells writes the same in each, its note marker too', () => {
  const shared = [t('a'), t('b[1]', 'strong')];
  const doc = [{ type: 'table', head: [shared, shared], rows: [[shared, 'x', shared], { cells: [shared] }] }, { type: 'footnote', notes: [{ text: 'Seen.' }] }];
  assert.equal(toDjot(doc), '| a*b[^1]* | a*b[^1]* |  |\n|---|---|---|\n| a*b[^1]* | x | a*b[^1]* |\n| a*b[^1]* |  |  |\n\n[^1]: Seen.\n');
});

// Two code spans side by side, `a``b`, read back as one span holding a``b. Bare code spans in a row go out as
// one span of their words; a mark, a link or any word between them keeps them apart as before.
test('code spans side by side are written as one span, so they read back as their words and not a``b', () => {
  const code = (value) => ({ type: 'code', value });
  const cases = [
    [[t('a', 'code'), t('b', 'code')], '`ab`', [code('ab')]],
    [[t('a`', 'code'), code('`b')], '```a``b```', [code('a``b')]],
    [[t('a', 'code'), t(''), t('b ', 'code'), t('c')], '`ab` c', [code('ab'), t(' c')]],
    [[t('a', 'code'), t('x'), t('b', 'code')], '`a`x`b`', [code('a'), t('x'), code('b')]],
    [[t('a', 'code'), t('b', 'code', 'strong')], '`a`*`b`*', [code('a'), { type: 'strong', children: [code('b')] }]],
  ];
  for (const [content, written, read] of cases) {
    const djot = toDjot([p(...content)]);
    assert.equal(djot, `${written}\n`);
    assert.deepEqual(fromDjot(djot), { doc: { blocks: [p(...read)] }, notices: [] });
  }
});
