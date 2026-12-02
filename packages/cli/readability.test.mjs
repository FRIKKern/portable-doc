// stats --readability: sentences, sentence length and a Flesch (English) or LIX (other languages)
// score per doc and per section, prose only, in the text, JSON, CSV and Markdown forms.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { readability, sentencesOf, syllables } from './readability.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const para = (text) => ({ type: 'paragraph', text });
// 2 sentences of 6 one-syllable words: Flesch 206.835 - 1.015 * 6 - 84.6 * 1 = 116.145.
const CAT = 'The cat sat on the mat. The dog ran to the park.';
// 2 sentences of 5 words, 21 syllables by the vowel-group rule: 206.835 - 1.015 * 5 - 84.6 * 2.1 = 24.1.
const WRITER = 'Readability matters for every writer. Short sentences help the reader.';
const CODE = { type: 'code', language: 'sh', value: 'echo one. echo two. echo three. echo four.' };

test('a known English paragraph gives its Flesch reading ease within 1', () => {
  const cat = readability([para(CAT)]);
  assert.equal(cat.measure, 'Flesch');
  assert.equal(cat.sentences, 2);
  assert.ok(Math.abs(cat.score - 116.1) <= 1, String(cat.score));
  assert.ok(Math.abs(readability([para(WRITER)], 'en-GB').score - 24.1) <= 1);
  assert.deepEqual([syllables('readability'), syllables('make'), syllables('people'), syllables('the')], [5, 1, 2, 1]);
  assert.deepEqual(sentencesOf('One two. "Three four!" Five\n- six seven'), ['One two.', '"Three four!"', 'Five', 'six seven']);
});

test('a Norwegian doc gets LIX: words a sentence plus the share of words over 6 letters', () => {
  // 8 words in 2 sentences, 1 long word (Havnefogden): 8 / 2 + 100 * 1 / 8 = 16.5.
  const r = readability([para('Havnefogden åpner havna. Vi seiler i morgen tidlig.')], 'nb');
  assert.deepEqual(r, { sentences: 2, averageWords: 4, longestWords: 5, longestPath: '/blocks/0', measure: 'LIX', score: 16.5 });
});

test('code, terminal, table and equation blocks and headings are not counted', () => {
  const blocks = [
    { type: 'heading', level: 2, text: 'A heading is not a sentence' },
    CODE,
    { type: 'terminal', value: 'ls. pwd. cd.' },
    { type: 'table', rows: [['A cell. Another.', 'More.']] },
    { type: 'equation', value: 'a = b. c = d.' },
    para(CAT),
  ];
  const r = readability(blocks);
  assert.equal(r.sentences, 2);
  assert.equal(r.longestPath, '/blocks/5');
  assert.deepEqual(readability([CODE]), { sentences: 0, averageWords: 0, longestWords: 0, longestPath: null, measure: 'Flesch', score: null });
});

test('stats --readability prints the counts per doc and per section, in text, JSON, CSV and Markdown', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-readability-'));
  const file = path.join(dir, 'harbour.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [para(CAT), { type: 'heading', level: 2, text: 'Tides' }, para(WRITER), CODE] }));
  // The doc: 4 sentences, 22 words, 33 syllables: 206.835 - 1.015 * 5.5 - 84.6 * 1.5 = 74.35.
  const doc = ', 4 sentences, 5.5 words a sentence, longest 6 at /blocks/0, Flesch 74.4';

  const text = await call(['stats', '--readability', '--sections', file]);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.split('\n');
  assert.ok(lines[0].endsWith(doc), lines[0]);
  assert.ok(lines[1].startsWith('  (intro): ') && lines[1].endsWith(', 2 sentences, 6 words a sentence, longest 6 at /blocks/0, Flesch 116.1'), lines[1]);
  assert.ok(lines[2].startsWith('  Tides: ') && lines[2].endsWith(', 2 sentences, 5 words a sentence, longest 5 at /blocks/2, Flesch 24.1'), lines[2]);

  const json = JSON.parse((await call(['stats', '--readability', '--sections', '--json', file])).stdout);
  assert.deepEqual(json.readability, { sentences: 4, averageWords: 5.5, longestWords: 6, longestPath: '/blocks/0', measure: 'Flesch', score: 74.4 });
  assert.deepEqual(json.sections[1].readability, { sentences: 2, averageWords: 5, longestWords: 5, longestPath: '/blocks/2', measure: 'Flesch', score: 24.1 });

  const csv = (await call(['stats', '--readability', '--csv', file])).stdout.split('\r\n');
  assert.equal(csv[0], 'file,words,minutes,blocks,headings,links,images,sentences,average_words,longest_words,longest_path,measure,score');
  assert.ok(csv[1].endsWith(',4,5.5,6,/blocks/0,Flesch,74.4'), csv[1]);

  const md = (await call(['stats', '--readability', '--markdown', file])).stdout.split('\n');
  assert.ok(md[0].endsWith('| Sentences | Words a sentence | Longest | Score |'), md[0]);
  assert.ok(md[2].endsWith('| 4 | 5.5 | 6 at /blocks/0 | Flesch 74.4 |'), md[2]);

  const plain = await call(['stats', file]);
  assert.ok(!plain.stdout.includes('sentence'), plain.stdout);
});
