// SPDX-License-Identifier: Apache-2.0
// stats and report show each doc's use of portable-doc.json's size budget as a percent, counted as
// check counts it: a doc's words and minutes, with --sections each section's, a paths folder's own
// limits for the docs under it, and --near listing only those close to failing check. No budget, no
// column. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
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

const words = (n) => Array.from({ length: n }, () => 'boat').join(' ');
const paragraph = (n) => ({ type: 'paragraph', content: [{ type: 'text', value: words(n) }] });
const heading = (text) => ({ type: 'heading', level: 2, content: [{ type: 'text', value: text }] });
const full = { title: 'Full', blocks: [paragraph(950)] };
const half = { title: 'Half', blocks: [paragraph(500)] };
// 600 words: an intro of 50, Setup of 450 (heading included) at /blocks/1, Notes of 100 at /blocks/3.
const guide = { title: 'Guide', blocks: [paragraph(50), heading('Setup'), paragraph(449), heading('Notes'), paragraph(99)] };

/** A temp git root holding `files` (name to JSON value) and, unless `config` is null, a portable-doc.json of it. */
function repo(files, config) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'budget-usage-')));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  if (config !== null) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

const FULL = path.join('content', 'full.json');
const HALF = path.join('content', 'half.json');

test('with docWords 1000, a 950-word doc shows 95 percent and is listed by --near 90; a 500-word doc shows 50 and is not', async () => {
  const dir = repo({ [FULL]: full, [HALF]: half }, { budget: { docWords: 1000 } });
  const text = await call(dir, ['stats', 'content']);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.split('\n');
  assert.ok(lines.find((l) => l.startsWith(`${FULL}:`)).endsWith(', 950 words, 0 headings, 0 links, 0 images, 5 min read, budget words 95%'), text.stdout);
  assert.ok(lines.find((l) => l.startsWith(`${HALF}:`)).endsWith(', budget words 50%'), text.stdout);
  assert.ok(!lines.find((l) => l.startsWith('total:')).includes('budget'), 'the total line has no budget');

  const near = await call(dir, ['stats', '--near', '90', 'content']);
  assert.equal(near.status, 0, near.stderr);
  assert.equal(near.stdout, `${FULL}: 95% of its budget: words 95%\n`);
  assert.equal((await call(dir, ['stats', 'content', '--near'])).stdout, near.stdout, 'a bare --near is 90');
  assert.equal((await call(dir, ['stats', '--near', '96', 'content'])).stdout, 'no doc is at or over 96% of its budget\n');

  const json = await call(dir, ['stats', '--json', '--near', '50', 'content']);
  assert.deepEqual(JSON.parse(json.stdout), {
    near: 50,
    docs: [
      { file: FULL, percent: 95, budget: { words: 95, minutes: null, sections: [] } },
      { file: HALF, percent: 50, budget: { words: 50, minutes: null, sections: [] } },
    ],
  });
  assert.deepEqual(JSON.parse((await call(dir, ['stats', '--json', FULL])).stdout).budget, { words: 95, minutes: null });
  const csv = (await call(dir, ['stats', '--csv', 'content'])).stdout.split('\r\n');
  assert.equal(csv[0], 'file,words,minutes,blocks,headings,links,images,budget_words,budget_minutes');
  assert.ok(csv.includes(`${FULL},950,5,1,0,0,0,95,`), csv.join('\n'));
});

test('--sections shows each section\'s share of sectionWords, and --near lists a doc for a section close to its limit', async () => {
  const dir = repo({ 'guide.json': guide }, { budget: { docWords: 1000, sectionWords: 500 } });
  const text = await call(dir, ['stats', '--sections', 'guide.json']);
  assert.equal(text.status, 0, text.stderr);
  assert.deepEqual(text.stdout.split('\n').slice(1), [
    '  (intro): 50 words, 1 min read, 1 block, budget words 10%',
    '  Setup: 450 words, 2 min read, 2 blocks, budget words 90%',
    '  Notes: 100 words, 1 min read, 2 blocks, budget words 20%',
    '',
  ]);
  assert.ok(text.stdout.split('\n')[0].endsWith(', budget words 60%'), text.stdout);
  const json = JSON.parse((await call(dir, ['stats', '--json', '--sections', 'guide.json'])).stdout);
  assert.deepEqual(json.budget, {
    words: 60,
    minutes: null,
    sections: [
      { heading: null, path: '/blocks/0', words: 10, minutes: null },
      { heading: 'Setup', path: '/blocks/1', words: 90, minutes: null },
      { heading: 'Notes', path: '/blocks/3', words: 20, minutes: null },
    ],
  });
  // The doc is at 60%, its Setup section at 90%: --near 90 lists the doc, naming the section.
  assert.equal((await call(dir, ['stats', '--near', '90', 'guide.json'])).stdout, 'guide.json: 90% of its budget: words 60%\n  Setup at /blocks/1: words 90%\n');
});

test('a reference/ paths override changes the limit for a doc under it, in stats and report', async () => {
  const dir = repo({ [FULL]: full, 'reference/full.json': full }, { budget: { docWords: 1000, paths: { 'reference/': { docWords: 2000 } } } });
  const text = (await call(dir, ['stats', 'content', 'reference'])).stdout.split('\n');
  assert.ok(text.find((l) => l.startsWith(`${FULL}:`)).endsWith(', budget words 95%'), text.join('\n'));
  assert.ok(text.find((l) => l.startsWith(`${path.join('reference', 'full.json')}:`)).endsWith(', budget words 47%'), text.join('\n'));
  assert.equal((await call(dir, ['stats', '--near', '90', 'content', 'reference'])).stdout, `${FULL}: 95% of its budget: words 95%\n`);

  const report = await call(dir, ['report', '--json', 'content', 'reference']);
  assert.equal(report.status, 0, report.stderr);
  const budgets = Object.fromEntries(JSON.parse(report.stdout).docs.map((d) => [d.file, d.budget.words]));
  assert.deepEqual(budgets, { [FULL]: 95, [path.join('reference', 'full.json')]: 47 });
  assert.match((await call(dir, ['report', 'content'])).stdout, /<p>Budget: words 95%<\/p>/);
});

test('with no budget configured, stats and report add no budget, and --near is a usage error', async () => {
  for (const config of [null, { exclude: ['drafts/**'] }]) {
    const dir = repo({ [FULL]: full }, config);
    const text = await call(dir, ['stats', '--sections', FULL]);
    assert.equal(text.status, 0, text.stderr);
    assert.ok(!text.stdout.includes('budget'), text.stdout);
    assert.equal(Object.hasOwn(JSON.parse((await call(dir, ['stats', '--json', FULL])).stdout), 'budget'), false);
    assert.equal((await call(dir, ['stats', '--csv', FULL])).stdout.split('\r\n')[0], 'file,words,minutes,blocks,headings,links,images');
    assert.equal(Object.hasOwn(JSON.parse((await call(dir, ['report', '--json', 'content'])).stdout).docs[0], 'budget'), false);
    const near = await call(dir, ['stats', '--near', '90', FULL]);
    assert.equal(near.status, 2);
    assert.match(near.stderr, /--near needs a budget in portable-doc\.json/);
  }
  // --no-config leaves a budget out as if it were not there.
  const dir = repo({ [FULL]: full }, { budget: { docWords: 1000 } });
  assert.ok(!(await call(dir, ['stats', '--no-config', FULL])).stdout.includes('budget'));
});
