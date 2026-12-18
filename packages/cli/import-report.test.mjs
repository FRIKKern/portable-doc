// SPDX-License-Identifier: Apache-2.0
// import --report writes the doc back as readable Markdown and lists, by source line, what it changes
// or drops, under the notice that explains it; Markdown spellings of the same thing count as the same.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { readMarkdown } from '@portable-doc/text';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { hunkText, inline, noteReport, unitsOf } from './import-report.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-report-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const notes = path.join(tmp, 'notes');
const same = path.join(notes, 'same.md');
const lossy = path.join(notes, 'lossy.md');
// * bullets, setext headings, a wrapped line with a trailing space, _ emphasis and list numbers.
put(same, 'Title\n=====\n\nSome text that \nwraps _here_ and __there__.\n\n* one\n* two\n\nSub\n---\n\n1. a\n3. b\n');
put(lossy, [
  '# Report', //                                                     1
  '',
  'Intro.', //                                                       3
  '',
  '<table>', //                                                      5: kept as its words
  '<tr><td>Steps</td><td><ul><li>one</li><li>two</li></ul></td></tr>',
  '</table>',
  '',
  '{{< gist someone 123 >}}', //                                     9: an unknown shortcode, kept as typed
  '',
  'Term', //                                                        11: a definition list, read as a list of bold terms
  ': The meaning.',
  '',
  'Middle.', //                                                     14
  '',
  'See [the guide][g].', //                                         16: a reference link, written inline
  '',
  '[g]: https://example.com/guide',
  '',
].join('\n'));

test('a note with * bullets, setext headings and wrapped lines reports same', async () => {
  const r = await call(['import', same, '--report']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${same}: same\n`);
  const json = JSON.parse((await call(['import', same, '--report', '--json'])).stdout);
  assert.deepEqual(json, { file: same, same: true, hunks: [] });
  assert.equal((await call(['import', same, '--report', '--strict'])).status, 0);
});

test('a table holding a list, a definition list and a reference link are three hunks by line; the shortcode is none', async () => {
  const json = JSON.parse((await call(['import', lossy, '--report', '--json'])).stdout);
  assert.equal(json.file, lossy);
  assert.equal(json.same, false);
  assert.deepEqual(json.hunks.map((h) => [h.line, h.notice]), [[5, 'html_table_kept_as_text'], [11, null], [16, null]], JSON.stringify(json.hunks));
  assert.equal(json.hunks[0].before, '<table>\n<tr><td>Steps</td><td><ul><li>one</li><li>two</li></ul></td></tr>\n</table>');
  assert.match(json.hunks[0].after, /one two/);
  assert.equal(json.hunks[1].before, 'Term\n: The meaning.');
  assert.equal(json.hunks[2].before, 'See [the guide][g].\n[g]: https://example.com/guide');
  assert.match(json.hunks[2].after, /\[the guide\]\(https:\/\/example\.com\/guide\)/);

  const r = await call(['import', lossy, '--report']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.startsWith(`${lossy}: 3 changes\n  html_table_kept_as_text\n    line 5\n      - <table>\n`), r.stdout);
  assert.match(r.stdout, /\n {2}other\n {4}line 11\n {6}- Term\n {6}- : The meaning\.\n {6}\+ - \*\*Term\*\* The meaning\.\n {4}line 16\n/);
  assert.equal((await call(['import', lossy, '--report', '--strict'])).status, 1);
});

test('a folder gives one row per note, the hunks with --verbose, and --strict exits 1', async () => {
  const docs = path.join(tmp, 'docs');
  const r = await call(['import', notes, '-o', docs, '--report']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${lossy}: 3 changes\n${same}: same\n`);
  assert.ok(fs.existsSync(path.join(docs, 'lossy.json')) && fs.existsSync(path.join(docs, 'same.json')), 'the docs are written as usual');
  const verbose = await call(['import', notes, '-o', docs, '--report', '--verbose']);
  assert.match(verbose.stdout, /: 3 changes\n {2}html_table_kept_as_text\n {4}line 5\n/);
  const json = JSON.parse((await call(['import', notes, '-o', docs, '--report', '--json'])).stdout);
  assert.deepEqual(json.files.map((f) => [f.file, f.same, f.hunks.length]), [[lossy, false, 3], [same, true, 0]]);
  assert.equal(json.ok, true);
  assert.equal((await call(['import', notes, '-o', docs, '--report', '--strict'])).status, 1);
});

test('--strict or --verbose without --report, and --report with --check, are usage errors', async () => {
  assert.equal((await call(['import', same, '--strict'])).status, 2);
  assert.equal((await call(['import', same, '--verbose'])).status, 2);
  assert.equal((await call(['import', notes, '-o', path.join(tmp, 'docs'), '--report', '--check'])).status, 2);
});

