// toJira dropped a code block's last line ends with /\n+$/, which started again at each line end of
// a run that stops before the code does: a code, a code tab or a diff of 100,000 blank lines and then
// a word took seconds. They are now dropped by one walk back from the end, the output the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toJira } from './jira.js';

test('a code block keeps its blank lines inside and drops only the line ends at its end', () => {
  assert.equal(toJira([{ type: 'code', lang: 'js', value: 'a\n\n\nb\n\n\n' }]), '{code:javascript}\na\n\n\nb\n{code}\n');
  assert.equal(toJira([{ type: 'code', value: '\n\nx' }]), '{noformat}\n\n\nx\n{noformat}\n');
  assert.equal(toJira([{ type: 'code', value: 'x\r\n' }]), '{noformat}\nx\r\n{noformat}\n');
  // A source of line ends alone is no code.
  assert.equal(toJira([{ type: 'code', value: '\n\n\n' }, { type: 'paragraph', content: [{ type: 'text', value: 'p' }] }]), 'p\n');
});

test('a code block, a code tab or a diff of a long run of line ends and then a word is written in linear time', () => {
  const N = 100_000;
  const v = `${'\n'.repeat(N)}x`;
  for (const block of [{ type: 'code', lang: 'js', value: v }, { type: 'code', value: v }, { type: 'code-tabs', tabs: [{ label: 'a', value: v }] }, { type: 'diff', diff: v }]) {
    const out = underBudget(1000, () => toJira([block]));
    assert.ok(out.includes(`\n${'\n'.repeat(N)}x\n{`), block.type);
  }
});
