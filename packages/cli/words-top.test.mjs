// SPDX-License-Identifier: Apache-2.0
// words --top: the words a doc or folder uses most, common words left out, with counts and shares.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const t = (value) => ({ type: 'text', value });
// a.json by hand: 40 words. deploy 8 (Deploys and Deploy folded in), the 20, rate 3, limit 3
// (limits folded in), app 2, hits 1, ship 3. Code (inline and a block), the link's address and
// the heading's id are not read.
const a = { blocks: [
  { type: 'heading', level: 1, id: 'zebra-id', text: 'Deploy the rate limit' },
  { type: 'paragraph', content: [t('The deploy hits the rate limit. Deploys the app: the deploy, the deploy, the deploy. '), { type: 'code', value: 'kubectl kubectl' }, t(' The '), { type: 'link', href: 'https://example.com/zebra', children: [t('rate limits')] }] },
  { type: 'code', lang: 'sh', value: 'kubectl apply the deploy' },
  { type: 'paragraph', text: 'The the the the the the the the the the the the deploy deploy app ship ship ship' },
] };
const b = { blocks: [{ type: 'paragraph', text: 'Harbour harbour café Cafe' }] };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-top-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const fa = path.join(dir, 'a.json');
const fb = path.join(dir, 'b.json');
fs.writeFileSync(fa, JSON.stringify(a));
fs.writeFileSync(fb, JSON.stringify(b));

test('words --top lists deploy and not the; plurals and case fold; code, addresses and ids are not counted', async () => {
  const r = await call(['words', fa, '--top']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ['8  deploy  20.0%', '3  limit  7.5%', '3  rate  7.5%', '3  ship  7.5%', '2  app  5.0%', '1  hits  2.5%', ''].join('\n'));
  for (const word of ['the', 'deploys', 'kubectl', 'apply', 'zebra', 'example']) assert.ok(!new RegExp(`  ${word}  `).test(r.stdout), word);
});

test('words --top N keeps the N most used; ties go by word', async () => {
  const r = await call(['words', fa, '--top', '2']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '8  deploy  20.0%\n3  limit  7.5%\n');
  const bad = await call(['words', fa, '--top=501']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--top takes a whole number from 1 to 500, not "501"/);
});

test('words --top --bigrams lists rate limit, common words breaking pairs', async () => {
  const r = await call(['words', fa, '--top', '--bigrams']);
  assert.equal(r.status, 0, r.stderr);
  const rows = r.stdout.split('\n');
  assert.match(rows[0], /^3  rate limit  /);
  assert.ok(rows.some((row) => row.startsWith('2  ship ship  ')), r.stdout);
  assert.ok(!/the deploy/.test(r.stdout), r.stdout);
});

test('words --top --per-doc gives each doc its own list; a folder counts every doc', async () => {
  const each = await call(['words', dir, '--top', '--per-doc']);
  assert.equal(each.status, 0, each.stderr);
  assert.ok(each.stdout.startsWith(`${fa}\n  8  deploy  20.0%\n`), each.stdout);
  assert.ok(each.stdout.endsWith(`${fb}\n  2  café  50.0%\n  2  harbour  50.0%\n`), each.stdout);
  const all = await call(['words', dir, '--top', '1']);
  assert.equal(all.stdout, '8  deploy  18.2%\n');
});

test('words --top --json gives [{ word, count, share }]; --per-doc [{ file, words }]', async () => {
  const r = await call(['words', fb, '--top', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [{ word: 'café', count: 2, share: 0.5 }, { word: 'harbour', count: 2, share: 0.5 }]);
  const each = JSON.parse((await call(['words', fb, '--top', '1', '--per-doc', '--json'])).stdout);
  assert.deepEqual(each, [{ file: fb, words: [{ word: 'café', count: 2, share: 0.5 }] }]);
});

test('--bigrams and --per-doc need --top; --not-in does not go with it', async () => {
  for (const args of [['--bigrams'], ['--per-doc'], ['--top', '--not-in', fb]]) {
    const r = await call(['words', fa, ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
  }
});
