import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (value) => ({ type: 'paragraph', text: value });

// Kubernetes five times, recieve once, and code words (a code block, an inline code mark) the rule leaves out.
const DOCS = {
  'a.json': { title: 'Jobs', blocks: [
    para('Kubernetes runs the jobs.'),
    para('We receive the jobs on Kubernetes.'),
    { type: 'code', code: 'kubectl apply' },
    { type: 'paragraph', content: [text('Run '), text('helmfile', ['code']), text(' again.')] },
  ] },
  'b.json': { title: 'More jobs', blocks: [para('Kubernetes and Kubernetes again.'), para('Kubernetes will recieve the jobs.')] },
};
const KNOWN = 'jobs\nmore\nruns\nthe\nwe\nreceive\non\nrun\nand\nagain\nwill\n';

function folder() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'words-unknown-')));
  const docs = path.join(root, 'docs');
  fs.mkdirSync(docs);
  for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(docs, name), JSON.stringify(doc));
  fs.writeFileSync(path.join(docs, 'words.txt'), KNOWN);
  fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify({ lint: { dictionaries: ['docs/words.txt'] } }));
  return { root, docs, a: path.join(docs, 'a.json'), b: path.join(docs, 'b.json'), dictionary: path.join(docs, 'words.txt') };
}

test('words --unknown lists the words no dictionary knows, with counts, first places and typo marks', async () => {
  const { root, docs, a, b } = folder();
  const r = await call(['words', docs, '--unknown', '--json']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [
    { word: 'Kubernetes', count: 5, first: { file: a, path: '/blocks/0' }, typo: false },
    { word: 'recieve', count: 1, first: { file: b, path: '/blocks/1' }, typo: true },
  ]);

  const plain = await call(['words', docs, '--unknown']);
  assert.equal(plain.stdout, `5  Kubernetes  ${a}:/blocks/0\n1  recieve  ${b}:/blocks/1  likely typo\n`);

  const min = await call(['words', docs, '--unknown', '--min', '2', '--json']);
  assert.deepEqual(JSON.parse(min.stdout).map((w) => w.word), ['Kubernetes']);
  fs.rmSync(root, { recursive: true });
});

test('words --unknown --write adds the kept words to the dictionary once, and lint then names only the typo', async () => {
  const { root, docs, dictionary } = folder();
  const first = await call(['words', docs, '--unknown', '--write', dictionary]);
  assert.match(first.stdout, /^added 1 word to /m, first.stderr);
  assert.equal(fs.readFileSync(dictionary, 'utf8'), `${KNOWN}Kubernetes\n`);

  const again = await call(['words', docs, '--unknown', '--write', dictionary]);
  assert.match(again.stdout, /^added 0 words to /m, again.stderr);
  assert.equal(fs.readFileSync(dictionary, 'utf8'), `${KNOWN}Kubernetes\n`);

  const lint = await call(['lint', docs, '--only', 'spelling', '--config', path.join(root, 'portable-doc.json')]);
  const spelling = lint.stdout.split('\n').filter((l) => l.includes(' spelling at '));
  assert.equal(spelling.length, 1, lint.stdout + lint.stderr);
  assert.match(spelling[0], /"recieve" is in no dictionary/);
  fs.rmSync(root, { recursive: true });
});

test('words --write needs --unknown and a file inside a folder given', async () => {
  const { root, docs } = folder();
  const alone = await call(['words', docs, '--write', path.join(docs, 'x.txt')]);
  assert.equal(alone.status, 2);
  assert.match(alone.stderr, /--write needs --unknown/);
  const outside = await call(['words', docs, '--unknown', '--write', path.join(root, 'x.txt')]);
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /not inside a folder given/);
  assert.equal(fs.existsSync(path.join(root, 'x.txt')), false);
  fs.rmSync(root, { recursive: true });
});
