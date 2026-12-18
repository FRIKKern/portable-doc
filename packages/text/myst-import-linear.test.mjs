// SPDX-License-Identifier: Apache-2.0
// The MyST pass (myst-import.js) reads a long line once. An option line's lazy value tried the trailing [ \t]*
// once per character, so `:class: a<spaces>b` rescanned the run from each space in it. A line holding U+2028
// (which . and $ do not pass) made the directive and fence patterns try each split of the run before it, and an
// option line cubed that. A directive's leading blank lines were each shifted off the body, moving the rest. Each
// was seconds on main; each case here is under 250 ms, with the output it always had.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { mystToMarkdown } from './myst-import.js';

const N = 60_000;
const S = ' '.repeat(N);
const LS = String.fromCharCode(0x2028);
const run = (md) => underBudget(250, () => mystToMarkdown(md));

test("a callout's option value with a long run of spaces in it is read in linear time", () => {
  assert.deepEqual(run(`\`\`\`{admonition} T\n:class: tip${S}b\nbody\n\`\`\``), {
    markdown: '!!! tip "T"\n    body\n',
    from: [1, 3, 4],
    notices: [],
  });
});

test("a code block's caption with a long run of spaces in it is read in linear time", () => {
  assert.deepEqual(run(`\`\`\`{code-block} py\n:caption: a.py${S}b\n\nx = 1\n\`\`\``), {
    markdown: '```py title="a.py b"\nx = 1\n```\n',
    from: [1, 4, 5, 5],
    notices: [],
  });
});

test('an option line of spaces ending in U+2028 is no option, read in linear time', () => {
  const line = `:a:${' '.repeat(3_000)}${LS}`;
  assert.deepEqual(run(`\`\`\`{note}\n${line}\n\`\`\``), {
    markdown: `!!! note\n    ${line}\n`,
    from: [1, 2, 3],
    notices: [],
  });
});

test('a long fence marker ending in U+2028 is no fence, read in linear time', () => {
  const line = `${'`'.repeat(N)}${LS}`;
  assert.deepEqual(run(`{ref}\`r\`\n${line}`), { markdown: `[r](#r)\n${line}`, from: [1, 2], notices: [] });
});

test("a directive's spaces before U+2028 make no directive, read in linear time", () => {
  const line = `\`\`\`{code}${S}${LS}`;
  assert.deepEqual(run(`{ref}\`r\`\n${line}`), { markdown: `[r](#r)\n${line}`, from: [1, 2], notices: [] });
});

test("a directive's many leading blank lines are dropped in linear time", () => {
  const blanks = 150_000;
  assert.deepEqual(run(`\`\`\`{code}${'\n'.repeat(blanks)}x\n\n\`\`\``), {
    markdown: '```\nx\n```\n',
    from: [1, blanks + 1, blanks + 3, blanks + 3],
    notices: [],
  });
});

test('directive, fence and option lines read as they always did, U+2028 and U+2029 included', () => {
  const cases = [
    ['```{code-block}  py \n:caption:   a.py \t\n:alt:\nx\n```', '```py title="a.py"\nx\n```\n'],
    ['```{admonition}\tT\n:class:\t\nb\n```', '!!! note "T"\n    b\n'],
    [`\`\`\`{admonition} T\n:class: tip ${LS}\nb\n\`\`\``, `!!! note "T"\n    :class: tip ${LS}\n    b\n`],
    [`{ref}\`r\`\n\`\`\`\`${String.fromCharCode(0x2029)}`, `[r](#r)\n\`\`\`\`${String.fromCharCode(0x2029)}`],
    ['{ref}`r`\n````js `x`', '[r](#r)\n````js `x`'],
    ['{ref}`r`\n```js\n{ref}`r`\n```', '[r](#r)\n```js\n{ref}`r`\n```'],
  ];
  for (const [md, markdown] of cases) assert.equal(mystToMarkdown(md).markdown, markdown, JSON.stringify(md));
});
