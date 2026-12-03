// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { QUARTO_CELL_HIDDEN, QUARTO_KEYS_DROPPED, QUARTO_OPTIONS_DROPPED, fromQuarto } from './index.js';

const REPORT = `---
title: "Field report"
author:
  - name: Ada Example
    affiliation: Example Lab
date: 2026-12-01
lang: Norwegian
format:
  html:
    toc: true
---

## Introduction {#sec-intro}

See @sec-intro and @fig-plot, not \`@fig-plot\` and not x@fig-x.

\`\`\`{python}
#| label: fig-plot
#| fig-cap: A plot
#| echo: false
#| warning: false
import os
os.remove("never-run.txt")
\`\`\`

::: {.callout-warning}
Mind the data.
:::
`;

// Every link in `value`, as its href.
function hrefs(value, out = []) {
  if (Array.isArray(value)) for (const v of value) hrefs(v, out);
  else if (value && typeof value === 'object') {
    if (value.type === 'link') out.push(value.href);
    for (const v of Object.values(value)) hrefs(v, out);
  }
  return out;
}

test('a .qmd imports its front matter, a cell as a captioned code figure, a callout and two #links', () => {
  const { doc, notices } = fromQuarto(REPORT);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.equal(doc.title, 'Field report');
  assert.deepEqual(doc.meta, { author: 'Ada Example', date: '2026-12-01', lang: 'nb' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'figure', 'callout']);
  assert.equal(doc.blocks[0].id, 'sec-intro');
  // The cell is code, its #| lines off it, never run and with no output made up.
  assert.deepEqual(doc.blocks[2], { type: 'figure', id: 'fig-plot', caption: 'A plot', child: { type: 'code', lang: 'python', value: 'import os\nos.remove("never-run.txt")' } });
  assert.equal(doc.blocks[3].tone, 'warning');
  assert.deepEqual(hrefs(doc.blocks), ['#sec-intro', '#fig-plot']);
  // Inline code and an address-like word keep their @ as written.
  assert.ok(doc.blocks[1].content.some((c) => c.type === 'code' && c.value === '@fig-plot'));
  assert.ok(JSON.stringify(doc.blocks[1]).includes('x@fig-x.'));
  assert.deepEqual(
    notices.map((n) => [n.code, n.line, n.keys ?? n.options]),
    [
      [QUARTO_KEYS_DROPPED, 1, ['format']],
      [QUARTO_CELL_HIDDEN, 17, undefined],
      [QUARTO_OPTIONS_DROPPED, 17, ['warning']],
    ],
  );
  assert.equal(notices[1].path, '/blocks/2');
});

test('import report.qmd reads it as fromQuarto does', () => {
  const read = importText('report.qmd', REPORT);
  assert.equal(read.doc.title, 'Field report');
  assert.equal(read.doc.blocks[2].id, 'fig-plot');
});

test('an uncaptioned cell keeps its label as its code block id; a plain fence and a used label are left alone', () => {
  const qmd = '# Data {#tbl-sum}\n\n```{r}\n#| label: tbl-sum\nsummary(x)\n```\n\n```{r echo=FALSE}\n#| label: lst-one\n1 + 1\n```\n\n```python\n#| label: not-a-cell\n```\n';
  const { doc } = fromQuarto(qmd);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(doc.blocks.slice(1), [
    { type: 'code', lang: 'r', value: 'summary(x)' },
    { type: 'code', lang: 'r', id: 'lst-one', value: '1 + 1' },
    { type: 'code', lang: 'python', value: '#| label: not-a-cell' },
  ]);
});

test('50,000 #| lines are cut by the meter under 1 s, every line kept as text', () => {
  const qmd = `# Big\n\n\`\`\`{python}\n${'#| key: value\n'.repeat(50_000)}print(1)\n\`\`\`\n`;
  const { doc, notices } = underBudget(1000, () => fromQuarto(qmd, { budget: 100_000 }));
  assert.ok(validate(doc).ok);
  assert.ok(notices.some((n) => n.code === 'import_work_spent'), notices.map((n) => n.code).join());
  assert.ok(JSON.stringify(doc).includes('print(1)'));
});
