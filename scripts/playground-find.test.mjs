// The playground's Find pane: findIn lists the blocks holding some words, nested ones too, as MCP
// find does, each with the JSON pointer of its block, so a click selects it through rangeOfPointer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { patternOf, places, rewrite } from '../packages/cli/commands/replace.js';
import { MAX_REPLACEMENTS, findIn, replaceIn } from './playground/find.js';
import { rangeOfPointer } from './playground/parse.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));
const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });
const nested = { id: 'plans', type: 'list', items: [{ content: [{ type: 'text', value: 'Plans' }], children: [para('Our harbour fees are fair.', 'fees')] }] };

test('findIn finds a nested block, and its path selects text holding the words', () => {
  const doc = { ...starter, blocks: [...starter.blocks, nested] };
  const at = starter.blocks.length;
  const found = findIn(doc, 'HARBOUR  fees');
  assert.deepEqual(found.list.map((h) => [h.id, h.type, h.path]), [['plans', 'list', `/blocks/${at}`], ['fees', 'paragraph', `/blocks/${at}/items/0/children/0`]]);
  assert.equal(found.list[1].snippet, 'Our harbour fees are fair.');
  assert.equal(found.more, 0);
  const text = JSON.stringify(doc, null, 2);
  for (const hit of found.list) {
    const range = rangeOfPointer(text, hit.path);
    assert.ok(range, hit.path);
    assert.ok(text.slice(range.start, range.end).includes('Our harbour fees are fair.'), `${hit.path} selects the block holding the words`);
  }
});

test('findIn finds words in the starter doc', () => {
  const found = findIn(starter, 'phoenix, next, astro');
  assert.deepEqual(found.list.map((h) => h.type), ['callout']);
  assert.match(found.list[0].path, /^\/blocks\/\d+$/);
});

test('blank words list nothing', () => {
  for (const words of ['', '   ', '\n\t']) assert.deepEqual(findIn(starter, words), { list: [], more: 0 });
});

test('a bare blocks array gives /N paths', () => {
  const found = findIn([para('The tide turns.'), nested], 'tide');
  assert.deepEqual(found.list.map((h) => [h.id, h.path]), [[null, '/0']]);
  assert.deepEqual(findIn([para('a'), nested], 'fair').list.map((h) => h.path), ['/1', '/1/items/0/children/0']);
});

test('past 100 matching blocks findIn lists 100 and counts the rest', () => {
  const blocks = Array.from({ length: 101 }, (_, i) => para(`Tide note ${i}`));
  const found = findIn({ blocks }, 'tide note');
  assert.equal(found.list.length, 100);
  assert.equal(found.more, 1);
  assert.equal(found.list[99].path, '/blocks/99');
});

// The Replace row: replaceIn rewrites words as portable-doc replace does, leaving ids, addresses and code.
const sample = () => ({
  blocks: [
    { id: 'github-intro', type: 'heading', level: 2, content: [{ type: 'text', value: 'Github guide' }] },
    {
      id: 'Github',
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Push to Github, then open ' },
        { type: 'text', value: 'the repo', marks: [{ type: 'link', href: 'https://github.com/Github' }] },
        { type: 'text', value: ' with ' },
        { type: 'code', value: 'gh Github' },
      ],
    },
    { id: 'cmd', type: 'code', language: 'sh', value: 'git push Github' },
  ],
});

test('replacing Github with GitHub changes the heading and paragraph only, as portable-doc replace does', () => {
  const doc = sample();
  const done = replaceIn(doc, 'Github', 'GitHub', { matchCase: true });
  assert.equal(done.replaced, 2);
  assert.equal(done.split, 0);
  assert.equal(done.stopped, false);
  assert.deepEqual(doc, sample(), 'the doc given is left as it is');
  const want = sample();
  want.blocks[0].content[0].value = 'GitHub guide';
  want.blocks[1].content[0].value = 'Push to GitHub, then open ';
  assert.deepEqual(done.doc, want);
  // portable-doc replace (and the MCP replace tool): places() then rewrite() on a copy.
  const cli = sample();
  const pattern = patternOf('Github', {});
  for (const p of places(cli.blocks, pattern).out) p.set(rewrite(p.text, pattern, 'GitHub', false));
  assert.deepEqual(done.doc, cli);
});

test('Replace changes the first match only; Match case off finds any case', () => {
  const done = replaceIn(sample(), 'github', 'GitHub', { one: true });
  assert.equal(done.replaced, 1);
  assert.equal(done.doc.blocks[0].content[0].value, 'GitHub guide');
  assert.equal(done.doc.blocks[1].content[0].value, 'Push to Github, then open ');
  assert.equal(replaceIn(sample(), 'github', 'GitHub', { matchCase: true }).replaced, 0);
});

test('whole word, regex with $1, and a match split across text leaves', () => {
  const words = { blocks: [para('cat catalog concat cat'), para('v2.x and v10.x')] };
  assert.equal(replaceIn(words, 'cat', 'dog', { word: true }).doc.blocks[0].content[0].value, 'dog catalog concat dog');
  assert.equal(replaceIn(words, 'v(\\d+)\\.x', 'v$1.0', { regex: true }).doc.blocks[1].content[0].value, 'v2.0 and v10.0');
  const split = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Git' }, { type: 'text', value: 'hub', marks: ['strong'] }] }] };
  assert.deepEqual([replaceIn(split, 'Github', 'GitHub').replaced, replaceIn(split, 'Github', 'GitHub').split], [0, 1]);
});

test('a regex that does not compile, or matches empty text, changes nothing and says why', () => {
  const bad = replaceIn(sample(), 'Git(hub', 'x', { regex: true });
  assert.match(bad.error, /^This regex does not compile: /);
  assert.equal(bad.doc, undefined);
  assert.match(replaceIn(sample(), 'x*', 'y', { regex: true }).error, /matches empty text/);
  assert.match(replaceIn(sample(), 'a', 'b', { regex: true, word: true }).error, /Whole word cannot go with Regex/);
});

test(`Replace all stops at ${MAX_REPLACEMENTS} replacements and says so`, () => {
  const many = { blocks: [para('a '.repeat(MAX_REPLACEMENTS - 1)), para('a a')] };
  const done = replaceIn(many, 'a', 'b');
  assert.equal(done.replaced, MAX_REPLACEMENTS);
  assert.equal(done.stopped, true);
  assert.equal(done.doc.blocks[1].content[0].value, 'b a');
  assert.equal(replaceIn({ blocks: [para('a a')] }, 'a', 'b').stopped, false);
});
