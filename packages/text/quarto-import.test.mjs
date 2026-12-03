// SPDX-License-Identifier: Apache-2.0
// readQuarto reads a Quarto .qmd (quarto-import.js): front matter meta, ```{python} cells as code blocks
// with their #| label and caption (never run), callout divs and @ cross-references as #links, and every
// line is charged to the import's one work meter, so a hostile document stays cheap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { QUARTO_CELL_HIDDEN, readQuarto } from './index.js';
import { IMPORT_WORK } from './import-work.js';

const t = (value) => ({ type: 'text', value });
const links = (value) => (Array.isArray(value) ? value.flatMap(links) : value && typeof value === 'object' ? (value.type === 'link' ? [value] : Object.values(value).flatMap(links)) : []);

const REPORT = [
  '---', //                                   1
  'title: Sales report',
  'author: Ada Lovelace',
  'date: 2026-12-01',
  'lang: en',
  'format:',
  '  html:',
  '    toc: true',
  '---',
  '', //                                     10
  '## Introduction {#sec-intro}',
  '',
  'See @fig-plot and `@sec-intro` in @sec-intro.',
  '',
  '```{python}',
  '#| label: fig-plot',
  '#| fig-cap: A plot',
  '#| echo: false',
  'import os',
  'os.remove("everything")', //               20
  '```',
  '',
  '::: {.callout-warning}',
  'Mind the gap.',
  ':::',
].join('\n');

test('a .qmd imports with title and author, a captioned python cell with its label, a warning callout and two #links', () => {
  const { doc, notices } = importText('report.qmd', REPORT);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Sales report');
  assert.equal(doc.meta.author, 'Ada Lovelace');
  assert.equal(doc.meta.date, '2026-12-01');
  assert.equal(doc.meta.lang, 'en');
  assert.equal(doc.meta.format, undefined);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'figure', 'callout']);
  const [heading, para, figure, callout] = doc.blocks;
  assert.equal(heading.id, 'sec-intro');
  assert.deepEqual(para.content, [
    t('See '),
    { type: 'link', href: '#fig-plot', children: [t('@fig-plot')] },
    t(' and '),
    { type: 'code', value: '@sec-intro' },
    t(' in '),
    { type: 'link', href: '#sec-intro', children: [t('@sec-intro')] },
    t('.'),
  ]);
  assert.equal(links(doc.blocks).length, 2);
  // The cell is code, never run: its source is kept as written, its #| lines taken off.
  assert.deepEqual(figure, { type: 'figure', id: 'fig-plot', caption: 'A plot', child: { type: 'code', value: 'import os\nos.remove("everything")', lang: 'python' } });
  assert.equal(callout.tone, 'warning');
  assert.deepEqual(notices.filter((n) => n.code === QUARTO_CELL_HIDDEN), [{ code: QUARTO_CELL_HIDDEN, path: '/blocks', line: 15, lines: 4, label: 'fig-plot' }]);
});

test('a cell with a label and no caption is a code block with that id; a plain fence and an R cell with no options stay as they are', () => {
  const qmd = ['```{r}', 'x <- 1', '```', '', '```{python}', '#| label: setup', 'print(1)', '```', '', '```python', '#| not a cell', '```'].join('\n');
  const { blocks, notices } = readQuarto(qmd);
  assert.deepEqual(blocks, [
    { type: 'code', value: 'x <- 1', lang: 'r' },
    { type: 'code', value: 'print(1)', lang: 'python', id: 'setup' },
    { type: 'code', value: '#| not a cell', lang: 'python' },
  ]);
  assert.deepEqual(notices, []);
});

test('50,000 #| lines are cut by the meter under 1 s of CPU, the rest kept as text with the budget notice', () => {
  const hostile = `\`\`\`{python}\n${'#| label: fig-x\n'.repeat(50_000)}x = 1\n\`\`\`\n`;
  const read = underBudget(1000, () => readQuarto(hostile, { budget: 100_000 }));
  assert.ok(validate({ blocks: read.blocks }).ok);
  assert.ok(read.notices.some((n) => n.code === IMPORT_WORK.notice && n.rule === 'budget'));
  const whole = underBudget(1000, () => readQuarto(hostile));
  assert.ok(validate({ blocks: whole.blocks }).ok);
  const refs = underBudget(1000, () => readQuarto(`${'@fig-a `'.repeat(50_000)}\n`));
  assert.ok(validate({ blocks: refs.blocks }).ok);
});
