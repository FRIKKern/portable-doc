// turboRoot reads the comments before a turbo.json's `{` in one pass. Its old pattern let each block comment
// close at any later `*` `/`, so a run of comments with no `{` after them tried every way to split them:
// twice the time for each comment more, past a second at 28 and without end at the 16 kB it reads.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { turboRoot } from './turbo-import.js';

const TASKS = '{"tasks": {"build": {"outputs": []}}}';

test('a run of block comments with no { after it is turned down in time linear in its length', () => {
  assert.equal(underBudget(25, () => turboRoot(`${'/**/'.repeat(28)}x`)), false);
  for (const unit of ['/**/', '/* */', '/**/ //\n', '/*/*']) {
    const text = `${unit.repeat(16_384 / unit.length)}x`;
    assert.equal(underBudget(25, () => turboRoot(text)), false, unit);
    assert.notEqual(underBudget(25, () => formatOf('a.json', text))?.id, 'turbo', unit);
  }
});

test('comments before the { are read as before: a block comment may close at any later */', () => {
  const TAKEN = [
    `/**/${TASKS}`,
    `﻿ // one\n/* two */ ${TASKS}`,
    `${'/**/'.repeat(3000)}${TASKS}`,
    // The first */ is followed by x, but the comment may run on to the second.
    `/* a */ x */ ${TASKS}`,
    `/* a */ // b */ ${TASKS}`,
  ];
  for (const text of TAKEN) assert.equal(turboRoot(text), true, text);
  const NOT = [`/*/${TASKS}`, `// no line end ${TASKS}`, `/* never closed ${TASKS}`, `x ${TASKS}`, `/* a */ x ${TASKS}`];
  for (const text of NOT) assert.equal(turboRoot(text), false, text);
});
