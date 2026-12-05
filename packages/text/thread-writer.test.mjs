// render --format thread: a doc as a numbered thread of plain-text posts for Mastodon or Bluesky.
// Each post is under the limit with its " n/N", cut at a sentence end, a link whole in one post;
// code gets posts of its own; doc text is written as text; two runs give the same posts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { toThread } from './writers/thread.js';

const t = (value) => [{ type: 'text', value }];
const URL_ = 'https://example.com/docs/releases/2.0/what-changed-and-why';
const sentences = (n, start = 1) => Array.from({ length: n }, (_, i) => `Sentence ${start + i} says one small thing about the release.`).join(' ');
const DOC = {
  title: 'Release 2.0',
  meta: { description: 'What changed, and why it matters.' },
  blocks: [
    { type: 'heading', level: 2, content: t('Highlights') },
    { type: 'paragraph', content: [...t(`${sentences(14)} Read `), { type: 'link', href: URL_, children: t('the full release notes') }, ...t(` today. ${sentences(10, 15)}`)] },
    { type: 'list', ordered: false, items: [t('Faster import'), t('A thread writer'), t('Smaller pages')] },
    { type: 'image', src: 'cover.png', alt: 'The new cover page' },
    { type: 'heading', level: 2, content: t('Upgrading') },
    { type: 'paragraph', content: t(sentences(16, 25)) },
  ],
};
const posts = (out) => out.replace(/\n$/, '').split('\n---\n');
const chars = (s) => [...s].length;
/** A post's length as Mastodon counts it: each web address 23. */
const mastodon = (s) => chars(s.replace(/https?:\/\/\S+[^\s.,)]/g, 'x'.repeat(23)));

test('a 2,000-character doc writes numbered posts under 500, cut at sentence ends, the link whole in one post', () => {
  const out = toThread(DOC);
  assert.ok(chars(out) > 2000, `${chars(out)} characters`);
  const list = posts(out);
  assert.ok(list.length >= 4, `${list.length} posts`);
  list.forEach((p, i) => {
    assert.ok(p.endsWith(` ${i + 1}/${list.length}`), `post ${i + 1} is numbered: ${p.slice(-12)}`);
    assert.ok(mastodon(p) <= 500, `post ${i + 1}: ${mastodon(p)} characters`);
    const body = p.slice(0, -` ${i + 1}/${list.length}`.length);
    assert.match(body, /[.!?\]]$|^• .*$/m, `post ${i + 1} ends at a sentence end`);
    assert.match(body.split('\n').at(-1), /[.!?\]]$|^• |^\S+$/, `post ${i + 1} ends at a sentence end: ${body.slice(-40)}`);
  });
  assert.equal(list[0], 'Release 2.0\n\nWhat changed, and why it matters. 1/' + list.length, 'the title, with the description');
  assert.equal(list.filter((p) => p.includes(`the full release notes (${URL_})`)).length, 1, 'the link whole in one post');
  assert.ok(list[1].startsWith('Highlights\nSentence 1 says'), 'a heading is a short line over its words');
  assert.match(out, /\n• Faster import\n• A thread writer\n• Smaller pages\n/);
  assert.match(out, /\n\[image: The new cover page\][ \n]/);
  assert.doesNotMatch(out, /cover\.png|\*\*|<[a-z]/, 'plain text: no address, markup or tags');
  // Every sentence once, in order.
  const said = list.map((p, i) => p.slice(0, -` ${i + 1}/${list.length}`.length)).join(' ').match(/Sentence \d+/g);
  assert.deepEqual(said, Array.from({ length: 40 }, (_, i) => `Sentence ${i + 1}`));
});

test('--limit 300 gives more, shorter posts, the link counted at its full length', () => {
  const at500 = posts(toThread(DOC));
  const at300 = posts(toThread(DOC, { limit: 300 }));
  assert.ok(at300.length > at500.length, `${at300.length} posts at 300, ${at500.length} at 500`);
  for (const p of at300) assert.ok(chars(p) <= 300, `${chars(p)} characters: ${p.slice(0, 40)}`);
  assert.equal(at300.filter((p) => p.includes(URL_)).length, 1);
  assert.equal(at300.at(-1).match(/ (\d+)\/(\d+)$/).slice(1).join('/'), `${at300.length}/${at300.length}`);
});

