// The playground's Lint tab: lintOf lists what `portable-doc lint` finds, with the same rules and
// fixes, each with the JSON pointer of its block, so a click selects it through rangeOfPointer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { lint } from '../packages/cli/commands/lint.js';
import { lintOf } from './playground/lint.js';
import { rangeOfPointer } from './playground/parse.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));
const site = 'https://a.example';
const blocks = [
  { type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] },
  { type: 'heading', level: 4, content: [{ type: 'text', value: 'Spring tides' }] },
  { type: 'image', src: '/img/harbour.jpg' },
  { type: 'paragraph', content: [{ type: 'link', href: site, children: [{ type: 'text', value: site }] }] },
];

test('lintOf gives a heading jump, an image without alt and a link whose words are its address, at their paths', () => {
  const found = lintOf({ blocks });
  assert.deepEqual(found.list.map((p) => [p.rule, p.path]), [['heading-jump', '/blocks/1'], ['image-alt', '/blocks/2'], ['bare-url', '/blocks/3']]);
  assert.deepEqual(found.list, lint(blocks), 'the same problems and fixes as portable-doc lint');
  assert.equal(found.list[0].message, 'h2 is followed by h4; make it h3');
  assert.equal(found.more, 0);
  const text = JSON.stringify({ blocks }, null, 2);
  for (const p of found.list) {
    const range = rangeOfPointer(text, p.path);
    assert.ok(range, p.path);
    const index = Number(p.path.split('/').at(-1));
    assert.deepEqual(JSON.parse(text.slice(range.start, range.end)), blocks[index], `${p.path} selects its block`);
  }
});

test('a bare blocks array gives /N paths', () => {
  assert.deepEqual(lintOf(blocks).list.map((p) => p.path), ['/1', '/2', '/3']);
});

test('lintOf(starter) lists what lint() of the CLI lists', () => {
  assert.deepEqual(lintOf(starter).list, lint(starter.blocks));
});

test('lintOf caps the list and counts the rest; a doc it cannot read lists nothing', () => {
  const empty = Array.from({ length: 3 }, () => ({ type: 'paragraph', content: [] }));
  const capped = lintOf({ blocks: empty }, 2);
  assert.deepEqual(capped.list.map((p) => [p.rule, p.path]), [['empty-paragraph', '/blocks/0'], ['empty-paragraph', '/blocks/1']]);
  assert.equal(capped.more, 1);
  for (const odd of [undefined, null, 'not a doc', { blocks: 'x' }]) assert.deepEqual(lintOf(odd), { list: [], more: 0 });
});
