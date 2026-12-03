// toMarkdown's flavor: 'gitlab': a toc as [[_TOC_]], a callout as > [!warning] Title, maths as
// $`…`$ and ```math, an expandable as <details><summary>; the import reads the callout, maths and
// expandable back; the doc's text cannot close a <details>, open maths or write [[_TOC_]]; a
// hostile 2 MB doc is quick. render --flavor gitlab prints the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from '../cli/index.js';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [t(value)] });

const DOC = {
  blocks: [
    { type: 'toc', items: [{ text: 'Install', level: 2, anchor: 'install' }] },
    { type: 'callout', tone: 'warning', title: 'Back up first', content: [t('Copy the data.')] },
    { type: 'equation', tex: 'a^2 + b^2' },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'expandable', summary: 'More detail', blocks: [para('Hidden text.')] },
  ],
};

test('flavor gitlab writes [[_TOC_]], > [!warning] Title, $`…`$, ```math and <details>', () => {
  const md = toMarkdown(DOC, { flavor: 'gitlab' });
  assert.equal(md.split('\n')[0], '[[_TOC_]]');
  assert.match(md, /^> \[!warning\] Back up first\n>\n> Copy the data\.$/m);
  assert.match(md, /^\$`a\^2 \+ b\^2`\$$/m);
  assert.match(md, /^```math\nE = mc\^2\n```$/m);
  assert.match(md, /^<details><summary>More detail<\/summary>\n\nHidden text\.\n\n<\/details>$/m);
});

test('each tone is one of GitLab alert types; an open expandable is <details open>', () => {
  const tones = { info: 'note', neutral: 'note', peace: 'note', success: 'tip', warning: 'warning', danger: 'caution', loss: 'caution' };
  for (const [tone, type] of Object.entries(tones)) {
    assert.equal(toMarkdown([{ type: 'callout', tone, content: [t('Hi.')] }], { flavor: 'gitlab' }), `> [!${type}]\n>\n> Hi.\n`, tone);
  }
  assert.match(toMarkdown([{ type: 'expandable', summary: 'S', open: true, blocks: [] }], { flavor: 'gitlab' }), /^<details open><summary>S<\/summary>\n\n<\/details>\n$/);
});

test('fromMarkdown reads the callout, the maths and the expandable back', () => {
  const blocks = fromMarkdown(toMarkdown(DOC, { flavor: 'gitlab' }));
  const callout = blocks.find((b) => b.type === 'callout');
  assert.equal(callout.tone, 'warning');
  assert.match(JSON.stringify(callout), /Back up first/);
  assert.match(JSON.stringify(callout), /Copy the data\./);
  const maths = blocks.filter((b) => b.type === 'equation');
  assert.deepEqual(maths.map((b) => [b.tex, b.display === true]), [['a^2 + b^2', false], ['E = mc^2', true]]);
  const details = blocks.find((b) => b.type === 'expandable');
  assert.equal(details.summary, 'More detail');
  assert.deepEqual(details.blocks.map((b) => b.type), ['paragraph']);
  assert.match(JSON.stringify(details.blocks), /Hidden text\./);
});

test("the doc's text cannot close a <details>, open maths or write GitLab's own markers", () => {
  const evil = '</details><script>x</script> & `$x$` $$y$$ [[_TOC_]] [!note] *b* _i_ [l](javascript:1)';
  const doc = [
    { type: 'heading', level: 2, content: [t(evil)] },
    { type: 'callout', tone: 'warning', title: evil, content: [t(evil)] },
    { type: 'expandable', summary: evil, blocks: [para(evil), { type: 'expandable', summary: '</summary></details>', blocks: [para('</details>')] }] },
  ];
  const md = toMarkdown(doc, { flavor: 'gitlab' });
  // Only the two <details> the writer opens are closed, each on its own line; the text's tags are escaped.
  assert.equal(md.match(/(?<!\\)<\/details>/g).length, 2);
  assert.equal(md.match(/^<\/details>$/gm).length, 2);
  assert.equal(md.match(/(?<!\\)<\/summary>/g).length, 2);
  assert.doesNotMatch(md, /(?<!\\)<script/);
  // No $ of the text is left bare, and no [[_TOC_]]: the doc has no toc block.
  assert.doesNotMatch(md, /(?<!\\)\$/);
  assert.doesNotMatch(md, /\[\[_TOC_\]\]/);
  assert.doesNotMatch(md, /^> \[!note\]/m);
  // The summary reads back as the words it was.
  const back = fromMarkdown(md).find((b) => b.type === 'expandable');
  assert.equal(back.summary, evil);
  assert.equal(back.blocks.find((b) => b.type === 'expandable')?.summary, '</summary></details>');
});

test('a hostile 2 MB doc is written in under 1 s of CPU', () => {
  const line = '</details> $x$ [[_TOC_]] `a` <summary> & ';
  const big = line.repeat(Math.ceil(2_000_000 / line.length / 3));
  const doc = [
    { type: 'toc', items: [{ text: big.slice(0, 1000), level: 1 }] },
    { type: 'callout', tone: 'danger', title: big.slice(0, 10_000), content: [t(big)] },
    { type: 'expandable', summary: big, blocks: [para(big)] },
    { type: 'paragraph', content: [t(big)] },
  ];
  assert.ok(JSON.stringify(doc).length >= 2_000_000);
  const md = underBudget(1000, () => toMarkdown(doc, { flavor: 'gitlab' }));
  assert.equal(md.match(/^<\/details>$/gm).length, 1);
});

test('render --flavor gitlab prints the same Markdown; an unknown flavor names gitlab', async () => {
  const run = async (args, input) => {
    const r = { stdout: '', stderr: '' };
    const io = { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => input, stdinIsTTY: false };
    r.status = await main(args, io);
    return r;
  };
  const doc = JSON.stringify(DOC);
  const ok = await run(['render', '--format', 'markdown', '--flavor', 'gitlab'], doc);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout.trimEnd(), toMarkdown(DOC, { flavor: 'gitlab' }).trimEnd());
  const bad = await run(['render', '--format', 'markdown', '--flavor', 'gitlub'], doc);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--flavor must be gitlab, hugo or obsidian/);
});
