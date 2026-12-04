// SPDX-License-Identifier: Apache-2.0
// date-format: with portable-doc.json's lint.dateFormat, a date in a doc's words in another form is named;
// one whose day and month are both 12 or less is named as read two ways and never fixed; lint --fix writes
// the rest in the team's form, marks kept, a long form's month in meta.lang; code, links and due: dates are
// left alone; off without lint.dateFormat; the scan is linear in the text; MCP lint with that config agrees.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { dateProblems } from './lint-dates.js';
import { fixDoc } from './lint-fix-core.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const doc = () => ({
  blocks: [
    para('Ships on 25/12/2026, not ', text('Dec 4, 2026', ['bold']), '.'),
    para('Maybe on 04/12/2026.'),
    { type: 'code', lang: 'text', value: 'built 25/12/2026' },
    para('Run ', text('25/12/2026', ['code']), ' or read ', { type: 'link', href: 'https://example.com/', children: [text('25/12/2026')] }, '.'),
  ],
});
const iso = { lint: { dateFormat: 'iso' } };

/** The CLI's reply to `args`, run in a temp git root holding doc.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'date-format-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '', dir };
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

test('with lint.dateFormat iso, 25/12/2026 and Dec 4, 2026 are named with their ISO form, 04/12/2026 as read two ways, code and links left alone', async () => {
  const r = await cli(iso, ['lint', 'doc.json', '--json', '--only', 'date-format']);
  assert.equal(r.status, 1, r.stderr);
  const problems = JSON.parse(r.stdout);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/0', '/blocks/1']);
  assert.match(problems[0].message, /^the date "25\/12\/2026" is not in the team's form \(lint\.dateFormat iso, as 2026-12-04\); write "2026-12-25"$/);
  assert.match(problems[1].message, /^the date "Dec 4, 2026" .*; write "2026-12-04"$/);
  assert.match(problems[2].message, /^the date "04\/12\/2026" could be 4 December or 12 April; write it in the team's form/);
});

test('lint --fix writes the two that read one way only, the bold mark kept, and leaves 04/12/2026 to the writer', async () => {
  const r = await cli(iso, ['lint', 'doc.json', '--fix', '--write', '--only', 'date-format']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /doc\.json: fixed date-format at \/blocks\/0: 25\/12\/2026 -> 2026-12-25\n/);
  assert.match(r.stderr, /doc\.json: fixed date-format at \/blocks\/0: Dec 4, 2026 -> 2026-12-04\n/);
  assert.match(r.stdout, /date-format at \/blocks\/1: the date "04\/12\/2026" could be/);
  const fixed = JSON.parse(fs.readFileSync(path.join(r.dir, 'doc.json'), 'utf8'));
  assert.deepEqual(fixed.blocks[0], para('Ships on 2026-12-25, not ', text('2026-12-04', ['bold']), '.'));
  assert.deepEqual(fixed.blocks.slice(1), doc().blocks.slice(1));
});

test('without lint.dateFormat the rule is off, and a form it does not know is a usage error', async () => {
  const off = await cli(null, ['lint', 'doc.json', '--json', '--only', 'date-format']);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(JSON.parse(off.stdout), []);
  assert.deepEqual(lint(doc().blocks).filter((p) => p.rule === 'date-format'), []);
  const bad = await cli({ lint: { dateFormat: 'yyyy-mm-dd' } }, ['lint', 'doc.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint\.dateFormat" must be one of "iso", "long", "us-long", "dmy", "dmy-dot", "mdy"/);
});

test('with long, the fix writes the month in meta.lang (desember for nb), English when Intl does not know it; due: dates stay', () => {
  const fix = (lang, words) => {
    const blocks = [para(words)];
    fixDoc(blocks, new Set(), undefined, undefined, false, undefined, { format: 'long', lang });
    return blocks[0].content[0].value;
  };
  assert.equal(fix('nb', 'Frist 2026-12-25.'), 'Frist 25 desember 2026.');
  assert.equal(fix('en', 'By 12/25/2026.'), 'By 25 December 2026.');
  assert.equal(fix('not a tag!', 'By 2026-12-25.'), 'By 25 December 2026.');
  assert.deepEqual(lint([para('Ship it due:2026-12-04, 4 December 2026.')], String, { dateFormat: 'long' }), []);
  // The team's own numeric order reads 04/12/2026 one way; 12/04/26 has no century to write.
  assert.deepEqual(dateProblems([para('On 04/12/2026.')], 'dmy'), []);
  assert.match(dateProblems([para('On 12/04/26.')], 'iso')[0].message, /has a two-digit year/);
});

test('a 1 MB run of digits and slashes is scanned in linear time and holds no date', () => {
  const run = [para('12/'.repeat(350000))];
  assert.deepEqual(underBudget(1500, () => dateProblems(run, 'iso')), []);
});

test('MCP lint with lint.dateFormat in its config gives what the CLI gives, and fix writes the same dates', async () => {
  const { problems } = (await callTool({}, 'lint', { doc: doc(), config: iso, only: ['date-format'] })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), JSON.parse((await cli(iso, ['lint', 'doc.json', '--json', '--only', 'date-format'])).stdout), 'MCP adds each row its severity and its rule\'s uri');
  const reply = (await callTool({}, 'lint', { doc: doc(), config: iso, only: ['date-format'], fix: true })).structuredContent;
  assert.deepEqual(reply.fixed, [
    { rule: 'date-format', path: '/blocks/0', before: '25/12/2026', after: '2026-12-25' },
    { rule: 'date-format', path: '/blocks/0', before: 'Dec 4, 2026', after: '2026-12-04' },
  ]);
  assert.deepEqual(reply.problems.map((p) => p.path), ['/blocks/1']);
});
