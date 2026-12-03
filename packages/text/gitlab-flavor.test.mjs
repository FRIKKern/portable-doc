// toMarkdown(doc, { flavor: 'gitlab' }) and render --flavor gitlab: a toc as [[_TOC_]], callouts as
// GitLab alerts with the title on the marker line, maths as $`…`$ and ```math, expandables as
// <details>, and the doc's words escaped so GitLab shows them as typed. fromMarkdown reads the
// callout, maths and expandable back.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkdown, toMarkdown } from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, '..', 'cli', 'bin', 'portable-doc.mjs');
const t = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [t(value)] });

const blocks = [
  { type: 'toc', items: [{ text: 'Tides', level: 2 }] },
  { type: 'heading', level: 2, content: [t('Tides')] },
  { type: 'callout', tone: 'warning', title: 'Mind the gap', content: [t('Check the tables.')] },
  { type: 'equation', tex: 'a^2' },
  { type: 'equation', tex: 'E=mc^2', display: true },
  { type: 'expandable', summary: 'Old tables', blocks: [para('Kept for **reference**.')] },
];

test('a toc, a titled warning, an inline and a display equation and an expandable are GitLab forms', () => {
  assert.equal(
    toMarkdown(blocks, { flavor: 'gitlab' }),
    [
      '[[_TOC_]]',
      '## Tides',
      '> [!warning] Mind the gap\n> Check the tables.',
      '$`a^2`$',
      '```math\nE=mc^2\n```',
      '<details><summary>Old tables</summary>\n\nKept for \\*\\*reference\\*\\*.\n\n</details>',
    ].join('\n\n') + '\n',
  );
});

test('each tone is note, tip, caution or warning, a tone of important is kept, and the body follows in the quote', () => {
  const tones = { info: 'note', neutral: 'note', success: 'tip', peace: 'tip', warning: 'warning', danger: 'caution', loss: 'caution', important: 'important' };
  for (const [tone, type] of Object.entries(tones)) {
    assert.equal(toMarkdown([{ type: 'callout', tone, content: [t('Hi.')] }], { flavor: 'gitlab' }), `> [!${type}]\n> Hi.\n`, tone);
  }
  const nested = { type: 'callout', tone: 'danger', content: [t('Hot.')], slots: { body: [para('More.')] } };
  assert.equal(toMarkdown([nested], { flavor: 'gitlab' }), '> [!caution]\n> Hot.\n>\n> More.\n');
});

test('fromMarkdown reads the callout, maths and expandable back; [[_TOC_]] stays words', () => {
  const read = fromMarkdown(toMarkdown(blocks, { flavor: 'gitlab' }));
  assert.equal(read[0].type, 'paragraph');
  assert.deepEqual(read.slice(1, 2), blocks.slice(1, 2));
  // The import reads the title on the marker line as the callout's first words.
  assert.deepEqual(read[2], { type: 'callout', tone: 'warning', content: [t('Mind the gap Check the tables.')] });
  assert.deepEqual(read.slice(3, 5), blocks.slice(3, 5));
  assert.deepEqual(read[5], blocks[5]);
  const open = { type: 'expandable', summary: 'Inner', open: true, blocks: [para('Deep.')] };
  const outer = { type: 'expandable', summary: 'Outer', blocks: [para('Shallow.'), open] };
  assert.deepEqual(fromMarkdown(toMarkdown([outer], { flavor: 'gitlab' })), [outer]);
});

test('a summary holding </details>, tags and quotes is escaped, and the doc reads back the same', () => {
  const summary = 'More </details><script>x</script> & "q"\n\nsplit';
  const doc = [{ type: 'expandable', summary, blocks: [para('After.')] }];
  const out = toMarkdown(doc, { flavor: 'gitlab' });
  assert.match(out, /^<details><summary>More &lt;\/details&gt;&lt;script&gt;x&lt;\/script&gt; &amp; &quot;q&quot; split<\/summary>\n/);
  assert.equal(out.match(/^<\/details>$/gm).length, 1);
  assert.deepEqual(fromMarkdown(out), [{ type: 'expandable', summary: 'More </details><script>x</script> & "q" split', blocks: [para('After.')] }]);
});

test("words GitLab would read as maths, a contents marker or a task box are written as typed", () => {
  const words = ['costs $5 and $x$', '$$x$$', '[[_TOC_]] and [TOC]', '[~] not a box', '$', '\\$ kept'];
  for (const value of words) {
    const out = toMarkdown([para(value)], { flavor: 'gitlab' });
    assert.doesNotMatch(out, /(^|[^\\])(\\\\)*(\$|\[)/, out);
    assert.deepEqual(fromMarkdown(out), [para(value)], out);
  }
  const titled = toMarkdown([{ type: 'callout', tone: 'info', title: '$x$ [[_TOC_]]', content: [t('Body.')] }], { flavor: 'gitlab' });
  assert.equal(titled, '> [!note] \\$x\\$ \\[\\[\\_TOC\\_\\]\\]\n> Body.\n');
});

test('flavor gitlab refuses callouts and round-trip mode', () => {
  for (const options of [{ flavor: 'gitlab', callouts: 'github' }, { flavor: 'gitlab', mode: 'round-trip' }, { flavor: 'gitlab', blockIds: 'all' }, { flavor: 'gitlab', hugoHighlight: true }]) {
    assert.throws(() => toMarkdown([], options), TypeError, JSON.stringify(options));
  }
});

test('a 2 MB hostile doc of callouts and expandables is written in under 1 s', () => {
  const big = [];
  for (let i = 0; i < 2000; i++) {
    big.push(
      { type: 'callout', tone: 'info', title: '$x$ </details>'.repeat(5), content: [t('$$ <summary> [[_TOC_]] '.repeat(30))] },
      { type: 'expandable', summary: '</details>'.repeat(20), blocks: [para('$a$ '.repeat(40))] },
    );
  }
  const doc = { blocks: big };
  assert.ok(JSON.stringify(doc).length > 2_000_000);
  const out = underBudget(1000, () => toMarkdown(doc, { flavor: 'gitlab' }));
  assert.equal(out.match(/^<\/details>$/gm).length, 2000);
});

test('render --flavor gitlab writes GitLab forms; another value names gitlab among the flavors', () => {
  const r = spawnSync(process.execPath, [bin, 'render', '--flavor', 'gitlab'], { input: JSON.stringify({ blocks }), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^\[\[_TOC_\]\]\n\n## Tides\n\n> \[!warning\] Mind the gap\n/);
  const bad = spawnSync(process.execPath, [bin, 'render', '--flavor', 'jekyll'], { input: '{"blocks":[]}', encoding: 'utf8' });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--flavor must be hugo, obsidian or gitlab/);
});
