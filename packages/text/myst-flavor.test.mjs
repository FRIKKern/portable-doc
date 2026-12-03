// toMarkdown's flavor: 'myst' (myst-flavor.js) writes MyST for Jupyter Book and Sphinx: callouts,
// code with a filename, figures and equations as directives, a heading's id as an (id)= target,
// #links to it as {ref} and relative .json links as {doc} roles. Fences outgrow what is inside
// them, the doc's words never become MyST markup, the MyST import reads it back as the same blocks,
// and a 2 MB doc finishes under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
const myst = (blocks) => toMarkdown({ blocks }, { flavor: 'myst' });

test('a titled warning, code with a filename, a captioned figure, an equation, a heading with id setup and a #setup link write MyST directives, a target and a {ref} role', () => {
  const md = myst([
    { type: 'callout', tone: 'warning', title: 'Back up first', content: [t('Stop the server.')] },
    { type: 'code', value: 'print("hi")', lang: 'python', filename: 'setup.py' },
    { type: 'figure', child: { type: 'image', src: './img/cat.png', alt: 'A cat' }, caption: 'Our cat' },
    { type: 'equation', tex: 'e = mc^2', display: true },
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    { type: 'paragraph', content: [t('See '), link('#setup', 'the setup'), t(' and '), link('./guide/intro.json', 'the guide'), t('.')] },
    { type: 'paragraph', content: [t('Untargeted '), link('#nowhere', 'here'), t(' and '), link('./x.json#a', 'there'), t('.')] },
    { type: 'equation', tex: 'x^2' },
  ]);
  assert.equal(
    md,
    [
      '```{admonition} Back up first\n:class: warning\n\nStop the server.\n```',
      '```{code-block} python\n:caption: setup.py\n\nprint("hi")\n```',
      '```{figure} ./img/cat.png\n:alt: A cat\n\nOur cat\n```',
      '```{math}\ne = mc^2\n```',
      '(setup)=\n## Setup',
      'See {ref}`the setup <setup>` and {doc}`the guide <guide/intro>`.',
      'Untargeted [here](#nowhere) and [there](./x.json#a).',
      '{math}`x^2`',
    ].join('\n\n') + '\n',
  );
});

test('content holding ``` gets a longer fence, and an argument holding a backtick a tilde fence', () => {
  const inner = { type: 'code', value: '```\nx\n```', lang: 'md' };
  assert.equal(myst([{ type: 'callout', tone: 'success', content: [t('Look:')], slots: { body: [inner] } }]), '`````{tip}\nLook:\n\n````md\n```\nx\n```\n````\n`````\n');
  assert.equal(myst([{ type: 'code', value: '````\ny', lang: 'md', filename: 'a.md' }]), '`````{code-block} md\n:caption: a.md\n\n````\ny\n`````\n');
  assert.equal(myst([{ type: 'equation', tex: 'a`b', display: true }]), '```{math}\na`b\n```\n');
  assert.equal(myst([{ type: 'equation', tex: 'a`b' }]), '{math}``a`b``\n');
  assert.equal(myst([{ type: 'callout', tone: 'danger', title: 'a `b`', content: [t('c')] }]), '~~~{admonition} a \\`b\\`\n:class: danger\n\nc\n~~~\n');
});

test('with the MyST import on main, the written MyST reads back as the same blocks, with no notice', () => {
  const blocks = [
    { type: 'callout', tone: 'warning', content: [t('Mind these:')], slots: { body: [{ type: 'list', ordered: false, items: [[t('one')], [t('two')]] }] } },
    { type: 'callout', tone: 'success', title: 'Tip', content: [t('Short words.')] },
    { type: 'code', value: 'print("hi")', lang: 'python', filename: 'setup.py' },
    { type: 'figure', child: { type: 'image', src: './img/cat.png', alt: 'A cat' }, caption: 'Our cat' },
    { type: 'equation', tex: 'e = mc^2', display: true },
    { type: 'equation', tex: 'x^2' },
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    { type: 'paragraph', content: [t('See '), link('#setup', 'setup'), t(' and '), link('./guide/intro.json', 'the guide'), t('.')] },
    { type: 'paragraph', content: [t('{literalinclude} ../src/app.py')] },
  ];
  const { blocks: back, notices } = readMarkdown(myst(blocks));
  assert.deepEqual(back, blocks);
  assert.deepEqual(notices, []);
});

// MyST markup as words: dollar maths, a substitution, roles, a target, a comment, a block break, a
// colon fence, a directive's options and a fence.
const WORDS = '$x$ {{ s }} {ref}`x` {doc}`y` {math}`z`';
const LINES = '(t)=\n% c\n+++\n:::{note}\n:class: danger\n```{warning}\n---';

test('MyST markup in the words stays words: read back as written, and nowhere unescaped in the output', () => {
  const blocks = [
    { type: 'paragraph', content: [t(`${WORDS}\n${LINES}`)] },
    { type: 'callout', tone: 'info', content: [t(`${LINES}\n${WORDS}`)] },
    { type: 'list', ordered: false, items: [[t(WORDS)]] },
    { type: 'callout', tone: 'info', content: [t(':class: danger\nwords')] },
  ];
  const md = myst(blocks);
  assert.deepEqual(readMarkdown(md).blocks, blocks);
  // A title, caption, heading and filename are MyST inline text too: escaped the same way.
  const places = myst([
    { type: 'callout', tone: 'warning', title: WORDS, content: [t('c')] },
    { type: 'figure', child: { type: 'image', src: 'a.png', alt: 'A' }, caption: WORDS },
    { type: 'heading', level: 2, content: [t(WORDS)] },
    { type: 'code', value: 'x', lang: 'js', filename: WORDS },
  ]);
  for (const out of [md, places]) {
    assert.doesNotMatch(out, /(?<!\\)\$|(?<!\\)\{\{|\}`/, out);
    assert.doesNotMatch(out, /^(?:\(t\)=|%|\+\+\+|:::)/m, out);
  }
});

test('flavor myst takes no callouts and no round-trip mode, and an unknown flavor names it', () => {
  assert.throws(() => toMarkdown({ blocks: [] }, { flavor: 'myst', callouts: 'github' }), /give callouts or flavor/);
  assert.throws(() => toMarkdown({ blocks: [] }, { flavor: 'myst', mode: 'round-trip' }), /round-trip mode cannot take flavor: 'myst'/);
  assert.throws(() => toMarkdown({ blocks: [] }, { flavor: 'pelican' }), /'hugo', 'myst' or 'obsidian'/);
});

test('a 2 MB doc of MyST markup, backtick runs and fences finishes under 1 s', () => {
  const blocks = [
    { type: 'paragraph', content: [t(`${WORDS} `.repeat(16_000))] },
    { type: 'callout', tone: 'info', title: 'T', content: [t('```\n'.repeat(100_000))] },
    { type: 'code', value: '````\n'.repeat(100_000), filename: 'a.js' },
    { type: 'equation', tex: '`'.repeat(200_000) },
    { type: 'heading', level: 2, id: 'h', content: [t('H')] },
    { type: 'paragraph', content: Array.from({ length: 20_000 }, () => link('#h', 'h')) },
  ];
  assert.ok(JSON.stringify(blocks).length > 2_000_000);
  const md = underBudget(1000, () => myst(blocks));
  assert.match(md, /^`{5}\{code-block\}/m);
  assert.match(md, /^\(h\)=$/m);
});
