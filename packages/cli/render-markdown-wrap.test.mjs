// SPDX-License-Identifier: Apache-2.0
// render --format markdown --wrap n: prose wrapped at n columns for Markdown kept in git, so an edit
// diffs as the lines it touched. Breaks fall only at spaces, never in a link's address, a code span or
// a table; headings, tables and code stay whole; wide characters count two columns; import reads the
// wrapped Markdown back as the same blocks; 0 is no wrapping.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown } from '@portable-doc/text';
import { main } from './index.js';

const sentence = 'The ferry leaves the north quay at seven and stops at every island on the way out. ';
const long = sentence.repeat(3).trim();
const url = 'https://example.com/timetables/summer/north-quay-ferry-to-the-outer-islands';
const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });

const doc = {
  blocks: [
    { type: 'heading', level: 2, text: long },
    { type: 'paragraph', text: long },
    { type: 'paragraph', content: [t(`${sentence}See `), t('the summer timetable for the ferry', [{ type: 'link', href: url }]), t(' or run '), t('portable-doc render --format markdown', [{ type: 'code' }]), t(` before you go. ${sentence}`)] },
    { type: 'list', ordered: false, items: [{ content: [t('Tickets')], children: [{ type: 'list', ordered: false, items: [[t(long)]] }] }, [t('Bikes ride free.')]] },
    { type: 'blockquote', text: long },
    { type: 'table', head: ['Stop', 'Note'], rows: [['North quay', long], ['Outer island', 'last stop']] },
  ],
};

async function render(args, input = doc) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => JSON.stringify(input), stdinIsTTY: false };
  r.status = await main(['render', ...args], io);
  return r;
}
const lines = (s) => s.replace(/\n$/, '').split('\n');
// Terminal columns: a CJK character or an emoji takes two.
const cells = (s) => [...s].reduce((n, ch) => n + (/[\u3040-\u9fff\uac00-\ud7a3]|\p{Emoji_Presentation}/u.test(ch) ? 2 : 1), 0);

const plain = await render([]);
const wrapped = await render(['--wrap', '80']);

test('a long paragraph wraps at 80 columns, only at spaces', () => {
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(wrapped.status, 0, wrapped.stderr);
  const blocks = wrapped.stdout.split('\n\n');
  const para = lines(blocks[1]);
  assert.ok(para.length > 2, wrapped.stdout);
  for (const l of para) assert.ok(l.length <= 80 && l === l.trim(), JSON.stringify(l));
  assert.equal(para.join(' '), long, 'every word kept, in order');
});

test('a link\'s address and an inline code span are never split', async () => {
  const r = await render(['--wrap', '40']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(lines(r.stdout).some((l) => l.includes(`](${url})`)), r.stdout);
  assert.ok(lines(r.stdout).some((l) => l.includes('`portable-doc render --format markdown`')), r.stdout);
});

test('a nested list item and a quote keep their indentation on each wrapped line', () => {
  const out = lines(wrapped.stdout);
  const inner = out.findIndex((l) => l.startsWith('  - The ferry'));
  assert.ok(inner > 0, wrapped.stdout);
  assert.match(out[inner + 1], /^ {4}\S/, 'the nested item continues under its words');
  for (const l of out.filter((x) => x.startsWith('>'))) assert.match(l, /^> \S/);
  assert.ok(out.filter((x) => x.startsWith('>')).length > 1, 'the quote wraps');
});

test('a heading and a table row stay on one line', () => {
  assert.ok(lines(wrapped.stdout).includes(`## ${long}`), wrapped.stdout);
  assert.ok(lines(wrapped.stdout).some((l) => l.startsWith('| North quay') && l.includes(long)), wrapped.stdout);
});

test('CJK text counts two columns a character', async () => {
  const word = '北の港から船';
  const r = await render(['--wrap', '40'], { blocks: [{ type: 'paragraph', text: Array(12).fill(word).join(' ') }] });
  assert.equal(r.status, 0, r.stderr);
  const out = lines(r.stdout);
  // 12 columns a word: three fit in 40 (12 + 1 + 12 + 1 + 12); counted one a character, five would.
  for (const l of out) assert.ok(cells(l) <= 40, JSON.stringify(l));
  assert.deepEqual(out.map((l) => l.split(' ').length), [3, 3, 3, 3]);
});

test('the wrapped Markdown imports back to the same blocks and words, with --flavor too', async () => {
  assert.notEqual(wrapped.stdout, plain.stdout);
  assert.deepEqual(fromMarkdown(wrapped.stdout), fromMarkdown(plain.stdout));
  for (const flavor of ['gitlab', 'obsidian']) {
    const a = await render(['--flavor', flavor]);
    const b = await render(['--flavor', flavor, '--wrap', '40']);
    assert.notEqual(b.stdout, a.stdout, flavor);
    assert.deepEqual(fromMarkdown(b.stdout), fromMarkdown(a.stdout), flavor);
  }
});

test('--wrap 0 changes nothing', async () => {
  assert.equal((await render(['--wrap', '0'])).stdout, plain.stdout);
});

test('--wrap is for markdown without --round-trip, 0 or 40 to 200', async () => {
  for (const [args, words] of [
    [['--wrap', '39'], '--wrap takes 0 (no wrapping) or a whole number from 40 to 200, not "39"'],
    [['--wrap', '201'], '--wrap takes a whole number from 0 to 200, not "201"'],
    [['--format', 'text', '--wrap', '80'], '--wrap is for --format markdown, without --round-trip'],
    [['--round-trip', '--wrap', '80'], '--wrap is for --format markdown, without --round-trip'],
  ]) {
    const r = await render(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.includes(words), r.stderr);
  }
});
