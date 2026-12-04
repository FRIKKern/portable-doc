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
const para = (...content) => ({ type: 'paragraph', content });
// Kubernetes five times, recieve once, kubectl in inline code and zzcode in a code block.
const A = { blocks: [para(text('Kubernetes runs the boats. Kubernetes and the dock.')), para(text('Kubernetes '), text('kubectl', ['code']), text(' at the tide.')), { type: 'code', lang: 'sh', value: 'zzcode --run' }] };
const B = { blocks: [para(text('Kubernetes and Kubernetes recieve the fuel.'))] };
const WORDS = 'the\nruns\nboats\nand\ndock\nat\ntide\nreceive\nfuel\n';

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-unknown-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(A));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(B));
  fs.writeFileSync(path.join(dir, 'words.txt'), WORDS);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { dictionaries: ['words.txt'] } }));
  return dir;
}

test('words --unknown lists the words no dictionary knows, with counts, first places and likely typos; skips code', async () => {
  const dir = folder();
  const all = await call(dir, ['words', '.', '--unknown']);
  assert.equal(all.status, 0, all.stderr);
  assert.equal(all.stdout, '5  Kubernetes  a.json:/blocks/0\n1  recieve  b.json:/blocks/0  likely typo\n');
  assert.doesNotMatch(all.stdout, /kubectl|zzcode/);

  const json = await call(dir, ['words', '.', '--unknown', '--json']);
  assert.deepEqual(JSON.parse(json.stdout), [
    { word: 'Kubernetes', count: 5, first: 'a.json:/blocks/0', typo: false },
    { word: 'recieve', count: 1, first: 'b.json:/blocks/0', typo: true },
  ]);

  const min = await call(dir, ['words', '.', '--unknown', '--min', '2']);
  assert.equal(min.stdout, '5  Kubernetes  a.json:/blocks/0\n');
});

test('words --unknown --write seeds the dictionary with the words kept, once; then the spelling rule reports only the typo', async () => {
  const dir = folder();
  const first = await call(dir, ['words', '.', '--unknown', '--write', 'words.txt']);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /\nadded 1 word to words\.txt\n$/);
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), `${WORDS}Kubernetes\n`);

  const again = await call(dir, ['words', '.', '--unknown', '--write', 'words.txt']);
  assert.equal(again.stdout, '1  recieve  b.json:/blocks/0  likely typo\nadded 0 words to words.txt\n');
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), `${WORDS}Kubernetes\n`);

  const lint = await call(dir, ['lint', '.', '--only', 'spelling']);
  assert.deepEqual(lint.stdout.trim().split('\n'), ['b.json: spelling at /blocks/0: "recieve" is in no dictionary, used once; did you mean "receive"?']);
});

test('words --write needs --unknown and a file inside the folder read', async () => {
  const dir = folder();
  const outside = path.join(os.tmpdir(), `words-unknown-outside-${process.pid}.txt`);
  const out = await call(dir, ['words', '.', '--unknown', '--write', outside]);
  assert.equal(out.status, 2);
  assert.match(out.stderr, /is not inside the folder read/);
  assert.equal(fs.existsSync(outside), false);
  const bare = await call(dir, ['words', '.', '--write', 'words.txt']);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /--write needs --unknown/);
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), WORDS);
});
