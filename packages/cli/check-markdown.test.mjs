// SPDX-License-Identifier: Apache-2.0
// check --format markdown writes a pull request comment: a totals heading, a table per doc sorted by
// severity with escaped messages, new problems first under a baseline, collapsed and cut to stay under
// GitHub's comment limit, and links to the forge and the docs site only from http or https addresses.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { COMMENT_LIMIT, prComment } from './check-comment.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-markdown-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, env: {} };
  r.status = await main(args, io);
  return r;
}

const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const image = (src) => ({ type: 'image', src });

let made = 0;
/** A new folder under the temp folder holding `docs`, a map from file name to doc. */
function folder(docs) {
  const dir = path.join(tmp, `docs-${(made += 1)}`);
  fs.mkdirSync(dir);
  for (const [file, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, file), JSON.stringify(doc, null, 2));
  return dir;
}

// Three docs with problems: one with a validate error and a lint warning, one with two lint warnings, one with a dead link.
const three = () =>
  folder({
    'a-mixed.json': { blocks: [image('https://example.com/harbour.png'), { type: 'nope' }] },
    'b-alts.json': { blocks: [image('https://example.com/boats.png'), image('https://example.com/nets.png')] },
    'c-link.json': { blocks: [linked('the guide', './missing.json')] },
    'd-fine.json': { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Calm water.' }] }] },
  });

const sectionOf = (text, name) => text.split(/\n(?=#{3,4} )/).find((s) => s.startsWith('### ') && s.includes(name)) ?? '';
const rowsOf = (section) => section.split('\n').filter((l) => /^\| (?!Line|-)/.test(l) && !l.startsWith('| ---'));

test('check --format markdown gives a totals heading and a table per doc, sorted by severity, the docs with errors first', async () => {
  const dir = three();
  const r = await call(['check', '--no-config', '--format', 'markdown', dir]);
  assert.equal(r.status, 1, r.stderr);
  const text = r.stdout;
  assert.match(text, /^## portable-doc check: 2 errors, 3 warnings in 3 docs\n/);
  assert.ok(!text.includes('d-fine.json'), 'a doc with no problems gets no section');
  const order = ['a-mixed.json', 'c-link.json', 'b-alts.json'].map((n) => text.search(new RegExp(`\\n### \\S*/${n}\\n`)));
  assert.ok(order.every((at) => at > 0) && order[0] < order[1] && order[1] < order[2], `docs in the wrong order:\n${text}`);
  const mixed = rowsOf(sectionOf(text, 'a-mixed.json'));
  assert.equal(mixed.length, 2, text);
  assert.match(mixed[0], /^\| \d+ \| error \| validate\/unknown\\_block\\_type|^\| \d+ \| error \| validate\/unknown_block_type/);
  assert.match(mixed[1], /\| warning \| lint\/image-alt \|/);
  assert.match(sectionOf(text, 'a-mixed.json'), /1 error, 1 warning/);
  assert.equal(rowsOf(sectionOf(text, 'b-alts.json')).length, 2);
});

test('messages are escaped for a table cell: a pipe, a newline and a backtick cannot break the row', () => {
  const sources = new Map([['x.json', null]]);
  const text = prComment([{ file: 'x.json', check: 'lint', rule: 'r', path: '/blocks/0', message: 'a | b\nc `code` <b>' }], { sources });
  const row = rowsOf(text)[0];
  assert.equal(row.split(/(?<!\\)\|/).length, 6, row);
  assert.ok(row.includes('a \\| b c \\`code\\` \\<b\\>'), row);
  assert.equal(text.split('\n').filter((l) => l.startsWith('|')).length, 3, text);
});

test('with a baseline the new problems come first under New and the old ones are collapsed under Already there', async () => {
  const dir = three();
  const baseline = path.join(tmp, `baseline-${made}.json`);
  assert.equal((await call(['check', '--no-config', dir, '--write-baseline', baseline])).status, 0);
  fs.writeFileSync(path.join(dir, 'e-new.json'), JSON.stringify({ blocks: [linked('the map', './gone.json')] }));
  const r = await call(['check', '--no-config', '--format', 'markdown', '--baseline', baseline, dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^## portable-doc check: 1 error, 0 warnings in 1 doc\n\n1 new problem, 5 already there\.\n/);
  const fresh = r.stdout.indexOf('### New');
  const old = r.stdout.indexOf('<details><summary>Already there (5)</summary>');
  assert.ok(fresh > 0 && old > fresh, r.stdout);
  const at = (name) => r.stdout.search(new RegExp(`\\n#### \\S*/${name}\\n`));
  assert.ok(at('e-new.json') > fresh && at('e-new.json') < old, r.stdout);
  assert.ok(at('a-mixed.json') > old, r.stdout);
  assert.match(r.stdout, /<\/details>\n$/);
  assert.match(r.stderr, /baseline: 5 hidden/);
});

test('2,000 problems stay under 65,536 characters, collapsed past 50 a doc and 300 in all, with a left-out line', () => {
  const problems = [];
  for (let d = 0; d < 20; d++) for (let n = 0; n < 100; n++) problems.push({ file: `doc-${d}.json`, check: 'lint', rule: 'long-paragraph', path: `/blocks/${n}`, message: `The paragraph has ${150 + n} words; split it so the tide notes read in one breath.`, line: n + 1, column: 1 });
  const sources = new Map(problems.map((p) => [p.file, null]));
  const text = prComment(problems, { sources });
  assert.ok(text.length < COMMENT_LIMIT, `${text.length} characters`);
  assert.match(text, /^## portable-doc check: 0 errors, 2000 warnings in 20 docs\n/);
  assert.match(text, /<details><summary>50 more problems<\/summary>/);
  const left = /\n(\d+) more problems left out: the comment would pass GitHub's 65536 character limit\.\n$/.exec(text);
  assert.ok(left, text.slice(-300));
  assert.equal(Number(left[1]) + rowsOf(text).length, 2000);
  assert.equal((text.match(/<details>/g) ?? []).length, (text.match(/<\/details>/g) ?? []).length, 'every <details> is closed');
  assert.equal(rowsOf(text.split('<details>')[0]).length, 50, 'the first doc shows 50 open');
});

test('past 300 problems in all, the rest of each doc is collapsed under a count', () => {
  const problems = [];
  for (let d = 0; d < 10; d++) for (let n = 0; n < 40; n++) problems.push({ file: `doc-${d}.json`, check: 'links', rule: 'missing', path: `/blocks/${n}`, message: `./gone-${n}.json is not there`, line: n + 2, column: 3 });
  const text = prComment(problems, { sources: new Map(problems.map((p) => [p.file, null])) });
  assert.ok(!text.includes('left out'), 'this one fits whole');
  assert.equal(rowsOf(text).length, 400);
  const open = text.replace(/<details>[\s\S]*?<\/details>/g, '');
  assert.equal(rowsOf(open).length, 300);
  assert.match(text, /### doc-7\.json\n\n40 errors, 0 warnings\n\n(\|.*\n){22}\n<details><summary>20 more problems<\/summary>/);
  assert.match(text, /### doc-9\.json\n\n40 errors, 0 warnings\n\n<details><summary>40 more problems<\/summary>/);
});

test('--blob-url links each line to the file on the forge, and --docs-url links each rule to its page', async () => {
  const dir = three();
  const r = await call(['check', '--no-config', '--format', 'markdown', '--blob-url', 'https://forge.example/acme/docs/blob/main', '--docs-url', 'https://docs.example/portable-doc/', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /\| \[\d+\]\(https:\/\/forge\.example\/acme\/docs\/blob\/main\/[^)\s]*docs-\d+\/b-alts\.json#L\d+\) \| warning \|/);
  assert.match(r.stdout, /\[lint\/image-alt\]\(https:\/\/docs\.example\/portable-doc\/lint-rules\.html#image-alt\)/);
  assert.match(r.stdout, /\]\(https:\/\/docs\.example\/portable-doc\/codes\.html#unknown_block_type\)/);
});

test('-o writes the comment to a file, and a non-http --blob-url or --docs-url, or either without markdown, exits 2', async () => {
  const dir = three();
  const out = path.join(tmp, `comment-${made}.md`);
  const r = await call(['check', '--no-config', '--format', 'markdown', '-o', out, dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, '');
  assert.match(fs.readFileSync(out, 'utf8'), /^## portable-doc check: 2 errors/);
  for (const [flag, value] of [['--blob-url', 'ftp://forge.example/blob/main'], ['--blob-url', 'javascript:alert(1)'], ['--blob-url', 'not a url'], ['--docs-url', 'file:///docs/']]) {
    const bad = await call(['check', '--no-config', '--format', 'markdown', flag, value, dir]);
    assert.equal(bad.status, 2, `${flag} ${value}`);
    assert.equal(bad.stdout, '');
    assert.match(bad.stderr, new RegExp(`${flag} takes an http or https address`));
  }
  const alone = await call(['check', '--no-config', '--blob-url', 'https://forge.example/blob/main', dir]);
  assert.equal(alone.status, 2);
  assert.match(alone.stderr, /--blob-url goes with --format markdown/);
});
