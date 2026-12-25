// SPDX-License-Identifier: Apache-2.0
// portable-doc faq --from: a question and answer CSV as a grouped FAQ doc, answers read as Markdown.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { main } from './index.js';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-faq-')));
const work = path.join(root, 'work');
const was = process.cwd();
before(() => {
  fs.mkdirSync(work);
  process.chdir(work);
});
after(() => {
  process.chdir(was);
  fs.rmSync(root, { recursive: true, force: true });
});

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['faq', ...args], io);
  return r;
}

// Synthetic: four questions in two groups, one asked twice, one with no answer.
const CSV = [
  'Question,Answer,Topic',
  'How do I book a berth?,"Use the [booking page](https://example.com/berths).",Berths',
  '  When is the fuel dock open?  ,"- Weekdays 8 to 18\n- Weekends 10 to 16",Fuel',
  'How do I book a berth?,Or call the harbour office.,Berths',
  'Can I pay by card?,,Fuel',
  'Is there diesel?,Yes.,Fuel',
].join('\n');

const words = (b) => (typeof b.text === 'string' ? b.text : JSON.stringify(b));
const has = (value, pred) => JSON.stringify(value).includes(pred);

test('a CSV of questions, answers and groups writes a faq doc with two groups, questions under them and Markdown answers', async () => {
  fs.writeFileSync('faq.csv', CSV);
  const r = await call(['--from', 'faq.csv', '-o', 'faq.json', '--group-col', 'topic']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /faq\.json: 3 questions, written/);
  const doc = JSON.parse(fs.readFileSync('faq.json', 'utf8'));
  assert.equal(doc.meta.kind, 'faq');
  const heads = doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, words(b)]);
  assert.deepEqual(heads, [[1, 'Frequently asked questions'], [2, 'Berths'], [3, 'How do I book a berth?'], [2, 'Fuel'], [3, 'When is the fuel dock open?'], [3, 'Is there diesel?']]);
  // The first answer keeps its link; the second is a list of two items.
  const at = (title) => doc.blocks.findIndex((b) => b.type === 'heading' && words(b) === title);
  const berth = doc.blocks.slice(at('How do I book a berth?') + 1, at('Fuel'));
  assert.ok(has(berth, 'https://example.com/berths'), JSON.stringify(berth));
  assert.ok(berth.some((b) => b.type === 'paragraph' && has(b, 'booking page')));
  const fuel = doc.blocks[at('When is the fuel dock open?') + 1];
  assert.equal(fuel.type, 'list', JSON.stringify(fuel));
  assert.equal(fuel.items.length, 2);
});

test('a question asked twice is merged into the first with a note; a row with no answer is skipped and named', async () => {
  fs.writeFileSync('faq.csv', CSV);
  const r = await call(['--from', 'faq.csv', '--group-col', 'Topic']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.blocks.filter((b) => b.type === 'heading' && words(b) === 'How do I book a berth?').length, 1);
  assert.match(r.stderr, /line 5: "How do I book a berth\?" was asked at line 2 too; its answer is added under the first/);
  assert.match(r.stderr, /line 6: "Can I pay by card\?" has no answer; the row is left out/);
  assert.ok(!has(doc.blocks, 'Can I pay by card?'));
  assert.ok(has(doc.blocks, 'Or call the harbour office.'));
});

test('without --group-col the questions are level-2 headings; named columns are used', async () => {
  fs.writeFileSync('qa.csv', 'Q,A\nWhere do I park?,By the gate.\n');
  const r = await call(['--from', 'qa.csv', '--question-col', 'q', '--answer-col', 'a']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, words(b)]), [[1, 'Frequently asked questions'], [2, 'Where do I park?']]);
  const missing = await call(['--from', 'qa.csv']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /no column named "question"; the columns: "Q", "A"/);
});

test('a CSV split at semicolons, as Excel saves it where the comma is the decimal sign, is read by its columns', async () => {
  fs.writeFileSync('norsk.csv', '\uFEFFSpørsmål;Svar\r\nHva koster en plass?;12,50 kroner, per døgn.\r\nHvor er dere?;"Ved kaia; bak skuret."\r\n');
  const r = await call(['--from', 'norsk.csv', '--question-col', 'spørsmål', '--answer-col', 'svar']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map(words), ['Frequently asked questions', 'Hva koster en plass?', 'Hvor er dere?']);
  assert.ok(has(doc.blocks, '12,50 kroner, per døgn.'));
  assert.ok(has(doc.blocks, 'Ved kaia; bak skuret.'));
});

test('a ../outside.csv path is refused and nothing is read or written', async () => {
  fs.writeFileSync(path.join(root, 'outside.csv'), CSV);
  const r = await call(['--from', '../outside.csv', '-o', 'out.json']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /outside\.csv.* is outside the folder/);
  assert.equal(fs.existsSync('out.json'), false);
});
