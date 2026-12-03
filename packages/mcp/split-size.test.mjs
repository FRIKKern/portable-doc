// SPDX-License-Identifier: Apache-2.0
// The split tool's max_words and max_minutes cut a doc into the parts split --max-words cuts it into.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

async function cli(args, doc) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** The rows split --dry-run --json lists for `doc` with `flags`, each file by its name. */
async function dryRun(doc, flags) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-split-size-'));
  try {
    const r = await cli(['split', '-', '-o', path.join(dir, 'parts'), ...flags, '--dry-run', '--json'], doc);
    assert.equal(r.status, 0, r.stderr);
    return { rows: JSON.parse(r.stdout).map((row) => ({ name: path.basename(row.file), blocks: row.blocks })), stderr: r.stderr };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const heading = (value, level = 2) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const para = (n) => ({ type: 'paragraph', content: [{ type: 'text', value: Array.from({ length: n }, (_, i) => `word${i}`).join(' ') }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see foxtrot', marks: [{ type: 'link', href }] }] });
const hrefs = (doc) => doc.blocks.filter((b) => b.content?.[0]?.marks).map((b) => b.content[0].marks[0].href);
const NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'];
const six = { title: 'Guide', blocks: NAMES.flatMap((n, i) => (i === 0 ? [heading(n), linked('#foxtrot'), para(300)] : [heading(n), para(300)])) };
const rows = (parts) => parts.map((p) => ({ name: p.name, blocks: p.doc.blocks.length }));

test('split takes max_words and max_minutes, described, beside its other arguments', () => {
  const { inputSchema, description } = TOOLS.find((t) => t.name === 'split');
  assert.equal(inputSchema.properties.max_words.minimum, 50);
  assert.equal(inputSchema.properties.max_minutes.minimum, 1);
  assert.match(description, /max_words/);
});

test('six 300-word sections with max_words 700 give the three parts split --max-words 700 cuts, the link moved', async () => {
  const before = structuredClone(six);
  const { parts, warnings, index } = (await callTool({}, 'split', { doc: six, max_words: 700 })).structuredContent;
  const cut = await dryRun(six, ['--max-words', '700']);
  assert.equal(parts.length, 3);
  assert.deepEqual(rows(parts), cut.rows);
  assert.deepEqual(parts.map((p) => p.name), ['01-alpha.json', '02-charlie.json', '03-echo.json']);
  assert.deepEqual(parts.map((p) => p.title), ['Guide — Alpha', 'Guide — Charlie', 'Guide — Echo']);
  assert.deepEqual(hrefs(parts[0].doc), ['./03-echo.json#foxtrot']);
  assert.deepEqual(warnings, []);
  assert.equal(index, undefined);
  for (const p of parts) assert.deepEqual(validate(p.doc), { ok: true }, p.name);
  assert.deepEqual(six, before, 'the doc sent is not changed');
  // max_minutes 3 is 690 words, the same three parts; given beside max_words 2000, the smaller holds.
  assert.deepEqual(rows((await callTool({}, 'split', { doc: six, max_minutes: 3 })).structuredContent.parts), cut.rows);
  assert.deepEqual(rows((await callTool({}, 'split', { doc: six, max_minutes: 3, max_words: 2000 })).structuredContent.parts), cut.rows);
  const indexed = (await callTool({}, 'split', { doc: six, max_words: 700, index: true, keep_links: true })).structuredContent;
  assert.equal(indexed.index.title, 'Guide');
  assert.deepEqual(hrefs(indexed.parts[0].doc), ['#foxtrot']);
});

test('a 2,000-word section with subsections is split at them, as split --max-words splits it', async () => {
  const doc = { blocks: [heading('Short'), para(100), heading('Big'), para(150), heading('One', 3), para(900), heading('Two', 3), para(900)] };
  const { parts, warnings } = (await callTool({}, 'split', { doc, max_words: 1000 })).structuredContent;
  assert.deepEqual(rows(parts), (await dryRun(doc, ['--max-words', '1000'])).rows);
  assert.deepEqual(parts.map((p) => p.name), ['01-short.json', '02-one.json', '03-two.json']);
  assert.deepEqual(parts[0].doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'paragraph']);
  assert.deepEqual(warnings, []);
});

test('a section with no subheading to cut at is kept whole and named in warnings, as split names it on stderr', async () => {
  const doc = { blocks: [heading('Small'), para(40), heading('Huge'), para(800)] };
  const { parts, warnings } = (await callTool({}, 'split', { doc, max_words: 500 })).structuredContent;
  const cut = await dryRun(doc, ['--max-words', '500']);
  assert.deepEqual(rows(parts), cut.rows);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^"Huge" has 801 words, over the 500-word budget, and no subheading to cut at; kept whole as one part$/);
  assert.match(cut.stderr, /"Huge" has 801 words, over the 500-word budget/);
});

test('max_words under 50, a max_minutes under 1, or no blocks is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'split', { doc: six, max_words: 10 }), invalid(/max_words must be a whole number from 50/));
  await assert.rejects(callTool({}, 'split', { doc: six, max_words: 700.5 }), invalid(/max_words must be a whole number from 50/));
  await assert.rejects(callTool({}, 'split', { doc: six, max_minutes: 0 }), invalid(/max_minutes must be a whole number from 1/));
  await assert.rejects(callTool({}, 'split', { doc: { blocks: [] }, max_words: 700 }), invalid(/no blocks to split/));
});
