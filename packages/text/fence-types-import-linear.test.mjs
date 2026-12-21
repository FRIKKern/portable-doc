// A shell session's command with a long run of blank lines under it is cut from its trailing
// newlines in linear time (fence-types-import.js): a /\n+$/ retried at every newline of the run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fenceTypeBlock, sessionParts } from './fence-types-import.js';

const N = 80_000;
const RUN = '\n'.repeat(N);

// What sessionParts wrote before: each part's lines joined, its trailing newlines cut by a regex.
const old = (source) => {
  const promptOf = (line) => (/^\$( |$)/.test(line) ? '$' : /^>( |$)/.test(line) ? '>' : '');
  const lines = source.split('\n');
  const prompt = lines.map(promptOf).find(Boolean);
  if (!prompt) return null;
  const parts = [];
  for (const line of lines) {
    if (promptOf(line) === prompt || !parts.length) parts.push([line]);
    else parts[parts.length - 1].push(line);
  }
  return parts.map((p) => p.join('\n').replace(/\n+$/, '')).filter((p) => p.trim() !== '');
};

test('a command with a long run of blank lines before its output splits in linear time', () => {
  assert.deepEqual(underBudget(250, () => sessionParts(`$ a\n${RUN}x`)), [`$ a\n${RUN}x`]);
  assert.deepEqual(underBudget(250, () => sessionParts(`$ a\n${RUN}x\n\n$ b${RUN}`)), [`$ a\n${RUN}x`, '$ b']);
  assert.deepEqual(underBudget(250, () => sessionParts(`${RUN}x\n$ a`)), [`${RUN}x`, '$ a']);
});

test('a console fence holding that run reads as a terminal in linear time', () => {
  const source = `$ a\n${RUN}x\n$ b`;
  const terminal = {
    type: 'terminal',
    children: [
      { type: 'code', value: `$ a\n${RUN}x`, lang: 'console' },
      { type: 'code', value: '$ b', lang: 'console' },
    ],
  };
  assert.deepEqual(underBudget(250, () => fenceTypeBlock(source, 'console', undefined, true)), terminal);
});

test('sessionParts cuts the same trailing newlines /\\n+$/ cut, \\r and blank parts included', () => {
  const cases = [
    '$ a\nout\n\n\n$ b\n',
    '$ a\r\n\r\n$ b\r\n',
    '$ a\n\r\n\n',
    '\n\n$ a\n\n',
    '> dir\n\n> cd\n \n',
    '$ a\n\n\n',
    '$\n\n$ \n',
    'out\n\n$ a\n\t\n\n',
    'no prompt\n\n',
    '',
  ];
  for (const source of cases) assert.deepEqual(sessionParts(source), old(source), JSON.stringify(source));
});
