// SPDX-License-Identifier: Apache-2.0
// MyST writes code with a filename as a code-block directive, its source without trailing line breaks. That
// trim was `/\n+$/`, which retried from each break of a run that does not end the source, so a long run of
// blank lines inside the code was a square: seconds on main. Each case here is under 250 ms, with the output it
// always had.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMarkdown } from './index.js';

const N = 60_000;
const BREAKS = '\n'.repeat(N);
const myst = (value) => toMarkdown([{ type: 'code', value, lang: 'py', filename: 'a.py' }], { flavor: 'myst' });
const run = (value) => underBudget(250, () => myst(value));

test('a code-block with a long run of blank lines inside it is written in linear time', () => {
  assert.equal(run(`a${BREAKS}b`), `\`\`\`{code-block} py\n:caption: a.py\n\na${BREAKS}b\n\`\`\`\n`);
});

test('a code-block with a long run of blank lines inside and at its end is written in linear time', () => {
  assert.equal(run(`a${BREAKS}b${BREAKS}`), `\`\`\`{code-block} py\n:caption: a.py\n\na${BREAKS}b\n\`\`\`\n`);
});

test("a code-block's trailing line breaks go and the rest stays, as the old trim gave it", () => {
  for (const value of ['a', 'a\n', 'a\n\n\n', 'a\n\nb', 'x\n\ny\n\n', 'a\r\n', 'a\n \n', '\na']) {
    const source = value.replace(/\n+$/, '');
    assert.equal(myst(value), `\`\`\`{code-block} py\n:caption: a.py\n\n${source}\n\`\`\`\n`, JSON.stringify(value));
  }
});
