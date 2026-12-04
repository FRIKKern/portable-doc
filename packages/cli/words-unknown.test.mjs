import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Runs the CLI from a temp folder with a .git in it, so the config search stops there.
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
const para = (value) => ({ type: 'paragraph', content: [text(value)] });
// Kubernetes five times, recieve once, kubectl only in code.
const A = { blocks: [para('We run Kubernetes on the servers.'), para('Kubernetes and Kubernetes.'), { type: 'code', lang: 'sh', value: 'kubectl apply' }, { type: 'paragraph', content: [text('See '), text('kubectl', ['code'])] }] };
const B = { blocks: [para('The servers recieve fuel.'), para('See Kubernetes and Kubernetes.')] };
const KNOWN = ['we', 'run', 'on', 'the', 'servers', 'and', 'receive', 'fuel', 'see'];

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-unknown-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'a.json'), JSON.stringify(A));
  fs.writeFileSync(path.join(dir, 'docs', 'b.json'), JSON.stringify(B));
  fs.writeFileSync(path.join(dir, 'docs', 'words.txt'), `# team words\n${KNOWN.join('\n')}\n`);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { dictionaries: ['docs/words.txt'] } }));
  return dir;
}

test('words --unknown lists the words no dictionary knows, with counts, first places and likely typos; --min, --json', async () => {
  const dir = repo();
  const a = path.join('docs', 'a.json');
  const b = path.join('docs', 'b.json');
  const all = await call(dir, ['words', 'docs', '--unknown']);
  assert.equal(all.status, 0, all.stderr);
  assert.equal(all.stdout, `5  Kubernetes  ${a}:/blocks/0\n1  recieve  ${b}:/blocks/0  typo\n`);

  const min = await call(dir, ['words', 'docs', '--unknown', '--min', '2']);
  assert.equal(min.stdout, `5  Kubernetes  ${a}:/blocks/0\n`);

  const json = await call(dir, ['words', 'docs', '--unknown', '--json']);
  assert.deepEqual(JSON.parse(json.stdout), [
    { word: 'Kubernetes', count: 5, first: { file: a, path: '/blocks/0' }, typo: false },
    { word: 'recieve', count: 1, first: { file: b, path: '/blocks/0' }, typo: true },
  ]);
  fs.rmSync(dir, { recursive: true });
});

test('words --unknown --write seeds the dictionary with the words kept, once; then spelling reports only the typo', async () => {
  const dir = repo();
  const file = path.join(dir, 'docs', 'words.txt');
  const first = await call(dir, ['words', 'docs', '--unknown', '--write', 'docs/words.txt']);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stderr, 'added 1 word to docs/words.txt\n');
  assert.equal(fs.readFileSync(file, 'utf8'), `# team words\n${KNOWN.join('\n')}\nKubernetes\n`);

  const again = await call(dir, ['words', 'docs', '--unknown', '--write', 'docs/words.txt']);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.stdout, `1  recieve  ${path.join('docs', 'b.json')}:/blocks/0  typo\n`);
  assert.equal(again.stderr, 'added 0 words to docs/words.txt\n');
  assert.equal(fs.readFileSync(file, 'utf8'), `# team words\n${KNOWN.join('\n')}\nKubernetes\n`);

  const lint = await call(dir, ['lint', 'docs', '--only', 'spelling']);
  assert.equal(lint.status, 1, lint.stderr);
  assert.equal(lint.stdout, `${path.join('docs', 'b.json')}: spelling at /blocks/0: "recieve" is in no dictionary, used once; did you mean "receive"?\n`);
  fs.rmSync(dir, { recursive: true });
});

test('words --write needs --unknown and a file inside the folder', async () => {
  const dir = repo();
  const outside = await call(dir, ['words', 'docs', '--unknown', '--write', 'words.txt']);
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /--write words\.txt is not a file inside the folder read/);
  assert.equal(fs.existsSync(path.join(dir, 'words.txt')), false);
  const alone = await call(dir, ['words', 'docs', '--write', 'docs/words.txt']);
  assert.equal(alone.status, 2);
  assert.match(alone.stderr, /--write needs --unknown/);
  fs.rmSync(dir, { recursive: true });
});
