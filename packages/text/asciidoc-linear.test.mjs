// SPDX-License-Identifier: Apache-2.0
// toAsciiDoc reads a long run once. A code block or diagram lost its trailing newlines to /\n+$/, every line lost its
// end space to [ \t\r\v\f\0]+$ before the directive test, whose ifdef:: target could take a [ too, and the doc's
// words asked <<(?=[^\n]*>>), [[ and (( the same way, and each macro name \S*?\[: each rescanned a run from every
// character in it, a square that took seconds on 50,000 characters (200,000 for the macros). Each case here is that
// run, under 250 ms, with the AsciiDoc it always wrote.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toAsciiDoc } from './asciidoc.js';

const N = 50_000;
const spaces = ' '.repeat(N);
const newlines = '\n'.repeat(N);
const code = (value) => ({ blocks: [{ type: 'code', value }] });
const words = (value) => ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value }] }] });
const write = (doc) => underBudget(250, () => toAsciiDoc(doc));

test('a code block or diagram drops only its trailing newlines, after a long run of newlines inside it', () => {
  assert.equal(write(code(`${newlines}x`)), `----\n${newlines}x\n----\n`);
  assert.equal(write(code(`x${newlines}`)), '----\nx\n----\n');
  assert.equal(write({ blocks: [{ type: 'diagram', source: `${newlines}x` }] }), `[mermaid]\n....\n${newlines}x\n....\n`);
  assert.equal(write({ blocks: [{ type: 'diagram', source: `x${newlines}` }] }), '[mermaid]\n....\nx\n....\n');
});

test('a code line with a long space run is read once for a directive, and one ending in spaces is still escaped', () => {
  assert.equal(write(code(`a${spaces}b`)), `----\na${spaces}b\n----\n`);
  assert.equal(write(code(`a${' \t\r\v\f\0'.repeat(N / 5)}b`)), `----\na${' \t\r\v\f\0'.repeat(N / 5)}b\n----\n`);
  assert.equal(write(code(`ifdef::x[]${spaces}`)), `----\n\\ifdef::x[]${spaces}\n----\n`);
});

test('an ifdef:: line with a long run of [ is a directive only when it ends in ]', () => {
  const run = '['.repeat(N);
  assert.equal(write(code(`ifdef::${run}`)), `----\nifdef::${run}\n----\n`);
  assert.equal(write(code(`ifdef::${run}]`)), `----\n\\ifdef::${run}]\n----\n`);
  assert.equal(toAsciiDoc(code('ifdef::a b[x]\nendif::a[c] ')), '----\nifdef::a b[x]\n\\endif::a[c] \n----\n');
});

test('a long run of << [[ or (( is escaped only where its close comes after it on the line', () => {
  for (const [open, close] of [['<', '>'], ['[', ']'], ['(', ')']]) {
    const run = open.repeat(N);
    assert.equal(write(words(run)), `${run}\n`);
    assert.equal(write(words(run + close + close)), `${`\\${open}${open}`.repeat(N / 2)}${close}${close}\n`);
  }
  assert.equal(toAsciiDoc(words('<<a\nb>> <<c>>')), '<<a +\nb>> \\<<c>>\n');
});

test('a long chain of macro names is escaped only when a [ comes before the next space', () => {
  // Each name's lookahead was short work a character, so this run is longer: N names, the first at the start.
  const chain = 'irc:'.repeat(N);
  assert.equal(write(words(chain)), `${chain}\n`);
  assert.equal(write(words(`${chain}[`)), `${'\\irc:'.repeat(N)}[\n`);
  assert.equal(write(words(`a.${chain}[`)), `a.${'\\irc:'.repeat(N)}[\n`);
  // A name after a letter is no macro, an astral one (U+1D400) too; after a symbol (U+1F600) it is.
  assert.equal(toAsciiDoc(words('link:x link:y[z] \u{1D400}link:q[] \u{1F600}https:r[]')), 'link:x \\link:y[z] \u{1D400}link:q[] \u{1F600}\\https:r[]\n');
});
