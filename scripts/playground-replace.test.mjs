// The playground's Replace row: replaceIn rewrites the words a reader sees with portable-doc replace's own
// places() and rewrite, so it gives the doc replace --write gives, and leaves ids, addresses and code alone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from '../packages/cli/index.js';
import { MAX_REPLACEMENTS, replaceIn, replaceWords } from './playground/find.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const doc = {
  title: 'Notes',
  blocks: [
    { id: 'gh', type: 'heading', level: 1, content: [text('Github notes')] },
    para(text('Push to Github, then '), { type: 'link', href: 'https://example.com/Github', children: [text('the repo')] }, text(' and run '), { type: 'code', value: 'git push Github' }),
  ],
};

// portable-doc replace --write on a copy of `input` in a scratch file: the doc it wrote.
async function cliWrite(input, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-replace-'));
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify(input));
  const io = { stdout: () => {}, stderr: () => {}, stdinIsTTY: true };
  assert.equal(await main(['replace', ...args, file, '--write'], io), 0);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

test('Replace all changes Github in the heading and paragraph only, as portable-doc replace --write does', async () => {
  const before = structuredClone(doc);
  const done = replaceIn(doc, 'Github', 'GitHub', { matchCase: true });
  assert.equal(done.count, 2);
  assert.equal(done.split, 0);
  assert.equal(done.doc.blocks[0].content[0].value, 'GitHub notes');
  assert.equal(done.doc.blocks[1].content[0].value, 'Push to GitHub, then ');
  assert.equal(done.doc.blocks[1].content[1].href, 'https://example.com/Github');
  assert.deepEqual(done.doc.blocks[1].content[3], { type: 'code', value: 'git push Github' });
  assert.equal(done.doc.blocks[0].id, 'gh');
  assert.deepEqual(doc, before, 'the doc handed in is not changed');
  assert.deepEqual(done.doc, await cliWrite(doc, ['Github', 'GitHub']));
  assert.equal(replaceWords(done), 'Replaced 2 matches.');
});

test('Match case off matches whatever the case; Replace changes one match, then the next that changes', () => {
  const mixed = { blocks: [para(text('github and GITHUB and GitHub'))] };
  assert.equal(replaceIn(mixed, 'github', 'GitHub').doc.blocks[0].content[0].value, 'GitHub and GitHub and GitHub');
  assert.equal(replaceIn(mixed, 'github', 'GitHub', { matchCase: true }).count, 1);
  const once = replaceIn(mixed, 'github', 'GitHub', { all: false });
  assert.equal(once.count, 1);
  assert.equal(once.doc.blocks[0].content[0].value, 'GitHub and GITHUB and GitHub');
  const twice = replaceIn(once.doc, 'github', 'GitHub', { all: false });
  assert.equal(twice.doc.blocks[0].content[0].value, 'GitHub and GitHub and GitHub');
  assert.equal(replaceIn(twice.doc, 'github', 'GitHub', { all: false }).count, 0, 'nothing left to change');
});

test('Whole word leaves catalog alone; Regex fills in $1 and gives what replace --regex gives', async () => {
  const words = { blocks: [para(text('cat, catalog and concat; v2.x then v10.x'))] };
  assert.equal(replaceIn(words, 'cat', 'dog', { word: true }).doc.blocks[0].content[0].value, 'dog, catalog and concat; v2.x then v10.x');
  const regex = replaceIn(words, 'v(\\d+)\\.x', 'v$1.0', { regex: true, matchCase: true });
  assert.equal(regex.count, 2);
  assert.equal(regex.doc.blocks[0].content[0].value, 'cat, catalog and concat; v2.0 then v10.0');
  assert.deepEqual(regex.doc, await cliWrite(words, ['--regex', 'v(\\d+)\\.x', 'v$1.0']));
});

test('a bad regex, or one matching empty text, changes nothing and gives its error', () => {
  const bad = replaceIn(doc, 'Git(hub', 'GitHub', { regex: true });
  assert.equal(bad.doc, undefined);
  assert.match(bad.error, /^Not a regular expression: .*/);
  assert.equal(replaceWords(bad), bad.error);
  assert.match(replaceIn(doc, 'x*', 'y', { regex: true }).error, /matches empty text/);
  assert.match(replaceIn(doc, 'Github', 'Github').error, /the same/);
  assert.match(replaceIn(doc, 'cat', 'dog', { regex: true, word: true }).error, /Whole word cannot go with Regex/);
});

test('a phrase split across marks is counted, not changed', () => {
  const split = { blocks: [para(text('Git', ['bold']), text('hub rocks'))] };
  const done = replaceIn(split, 'Github', 'GitHub');
  assert.deepEqual([done.count, done.split], [0, 1]);
  assert.equal(replaceWords(done), 'Replaced 0 matches. 1 match runs across text with different marks, not changed.');
});

test('Replace all stops before passing MAX_REPLACEMENTS and says how many it left', () => {
  const blocks = Array.from({ length: 3 }, () => para(text('a '.repeat(MAX_REPLACEMENTS / 2))));
  const done = replaceIn({ blocks }, 'a', 'b');
  assert.equal(done.count, MAX_REPLACEMENTS);
  assert.equal(done.left, MAX_REPLACEMENTS / 2);
  assert.equal(done.doc.blocks[2].content[0].value, blocks[2].content[0].value, 'the third block is left as it was');
  assert.match(replaceWords(done), /^Replaced 10,000 matches\. Stopped at 10,000 replacements: 5,000 matches were left as they were\.$/);
});
