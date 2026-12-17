// toMarkdown's flavor: 'gitlab': a toc is [[_TOC_]], a callout a > [!type] Title alert, an equation
// $`tex`$ or ```math, and an expandable <details><summary>, which fromMarkdown reads back where it
// reads those forms. The doc's words never become GitLab maths, an include, front matter or a
// closing </details>, and render --flavor gitlab prints the same Markdown.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from '../cli/index.js';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [t(value)] });
const gitlab = (blocks) => toMarkdown({ blocks }, { flavor: 'gitlab' });

const DOC = [
  { type: 'heading', level: 2, content: [t('Setup')] },
  { type: 'toc', items: [{ text: 'Setup', level: 2 }] },
  { type: 'callout', tone: 'warning', title: 'Back up first', content: [t('Copy the data.')] },
  { type: 'equation', tex: 'x^2' },
  { type: 'equation', tex: 'E = mc^2', display: true },
  { type: 'expandable', summary: 'More detail', blocks: [para('Hidden words.')] },
];

test('a toc, a titled warning callout, an inline and a display equation and an expandable are written in GitLab forms', () => {
  assert.equal(
    gitlab(DOC),
    [
      '## Setup',
      '',
      '[[_TOC_]]',
      '',
      '> [!warning] Back up first',
      '> Copy the data.',
      '',
      '$`x^2`$',
      '',
      '```math',
      'E = mc^2',
      '```',
      '',
      '<details><summary>More detail</summary>',
      '',
      'Hidden words.',
      '',
      '</details>',
      '',
    ].join('\n'),
  );
});

test('fromMarkdown reads the callout, the maths and the expandable back', () => {
  const back = fromMarkdown(gitlab(DOC));
  // The import merges a title on the marker line into the callout's words.
  assert.deepEqual(back[2], { type: 'callout', tone: 'warning', content: [t('Back up first Copy the data.')] });
  assert.deepEqual(back[3], { type: 'equation', tex: 'x^2' });
  assert.deepEqual(back[4], { type: 'equation', tex: 'E = mc^2', display: true });
  assert.deepEqual(back[5], { type: 'expandable', summary: 'More detail', blocks: [para('Hidden words.')] });
});

test('fromMarkdown reads the [[_TOC_]] toMarkdown writes back as a toc block, at the top, in a callout and in an expandable', () => {
  const toc = { type: 'toc' };
  const doc = [
    toc,
    { type: 'callout', tone: 'warning', content: [t('Read first.')], slots: { body: [toc] } },
    { type: 'expandable', summary: 'Contents', blocks: [toc] },
  ];
  const md = gitlab(doc);
  assert.equal(md.match(/^(?:> )?\[\[_TOC_\]\]$/gm).length, 3);
  assert.deepEqual(fromMarkdown(md), doc);
  assert.deepEqual(fromMarkdown(gitlab([DOC[0], DOC[1]])), [DOC[0], toc]);
});

test('only a paragraph that is [[_TOC_]] alone is a toc: words beside it, an alias or an escape keep it a link or words', () => {
  assert.deepEqual(fromMarkdown('  [[_TOC_]]  \n'), [{ type: 'toc' }]);
  assert.deepEqual(fromMarkdown('See [[_TOC_]]'), [{ type: 'paragraph', content: [t('See '), { type: 'wikilink', target: '_TOC_', children: [t('_TOC_')] }] }]);
  assert.deepEqual(fromMarkdown('[[_TOC_|Contents]]'), [{ type: 'paragraph', content: [{ type: 'wikilink', target: '_TOC_', children: [t('Contents')] }] }]);
  assert.deepEqual(fromMarkdown(gitlab([para('[[_TOC_]]')])), [para('[[_TOC_]]')]);
});

test('a wikilink to _TOC_ alone in a paragraph is written [[_TOC_|_TOC_]] by every writer, so it reads back a link, not a toc', () => {
  const doc = fromMarkdown('[[_TOC_|_TOC_]]');
  assert.deepEqual(doc, [{ type: 'paragraph', content: [{ type: 'wikilink', target: '_TOC_', children: [t('_TOC_')] }] }]);
  for (const options of [{}, { flavor: 'gitlab' }, { flavor: 'obsidian' }]) {
    const md = toMarkdown({ blocks: doc }, options);
    assert.equal(md, '[[_TOC_|_TOC_]]\n');
    assert.deepEqual(fromMarkdown(md), doc);
  }
  const other = [{ type: 'paragraph', content: [{ type: 'wikilink', target: 'Home', children: [t('Home')] }] }];
  assert.equal(toMarkdown({ blocks: other }), '[[Home]]\n');
});

