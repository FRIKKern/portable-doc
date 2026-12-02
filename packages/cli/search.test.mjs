import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { sectionsOf } from './search-index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const docs = {
  'start.json': [
    { type: 'paragraph', text: 'A short tour of the tools.' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', text: 'Run npm install portable-doc to add the CLI to your project.' },
    { type: 'heading', level: 2, text: 'Write a doc' },
    { type: 'paragraph', text: 'Open the editor and start typing.' },
  ],
  'faq.json': [
    { type: 'heading', level: 2, text: 'Upgrading' },
    { type: 'paragraph', text: 'When a newer release is out, install it again from the CLI.' },
    { type: 'heading', level: 2, text: 'Kafé' },
    { type: 'paragraph', text: 'The harbour café opens at six.' },
  ],
  'cafe.json': [
    { type: 'heading', level: 2, text: 'Visiting' },
    { type: 'paragraph', text: 'Boats tie up at the fuel dock.' },
  ],
};
for (const [name, blocks] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify({ blocks }));
const start = path.join(dir, 'start.json');
const faq = path.join(dir, 'faq.json');

test('search ranks the section titled Install first for install cli, with its #anchor, heading, score and marked snippet', async () => {
  const r = await call(['search', 'install cli', dir]);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 2, r.stdout);
  const [where, score, heading, snip] = lines[0].split('  ');
  assert.deepEqual([where, heading, snip], [`${start}#install`, 'Install', 'Run npm **install** portable-doc to add the **CLI** to your project.']);
  assert.match(score, /^\d+\.\d\d$/);
  assert.ok(lines[1].startsWith(`${faq}#upgrading  `), lines[1]);
});

test('search --json gives rows with block paths, and --limit 1 prints one row', async () => {
  const r = await call(['search', '--json', '--limit', '1', 'install cli', dir]);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.equal(rows.length, 1);
  assert.deepEqual({ ...rows[0], score: typeof rows[0].score }, {
    file: start,
    anchor: 'install',
    heading: 'Install',
    path: '/blocks/1',
    score: 'number',
    snippet: 'Run npm **install** portable-doc to add the **CLI** to your project.',
    blocks: ['/blocks/2'],
  });
  const text = await call(['search', '--limit', '1', 'install cli', dir]);
  assert.equal(text.stdout.split('\n').filter(Boolean).length, 1);
});

test('accents and case fold: cafe finds café, KAFÉ and kafe find the Kafé section', async () => {
  for (const words of ['cafe', 'KAFÉ kafe']) {
    const r = await call(['search', '--json', words, dir]);
    assert.equal(r.status, 0, r.stderr);
    const rows = JSON.parse(r.stdout);
    assert.ok(rows.some((x) => x.file === faq && x.anchor === 'kafé'), words);
  }
  const r = await call(['search', '--json', 'cafe', dir]);
  assert.equal(JSON.parse(r.stdout)[0].snippet, 'The harbour **café** opens at six.');
});

test('stop words do not rank, words nowhere exit 1, and a bad call exits 2', async () => {
  assert.equal((await call(['search', 'how do I install the cli', dir])).stdout, (await call(['search', 'install cli', dir])).stdout);
  assert.deepEqual([(await call(['search', 'anchorage', dir])).status, (await call(['search', 'anchorage', dir])).stdout], [1, '']);
  for (const args of [['search', 'the og', dir], ['search', 'install'], ['search', 'install', '-'], ['search', '--limit', '0', 'install', dir]]) {
    assert.equal((await call(args)).status, 2, args.join(' '));
  }
});

test('blocks before the first heading make their own section, and a block that holds a heading is split at it', () => {
  const s = sectionsOf([
    { type: 'paragraph', text: 'Intro words.' },
    { type: 'callout', tone: 'info', slots: { body: [{ type: 'heading', level: 3, text: 'Inside' }, { type: 'paragraph', text: 'Under it.' }] } },
  ]);
  assert.deepEqual(
    s.map((x) => [x.heading, x.anchor, x.blocks.map((b) => b.text)]),
    [
      [null, null, ['Intro words.']],
      ['Inside', 'inside', ['Under it.']],
    ],
  );
});