test('numbering none writes no numbers; a doc whose h1 is its title shows it once', () => {
  const out = toThread({ title: 'Guide', blocks: [{ type: 'heading', level: 1, content: t('Guide') }, { type: 'paragraph', content: t('Read this first.') }] }, { numbering: 'none' });
  assert.equal(out, 'Guide\nRead this first.\n');
  assert.equal(toThread({ blocks: [] }), '');
});

test('code takes posts of its own, cut at line ends; a 600-character line with no spaces gives a notice', () => {
  const code = Array.from({ length: 40 }, (_, i) => `const value${i} = compute(${i}, "input");`).join('\n');
  const list = posts(toThread({ blocks: [{ type: 'paragraph', content: t('Before.') }, { type: 'code', lang: 'js', code }, { type: 'paragraph', content: t('After.') }] }));
  assert.equal(list[0], `Before. 1/${list.length}`);
  assert.equal(list.at(-1), `After. ${list.length}/${list.length}`);
  const lines = list.slice(1, -1).map((p, i) => p.slice(0, -` ${i + 2}/${list.length}`.length)).join('\n');
  assert.equal(lines, code, 'every line whole, in order');
  const long = posts(toThread({ blocks: [{ type: 'code', code: 'x'.repeat(600) }] }));
  assert.ok(long.length >= 2);
  assert.ok(long[0].startsWith('This code line is longer than one post, so it is cut across posts.\n'));
  for (const p of long) assert.ok(chars(p) <= 500);
  assert.equal(long.map((p, i) => p.replace(/^This code line[^\n]*\n/, '').slice(0, -` ${i + 1}/${long.length}`.length)).join(''), 'x'.repeat(600));
});

test('a cut is never inside a word, an @handle or a #tag; a quote has > lines, a table one label: value line a row, a callout its tone', () => {
  const words = Array.from({ length: 60 }, (_, i) => `@team${i} #tag${i} word${i}`).join(' ');
  const list = posts(toThread({ blocks: [{ type: 'paragraph', content: t(words) }] }, { limit: 120 }));
  const said = list.map((p, i) => p.slice(0, -` ${i + 1}/${list.length}`.length)).join(' ');
  assert.equal(said, words);
  for (const p of list) assert.ok(chars(p) <= 120);
  const out = toThread(
    {
      blocks: [
        { type: 'blockquote', content: t('Small steps.'), attribution: 'A reader' },
        { type: 'table', head: ['Plan', 'Price'], rows: [['Free', '0'], ['Team', '8']] },
        { type: 'callout', tone: 'warning', content: t('Back up first.') },
      ],
    },
    { numbering: 'none' },
  );
  assert.equal(out, '> Small steps.\n> — A reader\n\nPlan: Price\nFree: 0\nTeam: 8\n\nWarning: Back up first.\n');
});

test('text holding { } < > and marks stays as written, plain', () => {
  const out = toThread({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Use {name} and <b>x</b> & ' }, { type: 'text', value: 'bold', marks: ['strong'] }, { type: 'text', value: '.' }] }] }, { numbering: 'none' });
  assert.equal(out, 'Use {name} and <b>x</b> & bold.\n');
});

test('two runs give the same posts', () => {
  assert.equal(toThread(DOC), toThread(DOC));
  assert.equal(toThread(DOC, { limit: 300 }), toThread(DOC, { limit: 300 }));
});

const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-thread-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const render = (...args) => spawnSync(process.execPath, [bin, 'render', ...args], { encoding: 'utf8' });

test('portable-doc render --format thread writes the posts; --limit and --numbering are its own', () => {
  const file = path.join(tmp, 'release.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  const r = render(file, '--format', 'thread');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, toThread(DOC));
  const b = render(file, '--format', 'thread', '--limit', '300', '--numbering', 'none');
  assert.equal(b.status, 0, b.stderr);
  assert.equal(b.stdout, toThread(DOC, { limit: 300, numbering: 'none' }));
  for (const [args, words] of [
    [['--limit', '99'], '--limit takes a whole number from 100 to 100000, not "99"'],
    [['--numbering', 'prefix'], '--numbering must be suffix or none, not "prefix"'],
  ]) {
    const bad = render(file, '--format', 'thread', ...args);
    assert.equal(bad.status, 2, bad.stderr);
    assert.ok(bad.stderr.includes(words), bad.stderr);
  }
  const other = render(file, '--format', 'text', '--limit', '300');
  assert.equal(other.status, 2);
  assert.ok(other.stderr.includes('--limit is for --format thread'), other.stderr);
});
