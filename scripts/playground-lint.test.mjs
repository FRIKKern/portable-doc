// The playground's Lint tab: lintOf lists a doc's problems as `portable-doc lint` does, with the
// same rules from lint-core.js, each with the JSON pointer of its block in the doc as written,
// so a click selects that block in the editor through rangeOfPointer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { lint } from '../packages/cli/commands/lint.js';
import { lintOf } from './playground/lint.js';
import { rangeOfPointer } from './playground/parse.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));
const words = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const blocks = [
  { type: 'h2', children: [words('Tides')] },
  { type: 'h4', children: [words('Charts')] },
  { type: 'image', src: 'https://example.com/tide.png' },
  { type: 'paragraph', children: [words('https://example.com/tides', [{ type: 'link', href: 'https://example.com/tides' }])] },
];

test('lintOf names each rule at the path of its block', () => {
  const doc = { blocks };
  const problems = lintOf(doc);
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), [['heading-jump', '/blocks/1'], ['image-alt', '/blocks/2'], ['bare-url', '/blocks/3']]);
  assert.match(problems[0].message, /make it h3/);
  const text = JSON.stringify(doc, null, 2);
  for (const p of problems) assert.ok(rangeOfPointer(text, p.path), `${p.path} selects a block in the JSON`);
});

test('lintOf points into a bare blocks array, and lists nothing for what is not a doc', () => {
  assert.deepEqual(lintOf(blocks).map((p) => p.path), ['/1', '/2', '/3']);
  assert.deepEqual(lintOf('not a doc'), []);
});

test('lintOf lists for the starter doc what portable-doc lint lists', () => {
  assert.deepEqual(lintOf(starter), lint(starter.blocks));
});
