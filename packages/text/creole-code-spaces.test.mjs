// toCreole writes inline code in {{{ }}} with its spaces and tabs as written: a run of spaces, a tab and
// the space at either end, which fromCreole reads back as written, so the code reads back the same.
// A line break in it is a space, as before, and code holding }}} is ##mono## as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCreole } from './creole-import.js';
import { toCreole } from './creole.js';

const codeOf = (value) => [{ type: 'paragraph', content: [{ type: 'text', value: 'run ' }, { type: 'text', value, marks: ['code'] }, { type: 'text', value: ' now' }] }];
const readCode = (creole) => {
  const out = fromCreole(creole);
  const blocks = (out.doc ?? out).blocks;
  return blocks[0].content.find((n) => n.type === 'code')?.value;
};

test('inline code keeps a run of spaces, a tab and the space at either end', () => {
  assert.equal(toCreole(codeOf('a  b')), 'run {{{a  b}}} now\n');
  assert.equal(toCreole(codeOf('a\tb')), 'run {{{a\tb}}} now\n');
  assert.equal(toCreole(codeOf(' lead')), 'run {{{ lead}}} now\n');
  assert.equal(toCreole(codeOf('trail ')), 'run {{{trail }}} now\n');
});

test('inline code with spaces in it reads back the same', () => {
  for (const value of ['a  b', 'x\t=\ty', ' lead', 'trail ', '  both  ', 'if (a)    b']) {
    assert.equal(readCode(toCreole(codeOf(value))), value, JSON.stringify(value));
  }
});

test('a line break in inline code is still a space, code of only spaces still a space, and code holding }}} still ##mono##', () => {
  assert.equal(toCreole(codeOf('a\nb')), 'run {{{a b}}} now\n');
  assert.equal(toCreole(codeOf('a\r\nb')), 'run {{{a b}}} now\n');
  assert.equal(toCreole(codeOf('   ')), 'run   now\n');
  assert.equal(readCode(toCreole(codeOf('x }}} y'))), 'x }}} y');
});

test('inline code holding a long run of spaces is written in linear time', () => {
  const value = `a${' '.repeat(100000)}b`;
  assert.equal(underBudget(1000, () => toCreole(codeOf(value))), `run {{{${value}}}} now\n`);
});
