// Pandoc and Quarto Markdown's extras import as what they mean (pandoc-import.js): fenced-div
// callouts, definition lists, simple and grid tables, line blocks, and citations kept as code with
// one notice. In a fence they stay code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { readMarkdown } from './index.js';
import { pandocToMarkdown, PANDOC_CITATIONS_KEPT, PANDOC_DIV_UNWRAPPED } from './pandoc-import.js';

const t = (value) => ({ type: 'text', value });
const b = (value) => ({ type: 'strong', children: [t(value)] });
const code = (value) => ({ type: 'code', value });
const read = (md) => {
  const out = readMarkdown(md);
  assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, md);
  return out;
};
const pandocNotices = (notices) => notices.filter((n) => n.code.startsWith('pandoc_'));

const DOC = [
  '::: {.callout-warning title="Careful"}', //  1
  'Back up first.',
  '',
  '- one',
  '- two',
  ':::',
  '',
  'Apple', //                                     8
  ': A red fruit.',
  '',
  'Banana',
  ': A yellow fruit.',
  '',
  'Cherry',
  ': A small fruit.',
  '',
  'Item    Price', //                            17
  '----  -------',
  'a           1',
  'bb         22',
  '',
  '+------+------+', //                          22
  '| Name | Note |',
  '+======+======+',
  '| a    | two  |',
  '|      | line |',
  '+------+------+',
  '',
  '| The first line', //                         29
  '| the second',
  '| last',
  '',
  'See [@smith2020, p. 4] and [-@doe2021].', // 33
].join('\n');

test('a warning callout with a title, a definition list, a simple and a grid table, a line block and two citations', () => {
  const { blocks, notices } = read(DOC);
  assert.deepEqual(blocks, [
    {
      type: 'callout',
      tone: 'warning',
      title: 'Careful',
      content: [t('Back up first.')],
      slots: { body: [{ type: 'list', ordered: false, items: [[t('one')], [t('two')]] }] },
    },
    {
      type: 'list',
      ordered: false,
      items: [
        [b('Apple'), t(' A red fruit.')],
        [b('Banana'), t(' A yellow fruit.')],
        [b('Cherry'), t(' A small fruit.')],
      ],
    },
    { type: 'table', head: [[t('Item')], [t('Price')]], rows: [[[t('a')], [t('1')]], [[t('bb')], [t('22')]]] },
    { type: 'table', head: [[t('Name')], [t('Note')]], rows: [[[t('a')], [t('two line')]]] },
    { type: 'paragraph', content: [t('The first line\nthe second\nlast')] },
    { type: 'paragraph', content: [t('See '), code('[@smith2020, p. 4]'), t(' and '), code('[-@doe2021]'), t('.')] },
  ]);
  assert.deepEqual(pandocNotices(notices), [{ code: PANDOC_CITATIONS_KEPT, path: '/blocks', line: 33, lines: 1, keys: ['smith2020', 'doe2021'] }]);
});

test('a simple table takes its align from where the head sits on the rule; a grid table from the colons in its rule', () => {
  // Flush left only, flush right only, neither, both.
  const simple = pandocToMarkdown(['Left     Right    Mid     Both', '------  ------  --------  ----', 'a       b       c         d'].join('\n'));
  assert.deepEqual(simple.markdown.split('\n'), ['| Left | Right | Mid | Both |', '| :--- | ---: | :---: | --- |', '| a | b | c | d |']);
  const grid = pandocToMarkdown(['+----+----+', '| a  | b  |', '+:===+===:+', '| 1  | 2  |', '+----+----+'].join('\n'));
  assert.deepEqual(grid.markdown.split('\n'), ['| a | b |', '| :--- | ---: |', '| 1 | 2 |', '', '']);
});

test('divs pair as Pandoc pairs them, a title comes from the first heading, and a div of other classes is unwrapped with a notice', () => {
  const md = [
    '::: {.note}',
    'Outer.',
    '',
    '::: {.callout-tip}',
    '## Fast',
    'Use the cache.',
    ':::',
    ':::',
    '',
    '::: {.aside #x}',
    'Kept.',
    ':::',
  ].join('\n');
  const { blocks, notices } = read(md);
  assert.deepEqual(blocks, [
    { type: 'callout', tone: 'info', content: [t('Outer.')], slots: { body: [{ type: 'callout', tone: 'success', title: 'Fast', content: [t('Use the cache.')] }] } },
    { type: 'paragraph', content: [t('Kept.')] },
  ]);
  assert.deepEqual(pandocNotices(notices), [{ code: PANDOC_DIV_UNWRAPPED, path: '/blocks', line: 10, lines: 3, classes: ['aside'] }]);
});

test('the same text in a fence stays code, Docusaurus admonitions and GFM tables read as before, and plain text is left alone', () => {
  const fenced = `\`\`\`markdown\n${DOC}\n\`\`\``;
  const { blocks, notices } = read(fenced);
  assert.deepEqual(blocks, [{ type: 'code', value: DOC, lang: 'markdown' }]);
  assert.deepEqual(pandocNotices(notices), []);
  assert.equal(pandocToMarkdown(':::tip[Fast]\nUse it.\n:::'), null);
  assert.equal(pandocToMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |'), null);
  assert.equal(pandocToMarkdown('Mail me@example.com or see [the docs](https://example.com).'), null);
  assert.equal(pandocToMarkdown('`[@key]` in code'), null);
});
