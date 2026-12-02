import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { lint } from './lint-core.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Sentences of ten words, so long-sentence leaves the long paragraph alone.
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}${i % 10 === 9 ? '.' : ''}`).join(' ');
const image = (alt) => ({ type: 'image', src: '/img/harbour.jpg', alt });
const doc = {
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] },
    { type: 'paragraph', content: [{ type: 'text', value: words(200) }] },
    image('IMG_1234.jpg'),
    image('./img/hero.png'),
    image('A harbour at dawn'),
  ],
};

function file() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-long-'));
  const at = path.join(dir, 'notes.json');
  fs.writeFileSync(at, JSON.stringify(doc));
  return at;
}

test('lint flags a paragraph over --max-words (150 by default) with its count', async () => {
  const at = file();
  const r = await call(['lint', at]);
  assert.equal(r.status, 1, r.stderr);
  const long = r.stdout.split('\n').filter((l) => l.includes(': long-paragraph at '));
  assert.deepEqual(long, [`${at}: long-paragraph at /blocks/1: the paragraph has 200 words, more than 150; split it`]);

  const roomy = await call(['lint', '--max-words', '250', at]);
  assert.doesNotMatch(roomy.stdout, /long-paragraph/);
  const tight = await call(['lint', '--max-words=20', '--json', at]);
  assert.match(JSON.parse(tight.stdout).find((p) => p.rule === 'long-paragraph').message, /200 words, more than 20/);
});

test('lint flags alt text that is a file name or path, not alt text in words', async () => {
  const r = await call(['lint', '--json', file()]);
  const alt = JSON.parse(r.stdout).filter((p) => p.rule === 'alt-filename');
  assert.deepEqual(alt.map((p) => p.path), ['/blocks/2', '/blocks/3']);
  assert.match(alt[0].message, /IMG_1234\.jpg is a file name; say what the image shows/);
  assert.match(alt[1].message, /\.\/img\/hero\.png/);
});

test('alt-filename leaves one word with a slash (N/A, AC/DC, 24/7) alone but still flags a path', () => {
  const blocks = ['N/A', 'AC/DC', '24/7', './img/hero.png', 'img/IMG_1234'].map(image);
  const alt = lint(blocks).filter((p) => p.rule === 'alt-filename');
  assert.deepEqual(alt.map((p) => p.path), ['/blocks/3', '/blocks/4']);
});

test('--ignore leaves both rules out; --max-words under 20 or not a number is a usage error', async () => {
  const at = file();
  const quiet = await call(['lint', '--ignore', 'long-paragraph,alt-filename', at]);
  assert.equal(quiet.status, 0, quiet.stdout + quiet.stderr);
  assert.equal(quiet.stdout, '');

  for (const bad of ['5', '19', 'many', '1.5']) {
    const r = await call(['lint', '--max-words', bad, at]);
    assert.equal(r.status, 2, bad);
    assert.match(r.stderr, /--max-words takes a whole number from 20/);
  }

  const nope = await call(['lint', '--ignore', 'nope', at]);
  assert.equal(nope.status, 2);
  assert.match(nope.stderr, /long-paragraph, alt-filename/);
});

test('--fix leaves a long paragraph and a file-name alt as they are', async () => {
  const r = await call(['lint', '--fix'], JSON.stringify(doc));
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout), doc);
  assert.match(r.stderr, /long-paragraph at \/blocks\/1/);
  assert.match(r.stderr, /alt-filename at \/blocks\/2/);
});
