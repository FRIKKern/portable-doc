// toMarkdown with flavor: 'myst': an inline equation's TeX holding a long run of spaces with no line break
// is written as its {math} role in linear time. Each white-space run holding a break is still one space,
// and a run with none is kept as written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMarkdown } from './index.js';

const myst = (blocks) => toMarkdown({ blocks }, { flavor: 'myst' });

test('an inline equation: each white-space run with a line break becomes one space, others stay', () => {
  assert.equal(myst([{ type: 'equation', tex: 'a \n  b\n\nc   d\t \te' }]), '{math}`a b c   d\t \te`\n');
  assert.equal(myst([{ type: 'equation', tex: 'x\r\n y' }]), '{math}`x y`\n');
  // A display equation keeps its lines.
  assert.equal(myst([{ type: 'equation', tex: 'a\n  b', display: true }]), '```{math}\na\n  b\n```\n');
});

test('an inline equation of 150,000 spaces between two letters is written in linear time', () => {
  const tex = `a${' '.repeat(150_000)}b`;
  const md = underBudget(1000, () => myst([{ type: 'equation', tex }]));
  assert.equal(md, `{math}\`${tex}\`\n`);
});

test('an inline equation of 75,000 space-and-tab pairs, then a line break, is one space there', () => {
  const tex = `a${' \t'.repeat(75_000)}\nb`;
  const md = underBudget(1000, () => myst([{ type: 'equation', tex }]));
  assert.equal(md, '{math}`a b`\n');
});
