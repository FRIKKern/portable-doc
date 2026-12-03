// Quarto (.qmd) imports (quarto-import.js): front matter as title and meta, a ```{python} cell as a
// code block with its #| label as id and #| fig-cap as a figure's caption, never run, a callout div,
// @sec-x and @fig-x as #links; 50,000 #| lines are cut by the import's one work meter.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { QUARTO_ECHO_FALSE, QUARTO_FRONT_MATTER_DROPPED, readQuarto } from './index.js';

const QMD = [
  '---',
  'title: "Sales report"',
  'author: Ada Lovelace',
  'date: 2026-12-01',
  'lang: norsk',
  'format:',
  '  html:',
  '    code-fold: true',
  'jupyter: python3',
  '---',
  '',
  '## Introduction {#sec-intro}',
  '',
  'See @fig-plot and @sec-intro.',
  '',
  '```{python}',
  '#| label: fig-plot',
  '#| fig-cap: A plot',
  'import os',
  'os.system("touch ran")',
  '```',
  '',
  '::: {.callout-warning}',
  'Mind the data.',
  ':::',
  '',
  '```{r setup, include=FALSE}',
  '#| echo: false',
  'x <- 1',
  '```',
].join('\n');

const find = (v, pred) => {
  if (!v || typeof v !== 'object') return undefined;
  if (pred(v)) return v;
  for (const x of Object.values(v)) {
    const hit = find(x, pred);
    if (hit) return hit;
  }
  return undefined;
};

test('a .qmd with front matter, a python cell with #| label and fig-cap, a warning div, a {#sec-intro} heading and @ references imports with title, author, a captioned python block, a warning callout and two #links', () => {
  const { doc, notices } = importText('report.qmd', QMD);
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.title, 'Sales report');
  assert.equal(doc.meta.author, 'Ada Lovelace');
  assert.equal(doc.meta.date, '2026-12-01');
  assert.equal(doc.meta.lang, 'nb');
  assert.equal(doc.meta.format, undefined);
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, id: 'sec-intro', content: [{ type: 'text', value: 'Introduction' }] });
  const hrefs = [];
  find(doc.blocks[1], (n) => (n.type === 'link' && hrefs.push(n.href), false));
  assert.deepEqual(hrefs, ['#fig-plot', '#sec-intro']);
  assert.deepEqual(doc.blocks[2], {
    type: 'figure',
    id: 'fig-plot',
    caption: 'A plot',
    child: { type: 'code', value: 'import os\nos.system("touch ran")', lang: 'python' },
  });
  assert.equal(doc.blocks[3].type, 'callout');
  assert.equal(doc.blocks[3].tone, 'warning');
  assert.deepEqual(doc.blocks[4], { type: 'code', value: 'x <- 1', lang: 'r' });
  assert.ok(!JSON.stringify(doc).includes('#|'), 'no #| line is left in the code');
  assert.ok(!JSON.stringify(doc).includes('\uE000'), 'no cell mark is left in the doc');
  assert.deepEqual(notices.find((n) => n.code === QUARTO_FRONT_MATTER_DROPPED), { code: QUARTO_FRONT_MATTER_DROPPED, path: '/blocks', line: 1, lines: 10, keys: ['format'] });
  assert.deepEqual(notices.find((n) => n.code === QUARTO_ECHO_FALSE), { code: QUARTO_ECHO_FALSE, path: '/blocks/4', line: 27, lines: 2 });
});

test("an author list of - name: items is a list of the names; a label an earlier heading has stays off the cell; @refs in inline code and fences stay", () => {
  const qmd = ['---', 'title: T', 'author:', '  - name: Ada', '    affiliation: Lab', '  - name: Bo', '---', '', '# Plot {#fig-a}', '', '`@fig-a`', '', '```{python}', '#| label: fig-a', '1', '```', '', '```', '@fig-a', '```'].join('\n');
  const { doc } = importText('x.qmd', qmd);
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc.meta.author, ['Ada', 'Bo']);
  assert.deepEqual(doc.blocks.slice(1), [
    { type: 'paragraph', content: [{ type: 'code', value: '@fig-a' }] },
    { type: 'code', value: '1', lang: 'python' },
    { type: 'code', value: '@fig-a' },
  ]);
});

test('50,000 #| lines in one cell are cut by the work meter within 1 s: the rest is plain text with the budget notice', () => {
  const qmd = ['```{python}', ...Array.from({ length: 50_000 }, (_, i) => `#| opt-${i}: value`), 'print(1)', '```'].join('\n');
  const { blocks, notices } = underBudget(1000, () => readQuarto(qmd, { budget: 200_000 }));
  assert.deepEqual(validate({ blocks }), { ok: true });
  const budget = notices.filter((n) => n.code === 'import_work_spent');
  assert.equal(budget.length, 1);
  assert.ok(budget[0].lines >= 50_000, `cut ${budget[0].lines} lines`);
  assert.ok(!blocks.some((b) => b.type === 'code'), 'no option line read as code');
});