test('units join a paragraph across its wraps and make Markdown spellings of one thing one key', () => {
  const keys = (text) => unitsOf(text).map((u) => [u.line, u.key]);
  assert.deepEqual(keys('A\n===\n\n+ [X] _b_\n\n> one\n> two\n\n|a|b|\n|:--|--:|\n\n```JS\n  x_y\n```\n'), [
    [1, '# A'],
    [4, '- [x] *b*'],
    [6, '> one two'],
    [9, '| a | b |'],
    [10, '| :- | -: |'],
    [12, '```js'],
    [13, '  x_y'],
    [14, '```'],
  ]);
});

test('headings, list markers and fences: closing #s, too many #s, long numbers and a U+2028 in the line', () => {
  const keys = (text) => unitsOf(text).map((u) => [u.line, u.key]);
  assert.deepEqual(keys('# a #\n\n#  a   ##\n\n#  ###\n\n#######\n\n#\ta\t#\n\n# a\u2028b\n\n#\n\n#a'), [
    [1, '# a'], [3, '# a'], [5, '# ###'], [7, '#######'], [9, '# a'], [11, '# a b'], [13, '# '], [15, '#a'],
  ]);
  assert.deepEqual(keys('- a\n\n1) b\n\n1234567890. c\n\n- a\u2028b\n\n-\n\n+\u2028 x'), [
    [1, '- a'], [3, '1. b'], [5, '1234567890. c'], [7, '- a b'], [9, '- '], [11, '- x'],
  ]);
  assert.deepEqual(keys('```  JS x\ncode\n```\n\n```a\u2028b\n\n> > ~~~~\n> >   y\n> ~~~~\n'), [
    [1, '```js'], [2, 'code'], [3, '```'], [5, '```a b'], [7, '> > ```'], [8, '> >   y'], [9, '> > ```'],
  ]);
});

test('a link whose text is its address is compared as the address; any other is left as written', () => {
  const got = ['[a](a)', '[a]( <a> )', '[[a](a)', '[a](b)', '[a](a', '[x][a](a)', '[a](a)[b](b)', 'x [a] (a)', '[a](<a)'].map(inline);
  assert.deepEqual(got, ['a', 'a', '[[a](a)', '[a](b)', '[a](a', '[x]a', 'ab', 'x [a] (a)', 'a']);
});

test('each hunk is under the first notice whose lines it touches; one find could not read throws where find did', () => {
  const text = 'a\n\nb\n\nc\n\nd\n';
  const doc = readMarkdown('a\n\nB\n\nc\n\nD\n');
  const notices = [{ code: 'late', line: 7 }, { code: 'wide', line: 1, lines: 4 }, { code: 'early', line: 3 }, { code: 'x', line: '3' }];
  assert.deepEqual(noteReport(text, doc, notices), {
    same: false,
    hunks: [{ line: 3, before: 'b', after: 'B', notice: 'wide' }, { line: 7, before: 'd', after: 'D', notice: 'late' }],
  });
  // A notice whose lines cannot be read is passed by a hunk that ends before it, and throws for one that reaches it.
  const big = { code: 'big', line: 9, lines: 1n };
  assert.deepEqual(noteReport(text, doc, [{ code: 'first', line: 3 }, big, { code: 'last', line: 7 }]).hunks.map((h) => h.notice), ['first', 'last']);
  assert.throws(() => noteReport(text, doc, [{ ...big, line: 7 }]), { name: 'TypeError', message: 'Cannot convert a BigInt value to a number' });
  assert.throws(() => noteReport(text, doc, [{ code: 'far', line: 99 }, null]), { name: 'TypeError', message: "Cannot read properties of null (reading 'line')" });
  assert.throws(() => noteReport(text, doc, [{ code: 'first', line: 3 }, null]), { name: 'TypeError' });
});

test('hunkText groups the hunks under each notice in the order they come, then other', () => {
  const hunks = [
    { line: 1, before: 'a', after: '', notice: null },
    { line: 2, before: 'b', after: 'B', notice: 'n' },
    { line: 3, before: '', after: 'c', notice: 'm' },
    { line: 4, before: 'd', after: 'D', notice: 'n' },
  ];
  assert.equal(hunkText(hunks), '  n\n    line 2\n      - b\n      + B\n    line 4\n      - d\n      + D\n  m\n    line 3\n      + c\n  other\n    line 1\n      - a\n');
});

