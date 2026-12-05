// SPDX-License-Identifier: Apache-2.0
// lint's footnote-overuse: a section citing more than lint.maxNotesPerHundredWords footnotes per 100 words (default 1), and a
// note of more than lint.maxNoteWords words (default 80) or longer than the block citing it; off until
// lint.footnoteOveruse, not fixable, and the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const ON = { lint: { footnoteOveruse: true } };
const WORDS = ['boats', 'leave', 'the', 'harbour', 'at', 'high', 'water'];
// `n` words of plain prose, no word twice in a row.
const prose = (n) => Array.from({ length: n }, (_, i) => WORDS[i % WORDS.length]).join(' ');
const heading = (words) => ({ type: 'heading', level: 2, content: [{ type: 'text', value: words }] });
const para = (words) => ({ type: 'paragraph', content: [{ type: 'text', value: words }] });
const notes = (...texts) => ({ type: 'footnote', notes: texts.map((text) => ({ text })) });
const ours = (problems) => problems.filter((p) => p.rule === 'footnote-overuse');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** The CLI's `lint --json` footnote-overuse problems for the doc `blocks`, with `config` as its portable-doc.json, in a temp git root. */
async function cli(blocks, config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'footnote-overuse-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify({ blocks }));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', '--json'], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return ours(JSON.parse(r.stdout));
}

const mcp = async (blocks, config) => ours((await callTool({}, 'lint', { doc: { blocks }, ...(config ? { config } : {}) })).structuredContent.problems);

// A 200-word section citing four short notes, one per 50-word paragraph.
const FOUR = [heading('Tides'), ...[1, 2, 3, 4].map((n) => para(`${prose(50)}.[${n}]`)), notes('Spring tides.', 'Neap tides.', 'The office.', 'The pier.')];
// The same 200 words citing one note.
const ONE = [heading('Tides'), para(`${prose(50)}.[1]`), para(prose(50)), para(prose(50)), para(prose(50)), notes('Spring tides.')];

test('a 200-word section with four notes is named at its heading; one with one note is not; not fixable', async () => {
  const problems = await cli(FOUR, ON);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0']);
  assert.match(problems[0].message, /^the section "Tides" cites 4 footnotes in 200 words, more than 1 per 100 words; most readers skip footnotes and email and chat formats show them badly; move the content into the text or an expandable$/);
  assert.deepEqual(await cli(ONE, ON), []);
  assert.deepEqual(await cli(FOUR, { lint: { footnoteOveruse: true, maxNotesPerHundredWords: 2 } }), []);
  assert.equal(LINT_FIXABLE.has('footnote-overuse'), false);
});

test('a 120-word note is named at the footnote block; lint.maxNoteWords 150 leaves only its length against the paragraph', async () => {
  const blocks = [heading('Tides'), para(`${prose(30)}.[1]`), notes(prose(120))];
  const problems = await cli(blocks, ON);
  assert.deepEqual(problems.map((p) => [p.path, p.message.split(';')[0]]), [['/blocks/2', 'note 1 has 120 words, more than 80']]);
  const longer = await cli(blocks, { lint: { footnoteOveruse: true, maxNoteWords: 150 } });
  assert.deepEqual(longer.map((p) => p.message.split(';')[0]), ['note 1 has 120 words, more than the 30 of the block citing it']);
});

test('a note longer than its 20-word citing paragraph is named; one shorter is not', async () => {
  const problems = await cli([para(`${prose(20)}.[1] ${prose(5)}.[2]`), para(`${prose(40)}.[3]`), notes(prose(30), prose(3), prose(30))], { lint: { footnoteOveruse: true, maxNotesPerHundredWords: 5 } });
  assert.deepEqual(problems.map((p) => [p.path, p.message.split(';')[0]]), [['/blocks/2', 'note 1 has 30 words, more than the 25 of the block citing it']]);
  const short = await cli([para(`${prose(20)}.[1]`), notes(prose(30))], ON);
  assert.deepEqual(short.map((p) => p.message.split(';')[0]), ['note 1 has 30 words, more than the 20 of the block citing it']);
});

test('bad lint.maxNotesPerHundredWords, lint.maxNoteWords and lint.footnoteOveruse values are named', async () => {
  for (const [key, value, says] of [['maxNotesPerHundredWords', 0, /"lint\.maxNotesPerHundredWords" must be a number from 0\.1 to 20/], ['maxNoteWords', 5, /"lint\.maxNoteWords" must be a whole number from 10 to 1000/], ['footnoteOveruse', 'yes', /"lint\.footnoteOveruse" must be true or false/]]) {
    const e = await callTool({}, 'lint', { doc: { blocks: [] }, config: { lint: { footnoteOveruse: true, [key]: value } } }).then(() => null, (err) => err);
    assert.match(e?.message ?? '', says, `${key} ${value}`);
  }
});

test('off by default and with lint.footnoteOveruse false; lint.severity off silences it', async () => {
  assert.deepEqual(await cli(FOUR), []);
  assert.deepEqual(await cli(FOUR, { lint: { footnoteOveruse: false } }), []);
  assert.deepEqual(await cli(FOUR, { lint: { footnoteOveruse: true, severity: { 'footnote-overuse': 'off' } } }), []);
  assert.deepEqual(ours(lint(FOUR)), []);
  assert.deepEqual(await mcp(FOUR), []);
});

test('MCP lint gives the CLI\'s rows, both kinds and the limits too', async () => {
  const blocks = [...FOUR.slice(0, -1), heading('Boats'), para(`${prose(20)}.[5]`), notes('Spring tides.', 'Neap tides.', 'The office.', 'The pier.', prose(90))];
  const fromCli = await cli(blocks, ON);
  assert.deepEqual(fromCli.map((p) => p.path), ['/blocks/0', '/blocks/7']);
  assert.deepEqual((await mcp(blocks, ON)).map(row), fromCli.map(row));
  assert.deepEqual(await mcp(blocks, { lint: { footnoteOveruse: true, maxNotesPerHundredWords: 2, maxNoteWords: 100 } }).then((rows) => rows.map((p) => p.message.split(';')[0])), ['note 5 has 90 words, more than the 20 of the block citing it']);
});
