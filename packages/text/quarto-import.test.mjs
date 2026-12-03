// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { QUARTO_ECHO_FALSE, QUARTO_OPTIONS_DROPPED, fromQuarto } from './index.js';

const REPORT = `---
title: "Sales report"
author:
  - name: Ada Field
    affiliations:
      - name: Data Lab
  - Bo Lin
date: 30 November 2026
lang: Norwegian
format: html
jupyter: python3
---

## Introduction {#sec-intro}

See @fig-plot for the trend and @sec-intro for why, not \`@sec-intro\` in code, nor ops@sec-x.org.

\`\`\`{python}
#| label: fig-plot
#| fig-cap: "A plot"
#| echo: false
import os
os.system("touch ran")
\`\`\`

::: {.callout-warning}
Numbers are early.
:::

\`\`\`python
#| label: not-a-cell
x = 1
\`\`\`
`;

test('a .qmd imports its front matter, cells as code, callout divs and @ references as #links', () => {
  const { doc, notices } = importText('report.qmd', REPORT);
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.title, 'Sales report');
  assert.deepEqual(doc.meta, { author: ['Ada Field', 'Bo Lin'], date: '2026-11-30', lang: 'nb' });
  const [heading, para, cell, callout, plain] = doc.blocks;
  assert.equal(heading.id, 'sec-intro');
  // The cell is code, its #| lines off its source and never run: its text stays as written.
  assert.deepEqual(cell, { type: 'code', value: 'import os\nos.system("touch ran")', lang: 'python', id: 'fig-plot', caption: 'A plot' });
  assert.equal(callout.type, 'callout');
  assert.equal(callout.tone, 'warning');
  // A plain fence is no cell: its #| line is code.
  assert.deepEqual(plain, { type: 'code', value: '#| label: not-a-cell\nx = 1', lang: 'python' });
  // The address is no reference: it stays the mail link Markdown makes of it.
  const links = para.content.filter((n) => n.type === 'link');
  assert.deepEqual(links.map((l) => [l.href, l.children[0].value]), [['#fig-plot', 'A plot'], ['#sec-intro', 'Introduction'], ['mailto:ops@sec-x.org', 'ops@sec-x.org']]);
  assert.ok(para.content.some((n) => n.type === 'code' && n.value === '@sec-intro'));
  assert.deepEqual(notices.map((n) => n.code), [QUARTO_OPTIONS_DROPPED, QUARTO_ECHO_FALSE]);
  assert.deepEqual(notices[0].keys, ['format', 'jupyter']);
  assert.equal(notices[1].path, '/blocks/2');
  assert.equal(notices[1].line, 18);
});

test('a label another block already has stays off the cell, and an unknown reference stays as written', () => {
  const { doc } = fromQuarto('## Plot {#fig-a}\n\nSee @fig-b.\n\n```{r}\n#| label: fig-a\nplot(x)\n```\n');
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.blocks[0].id, 'fig-a');
  assert.deepEqual(doc.blocks[2], { type: 'code', value: 'plot(x)', lang: 'r' });
  assert.deepEqual(doc.blocks[1].content, [{ type: 'text', value: 'See @fig-b.' }]);
});

test('50,000 #| lines are cut by the meter, as plain text with the budget notice, under 1 s', () => {
  const hostile = `\`\`\`{python}\n${'#| label: x\n'.repeat(50_000)}print(1)\n\`\`\`\n`;
  const { doc, notices } = underBudget(1000, () => fromQuarto(hostile, { budget: 200_000 }));
  assert.deepEqual(validate(doc), { ok: true });
  assert.ok(notices.some((n) => n.code === 'import_work_spent' && n.rule === 'budget'));
  // Under the default budget the same cell reads whole: one code block, its options off it.
  const whole = underBudget(1000, () => fromQuarto(hostile));
  assert.deepEqual(whole.doc.blocks, [{ type: 'code', value: 'print(1)', lang: 'python', id: 'x' }]);
});
