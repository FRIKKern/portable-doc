// MyST Markdown (Jupyter Book, Sphinx with myst-parser) imports as blocks (myst-import.js): an
// admonition directive as a callout, {code-block} with :caption: as a code block with a filename,
// {figure} as a figure, {math} as a display equation, (label)= as the next heading's id, {ref}
// and {doc} roles as links and {math} as an equation. {include} and {literalinclude} are never
// followed, other directives stay as code, each with a notice; deep nesting stays within the
// import's one work meter.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MYST_DIRECTIVE_KEPT_AS_CODE, MYST_INCLUDE_NOT_FOLLOWED, MYST_TOCTREE_PLACEHOLDER, readMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const read = (md) => {
  const result = readMarkdown(md);
  assert.deepEqual(validate({ blocks: result.blocks }), { ok: true }, md);
  return result;
};

const NOTE = [
  '```{warning}',
  'Mind these:',
  '',
  '* one',
  '* two',
  '```',
  '',
  '```{code-block} python',
  ':caption: setup.py',
  ':linenos:',
  '',
  'print("hi")',
  '```',
  '',
  '```{figure} img/cat.png',
  ':alt: A cat',
  '',
  'Our cat',
  '```',
  '',
  '(setup)=',
  '## Setup',
  '',
  'See {ref}`setup`.',
  '',
  '```{literalinclude} ../src/app.py',
  '```',
].join('\n');

test('a warning over a list, a code-block with a caption, a figure with alt and caption, (setup)= before a heading and {ref}`setup`: a warning callout, a code block with filename, a figure, a heading with id setup and a #setup link; {literalinclude} stays text with its notice', () => {
  const { blocks, notices } = read(NOTE);
  assert.deepEqual(blocks, [
    {
      type: 'callout',
      tone: 'warning',
      content: [t('Mind these:')],
      slots: { body: [{ type: 'list', ordered: false, items: [[t('one')], [t('two')]] }] },
    },
    { type: 'code', value: 'print("hi")', lang: 'python', filename: 'setup.py' },
    { type: 'figure', child: { type: 'image', src: './img/cat.png', alt: 'A cat' }, caption: 'Our cat' },
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    { type: 'paragraph', content: [t('See '), { type: 'link', href: '#setup', children: [t('setup')] }, t('.')] },
    p('{literalinclude} ../src/app.py'),
  ]);
  assert.deepEqual(notices, [{ code: MYST_INCLUDE_NOT_FOLLOWED, path: '/blocks', line: 26, lines: 2, name: 'literalinclude', importer: 'myst' }]);
});

test('the same note in a fence stays code, with no notice', () => {
  const md = `~~~~md\n${NOTE}\n~~~~`;
  const { blocks, notices } = read(md);
  assert.deepEqual(blocks, [{ type: 'code', value: NOTE, lang: 'md' }]);
  assert.deepEqual(notices, []);
});

test('{ref} with words, {doc} and {math} roles: a #link, a relative .json link and an equation; a role in inline code stays code', () => {
  const { blocks } = read('Read {ref}`the setup <setup>` and {doc}`guide/intro`, not `` {ref}`x` ``.\n\n{math}`x^2`');
  assert.deepEqual(blocks, [
    {
      type: 'paragraph',
      content: [
        t('Read '),
        { type: 'link', href: '#setup', children: [t('the setup')] },
        t(' and '),
        { type: 'link', href: './guide/intro.json', children: [t('guide/intro')] },
        t(', not '),
        { type: 'code', value: '{ref}`x`' },
        t('.'),
      ],
    },
    { type: 'equation', tex: 'x^2' },
  ]);
});

test('{math} is a display equation, {admonition} with :class: tip a titled callout of that tone, :::{note} a callout, {toctree} a toc block and any other directive code, each with a notice', () => {
  const md = [
    '```{math}',
    'E = mc^2',
    '```',
    '',
    '```{admonition} Read me',
    ':class: tip',
    'Mind the gap.',
    '```',
    '',
    ':::{note}',
    'Colons too.',
    ':::',
    '',
    '```{toctree}',
    ':maxdepth: 2',
    'intro',
    'usage',
    '```',
    '',
    '```{glossary}',
    'term',
    '  what it means',
    '```',
  ].join('\n');
  const { blocks, notices } = read(md);
  assert.deepEqual(blocks, [
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'callout', tone: 'success', title: 'Read me', content: [t('Mind the gap.')] },
    { type: 'callout', tone: 'info', content: [t('Colons too.')] },
    { type: 'toc', depth: 2 },
    { type: 'code', value: 'term\n  what it means' },
  ]);
  assert.deepEqual(notices, [
    { code: MYST_TOCTREE_PLACEHOLDER, path: '/blocks', line: 14, lines: 5, name: 'toctree', entries: 2 },
    { code: MYST_DIRECTIVE_KEPT_AS_CODE, path: '/blocks', line: 20, lines: 4, name: 'glossary' },
  ]);
});

test('a role whose words hold a long run of spaces reads in linear time, within 1 s: words <target> is still a link, and one with no <target> stays as written', () => {
  const gap = ' '.repeat(40_000);
  const md = `See {ref}\`the${gap}setup <setup>\`, {doc}\`Guide${gap}page <guide>\` and {ref}\`a${gap}b\`.`;
  const { blocks, notices } = underBudget(1000, () => read(md));
  assert.deepEqual(notices, []);
  assert.deepEqual(blocks, [
    {
      type: 'paragraph',
      content: [
        t('See '),
        { type: 'link', href: '#setup', children: [t(`the${gap}setup`)] },
        t(', '),
        { type: 'link', href: './guide.json', children: [t(`Guide${gap}page`)] },
        t(' and {ref}'),
        { type: 'code', value: `a${gap}b` },
        t('.'),
      ],
    },
  ]);
});

test('10,000 nested ::: fences are cut by the work meter, within 1 s: past 32 deep they stay as written, and the rest is plain text with the budget notice', () => {
  const d = 10_000;
  const md = `${':::{note}\n'.repeat(d)}deep\n${':::\n'.repeat(d)}`;
  const { blocks, notices } = underBudget(1000, () => readMarkdown(md));
  assert.equal(validate({ blocks }).ok, true);
  const budget = notices.filter((n) => n.code === 'import_work_spent');
  assert.equal(budget.length, 1);
  assert.equal(budget[0].rule, 'budget');
  assert.ok(budget[0].line > 32 && budget[0].line < d, `cut at line ${budget[0].line}`);
  // The words are all kept: the text past the cut is one plain paragraph, the word inside it too.
  assert.match(JSON.stringify(blocks), /deep/);
});
