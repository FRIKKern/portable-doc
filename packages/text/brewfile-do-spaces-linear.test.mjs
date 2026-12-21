// A Brewfile line with a long run of spaces after a do reads in linear time (brewfile-import.js): OPENS had a
// \s* on each side of the optional |args|, so where no line end followed the run it was split every way.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { OPENS, fromBrewfile } from './brewfile-import.js';
import { fromGemfile } from './gemfile-import.js';

const N = 60_000;
const RUN = ' '.repeat(N);

// The pattern OPENS was before.
const OLD = /^\s*(?:if|unless|case|while|until|begin|def|class|module|for)\b|\bdo\s*(?:\|[^|]*\|)?\s*$/;

test('a do followed by a long run of spaces and more words tests in linear time', () => {
  assert.equal(underBudget(250, () => OPENS.test(`do${RUN}x`)), false);
  assert.equal(underBudget(250, () => OPENS.test(`brew "a" do |b|${RUN}x`)), false);
  assert.equal(underBudget(250, () => OPENS.test(`\t${RUN}do${RUN}\t`)), true);
});

test('a Brewfile and a Gemfile holding that line import in linear time', () => {
  const brew = underBudget(500, () => fromBrewfile(`brew "a"\nbrew "b" do${RUN}x\nbrew "c"\n`));
  assert.ok(brew.doc.blocks.length > 0);
  const gem = underBudget(500, () => fromGemfile(`gem "a"\ngem "b" do${RUN}x\ngem "c"\n`));
  assert.ok(gem.doc.blocks.length > 0);
});

test('OPENS matches every line the pattern before it matched, and no other', () => {
  const heads = ['', ' ', '\t', 'brew "a" ', 'x.each ', 'undo ', 'if ', 'end ', 'for'];
  const tails = ['do', 'do ', 'do\t \t', 'do |a|', 'do |a| ', 'do|a, b|  ', 'do |a', 'do | |', 'do || ', 'do |a| x', 'do x', 'do  |a|  |b|', 'doc', 'do ', 'do |a| ', ''];
  for (const h of heads) for (const t of tails) for (const end of ['', ' ', ' x', '|']) {
    const line = h + t + end;
    assert.equal(OPENS.test(line), OLD.test(line), JSON.stringify(line));
  }
});
