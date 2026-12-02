// SPDX-License-Identifier: Apache-2.0
// import --report writes the doc back as readable Markdown and lists, by source line, what it changes
// or drops, under the notice that explains it; Markdown spellings of the same thing count as the same.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { unitsOf } from './import-report.js';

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