// Each of these took seconds before: a regex tried a long run again from each of its characters, a fence's > markers
// were cut once per line for the whole depth, or each hunk walked every notice or copied its group.
test('a heading or list item holding a long run of spaces is read in linear time', () => {
  const spaces = ' '.repeat(100_000);
  assert.deepEqual(underBudget(250, () => unitsOf(`# a${spaces}b\n\n- ${spaces.slice(40_000)}a\u2028b`)).map((u) => [u.line, u.key]), [[1, '# a b'], [3, '- a b']]);
});

test('a fence opened by a long run of backticks before a U+2028 is read in linear time', () => {
  const units = underBudget(250, () => unitsOf(`${'`'.repeat(100_000)} a\u2028b`));
  assert.equal(units.length, 1);
  assert.equal(units[0].key, `${'`'.repeat(100_000)} a b`);
});

test('a fence under many > markers, then many lines, is read in linear time', () => {
  const units = underBudget(250, () => unitsOf(`${'>'.repeat(10_000)}\`\`\`\n${'\n'.repeat(40_000)}x\n`));
  assert.equal(units.length, 40_002);
  assert.deepEqual([units[0].key, units[1].key, units.at(-1).key], [`${'> '.repeat(10_000)}\`\`\``, '> '.repeat(10_000), `${'> '.repeat(10_000)}x`]);
});

test('a long run of [ with no ], or a ]( with a long run of spaces and no ), is compared in linear time', () => {
  assert.equal(underBudget(250, () => inline('['.repeat(100_000))), '['.repeat(100_000));
  assert.equal(underBudget(250, () => inline(`[](${' '.repeat(100_000)}x`)), '[]( x');
});

test('many hunks under one notice are grouped in linear time', () => {
  const hunks = Array.from({ length: 60_000 }, (_, i) => ({ line: i + 1, before: 'a', after: 'b', notice: 'n' }));
  const text = underBudget(250, () => hunkText(hunks));
  assert.equal(text, `  n\n${hunks.map((h) => `    line ${h.line}\n      - a\n      + b\n`).join('')}`);
});

test('many hunks and many notices find their notice in one sweep, not a walk of every notice per hunk', () => {
  const text = `${Array.from({ length: 4000 }, (_, i) => `p${i}`).join('\n\n')}\n`;
  const doc = readMarkdown(`${Array.from({ length: 4000 }, (_, i) => (i % 2 ? `q${i}` : `p${i}`)).join('\n\n')}\n`);
  const notices = Array.from({ length: 200_000 }, (_, i) => (i % 2 ? { code: 'no-line' } : { code: `n${i}`, line: 100_000 + i }));
  notices.push({ code: 'hit', line: 3 });
  const report = underBudget(250, () => noteReport(text, doc, notices));
  assert.equal(report.hunks.length, 2000);
  assert.deepEqual(report.hunks.slice(0, 2), [{ line: 3, before: 'p1', after: 'q1', notice: 'hit' }, { line: 7, before: 'p3', after: 'q3', notice: null }]);
  assert.equal(report.hunks.filter((h) => h.notice).length, 1);
});

test('one hunk and many notices all touching it: the first is found without reading every notice or sorting them', () => {
  const notices = Array.from({ length: 200_000 }, (_, i) => ({ code: `n${i}`, line: 1, lines: i + 1 }));
  const doc = readMarkdown('b\n');
  assert.deepEqual(underBudget(250, () => noteReport('a\n', doc, notices)), { same: false, hunks: [{ line: 1, before: 'a', after: 'b', notice: 'n0' }] });
  // The same notices in reverse: each one touches the hunk, the first of them in order is still the one named.
  assert.deepEqual(underBudget(250, () => noteReport('a\n', doc, notices.slice().reverse())).hunks[0].notice, 'n199999');
});

test('hunks past 1024, and notices running over many of them, each get the first notice that touches them', () => {
  const text = `${Array.from({ length: 6000 }, (_, i) => `p${i}`).join('\n\n')}\n`;
  const doc = readMarkdown(`${Array.from({ length: 6000 }, (_, i) => (i % 2 ? `q${i}` : `p${i}`)).join('\n\n')}\n`);
  // Hunk k is source line 4k + 3. Notice a covers hunks 1000 to 2999; b, earlier in the list, hunks 2000 to 2099.
  const notices = [{ code: 'b', line: 8003, lines: 397 }, { code: 'a', line: 4003, lines: 8000 }, { code: 'none', line: 2 }];
  const report = underBudget(250, () => noteReport(text, doc, notices));
  assert.equal(report.hunks.length, 3000);
  const named = (k) => report.hunks[k].notice;
  assert.deepEqual([named(0), named(999), named(1000), named(1999), named(2000), named(2099), named(2100), named(2999)], [null, null, 'a', 'a', 'b', 'b', 'a', 'a']);
  assert.deepEqual([report.hunks[1000].line, report.hunks[2999].line], [4003, 11_999]);
});