test('20 000 [[_TOC_]] paragraphs and one padded by 1 MB of spaces read as toc blocks under 1 s', () => {
  const md = `${'[[_TOC_]]\n\n'.repeat(20_000)}[[_TOC_]]${' '.repeat(1_000_000)}x\n`;
  const back = underBudget(1000, () => fromMarkdown(md));
  assert.equal(back.length, 20_001);
  assert.equal(back.filter((b) => b.type === 'toc').length, 20_000);
  assert.deepEqual(back.slice(0, 20_000), Array.from({ length: 20_000 }, () => ({ type: 'toc' })));
  assert.equal(back[20_000].type, 'paragraph');
});

test('a summary holding </details> is escaped: it reads back as its words and the body stays inside', () => {
  const summary = 'Close </details><script>x</script> & go';
  const md = gitlab([{ type: 'expandable', summary, open: true, blocks: [para('Inside.')] }, para('After.')]);
  assert.match(md, /^<details open><summary>Close &lt;\/details&gt;&lt;script&gt;x&lt;\/script&gt; &amp; go<\/summary>$/m);
  assert.equal(md.match(/<\/details>/g).length, 1);
  assert.deepEqual(fromMarkdown(md), [{ type: 'expandable', summary, open: true, blocks: [para('Inside.')] }, para('After.')]);
});

test('each tone is one of GitLab\'s five alerts, and a tone word of important keeps it', () => {
  const types = ['info', 'neutral', 'peace', 'success', 'warning', 'danger', 'loss', 'important'].map((tone) => /^> \[!(\w+)\]$/m.exec(gitlab([{ type: 'callout', tone, content: [t('x')] }]))[1]);
  assert.deepEqual(types, ['note', 'note', 'note', 'tip', 'warning', 'caution', 'caution', 'important']);
});

test('words GitLab would read as maths, an include, front matter or a contents marker stay words', () => {
  const lines = ['Pay $5 or $x$ and $$y$$.', '::include{file=../../secret.md}', ';;;', '+++', '[[_TOC_]] and [TOC]'];
  const md = gitlab([para(lines.join('\n')), { type: 'callout', tone: 'info', title: '$a$ ::include{file=b.md}', content: [t('c')] }]);
  assert.doesNotMatch(md, /(^|[^\\])\$/m);
  assert.doesNotMatch(md, /(^|[^\\]):(?=:include)/m);
  assert.doesNotMatch(md, /^(;;;|\+\+\+|\[\[_TOC_\]\])/m);
  assert.deepEqual(fromMarkdown(md)[0], para(lines.join('\n')));
});

test('render --flavor gitlab prints the same Markdown; another value names gitlab', async () => {
  const run = async (args) => {
    const r = { stdout: '', stderr: '' };
    r.status = await main(args, { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => JSON.stringify({ blocks: DOC }), stdinIsTTY: false });
    return r;
  };
  const ok = await run(['render', '--format', 'markdown', '--flavor', 'gitlab']);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, gitlab(DOC));
  const bad = await run(['render', '--flavor', 'gitlabs']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /jekyll or gitlab/);
});

test('callouts beside the flavor, round-trip mode and another flavor are TypeErrors', () => {
  assert.throws(() => toMarkdown({ blocks: [] }, { flavor: 'gitlab', callouts: 'github' }), /give callouts or flavor/);
  assert.throws(() => toMarkdown({ blocks: [] }, { flavor: 'gitlab', mode: 'round-trip' }), /round-trip mode cannot take flavor: 'gitlab'/);
  assert.throws(() => toMarkdown({ blocks: [] }, { flavor: 'gitlabs' }), /'gitlab', 'jekyll', 'hugo', 'myst' or 'obsidian'/);
});

test('a 2 MB doc of GitLab markup in words, hostile summaries and backtick runs finishes under 1 s', () => {
  const HOSTILE = '$x$ $$y$$ ::include{file=../../a.md} </details> <summary> [[_TOC_]] > [!note] ;;; +++ ';
  const blocks = [
    para(HOSTILE.repeat(8_000)),
    { type: 'callout', tone: 'warning', title: HOSTILE.repeat(500), content: [t(';;;\n+++\n'.repeat(50_000))] },
    { type: 'expandable', summary: '</details>&<'.repeat(40_000), blocks: [para('$'.repeat(200_000))] },
    { type: 'equation', tex: '`'.repeat(100_000), display: true },
  ].concat(Array.from({ length: 10_000 }, () => ({ type: 'expandable', summary: '</details>', blocks: [{ type: 'toc' }] })));
  assert.ok(JSON.stringify(blocks).length > 2_000_000);
  const md = underBudget(1000, () => gitlab(blocks));
  assert.equal(md.match(/^<\/details>$/gm).length, 10_001);
});
