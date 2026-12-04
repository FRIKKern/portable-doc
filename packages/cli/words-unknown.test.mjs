import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Each run is from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const KNOWN = ['we', 'run', 'on', 'the', 'boats', 'and', 'receive', 'fuel', 'at', 'dock', 'with'];
const a = { blocks: [
  { type: 'paragraph', content: [text('We run Kubernetes on the boats, and Kubernetes at the dock.')] },
  { type: 'paragraph', content: [text('Kubernetes, Kubernetes and Kubernetes.')] },
] };
const b = { blocks: [
  { type: 'paragraph', content: [text('The boats recieve fuel with '), text('kubectl', ['code'])] },
  { type: 'code', lang: 'sh', value: 'kubectl run boats' },
] };

function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'words-unknown-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'a.json'), JSON.stringify(a));
  fs.writeFileSync(path.join(dir, 'docs', 'b.json'), JSON.stringify(b));
  fs.writeFileSync(path.join(dir, 'words.txt'), `${KNOWN.join('\n')}\n`);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { dictionaries: ['words.txt'] } }));
  return dir;
}

test('words --unknown lists the words lint.dictionaries miss, flags likely typos and skips code; --min and --json', async () => {
  const dir = folder();
  const fa = path.join('docs', 'a.json');
  const fb = path.join('docs', 'b.json');
  const listed = await call(dir, ['words', 'docs', '--unknown']);
  assert.equal(listed.status, 0, listed.stderr);
  assert.equal(listed.stdout, `5  Kubernetes  ${fa}:/blocks/0\n1  recieve  ${fb}:/blocks/0  likely typo\n`);

  const min = await call(dir, ['words', 'docs', '--unknown', '--min', '2']);
  assert.equal(min.stdout, `5  Kubernetes  ${fa}:/blocks/0\n`);

  const json = await call(dir, ['words', 'docs', '--unknown', '--json']);
  assert.deepEqual(JSON.parse(json.stdout), [
    { word: 'Kubernetes', count: 5, first: { file: fa, path: '/blocks/0' }, typo: false },
    { word: 'recieve', count: 1, first: { file: fb, path: '/blocks/0' }, typo: true },
  ]);
});

test('words --unknown --write adds the kept words to the dictionary once, and lint then names only the typo', async () => {
  const dir = folder();
  const first = await call(dir, ['words', 'docs', '--unknown', '--write', 'words.txt']);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, 'added 1 word to words.txt\n');
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), `${KNOWN.join('\n')}\nKubernetes\n`);

  const again = await call(dir, ['words', 'docs', '--unknown', '--write', 'words.txt']);
  assert.equal(again.stdout, 'added 0 words to words.txt\n');
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), `${KNOWN.join('\n')}\nKubernetes\n`);

  const left = await call(dir, ['words', 'docs', '--unknown']);
  assert.equal(left.stdout, `1  recieve  ${path.join('docs', 'b.json')}:/blocks/0  likely typo\n`);
  const lint = await call(dir, ['lint', 'docs']);
  const spelling = lint.stdout.split('\n').filter((l) => l.includes(' spelling at '));
  assert.equal(spelling.length, 1, lint.stdout);
  assert.match(spelling[0], /"recieve" is in no dictionary, used once; did you mean "receive"/);
});

test('words --write needs --unknown and a file inside the project; --unknown takes no --not-in', async () => {
  const dir = folder();
  const outside = path.join(os.tmpdir(), `words-unknown-outside-${process.pid}.txt`);
  const out = await call(dir, ['words', 'docs', '--unknown', '--write', outside]);
  assert.equal(out.status, 2);
  assert.match(out.stderr, /is not inside/);
  assert.equal(fs.existsSync(outside), false);
  assert.equal((await call(dir, ['words', 'docs', '--write', 'words.txt'])).status, 2);
  assert.equal((await call(dir, ['words', 'docs', '--unknown', '--not-in', 'words.txt'])).status, 2);
  assert.equal((await call(dir, ['words', 'docs', '--unknown', '--write', 'words.txt', '--json'])).status, 2);
});
