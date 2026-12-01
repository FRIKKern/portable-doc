import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from '../cli/index.js';
import { toMarkdown } from './index.js';

const ROUND_TRIP = { mode: 'round-trip' };
const blocks = [{ type: 'heading', level: 1, text: 'Hi', id: 'h' }];

/** `portable-doc import` of `markdown` on stdin: the doc it prints. */
async function imported(markdown) {
  let out = '';
  let err = '';
  const io = { stdout: (t) => void (out += t), stderr: (t) => void (err += t), readStdin: async () => markdown, stdinIsTTY: false };
  assert.equal(await main(['import'], io), 0, err);
  assert.equal(err, '');
  return JSON.parse(out);
}

test('round-trip writes title and meta as front matter', async () => {
  const doc = { title: 'Release notes', meta: { author: 'Ada Lovelace' }, blocks };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.ok(markdown.startsWith('---\ntitle: Release notes\nauthor: Ada Lovelace\n---\n'), markdown);
  assert.deepEqual(await imported(markdown), doc);
  // Readable mode stays as it is: no front matter.
  assert.equal(toMarkdown(doc).startsWith('---'), false);
});

test('a value import would not read plain is quoted, and comes back the same', async () => {
  const meta = { a: 'yes', b: '12', c: "it's: here", d: '#tag', e: '', f: ' padded ', g: '[x]', h: '"q"', i: 'a \\ b' };
  const doc = { title: 'true', meta, blocks };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.deepEqual(await imported(markdown), doc);
});

test('a value front matter cannot hold is left out and listed in lost; the rest comes back', async () => {
  const doc = { title: 'T', meta: { ok: 'kept', n: 3, multi: 'a\nb', 'two words': 'x', title: 'other' }, blocks };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost.map((l) => [l.path, l.reason]), [['/meta/n', 'front-matter'], ['/meta/multi', 'front-matter'], ['/meta/two words', 'front-matter'], ['/meta/title', 'front-matter']]);
  assert.ok(lost.every((l) => l.id === null && l.type === null && typeof l.fix === 'string'));
  assert.deepEqual(await imported(markdown), { title: 'T', meta: { ok: 'kept' }, blocks });
  assert.deepEqual(toMarkdown({ title: 7, blocks }, ROUND_TRIP).lost.map((l) => l.path), ['/title']);
  assert.deepEqual(toMarkdown({ meta: ['x'], blocks }, ROUND_TRIP).lost.map((l) => l.path), ['/meta']);
});

test('a doc with no title or meta, or a bare list of blocks, has no front matter', () => {
  assert.equal(toMarkdown({ blocks }, ROUND_TRIP).markdown, toMarkdown(blocks, ROUND_TRIP).markdown);
  assert.equal(toMarkdown(blocks, ROUND_TRIP).markdown.startsWith('---'), false);
});

test('render --round-trip lists a meta value not kept apart from the blocks', async () => {
  let err = '';
  const io = { stdout: () => {}, stderr: (t) => void (err += t), readStdin: async () => JSON.stringify({ title: 'T', meta: { n: 3 }, blocks }), stdinIsTTY: false };
  assert.equal(await main(['render', '--round-trip'], io), 3);
  assert.match(err, /^<stdin>: \/meta\/n: not kept: front matter holds it only as a key: text line: /);
  assert.match(err, /<stdin>: kept every block, 1 of 1 block\n$/);
});
