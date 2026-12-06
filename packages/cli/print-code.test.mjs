// SPDX-License-Identifier: Apache-2.0
// render --standalone --print keeps every character of code on paper: long code lines wrap instead of
// being cut at the margin, a code block of 30 lines or fewer stays on one page and a longer one breaks
// across pages; paragraphs and list items keep 3 lines each side of a break. Print only; screen as it was.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SHORT_CODE_LINES, markShortCode, printStyle } from './print-page.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone', ...args], { cwd: root, input: JSON.stringify(DOC), encoding: 'utf8' });

const lines = (n, word) => Array.from({ length: n }, (_, i) => `${word} ${i + 1}`).join('\n');
const LONG_LINE = `berth.moor(${'x'.repeat(121)}) // end`;
const DOC = {
  title: 'Harbour code',
  blocks: [
    { type: 'code', language: 'js', value: LONG_LINE },
    { type: 'code', language: 'txt', value: lines(10, 'short') },
    { type: 'code', language: 'txt', value: lines(90, 'long') },
  ],
};

const styles = (page) => [...page.matchAll(/<style>\n([\s\S]*?)\n<\/style>/g)].map((m) => m[1]);
const printBlock = (css) => css.match(/@media print \{\n([\s\S]*?)\n\}/)?.[1] ?? '';
const preOf = (page, word) => page.match(new RegExp(`<pre[^>]*>(?:(?!</pre>)[\\s\\S])*${word} 1\\n`))?.[0].match(/<pre[^>]*>/)?.[0];

test('the print CSS wraps code lines, keeps only short code blocks whole, and keeps orphans and widows', () => {
  assert.equal(LONG_LINE.length, 140);
  const block = printBlock(printStyle());
  assert.match(block, /^ {2}pre, pre code \{ white-space: pre-wrap !important; overflow-wrap: anywhere; \}$/m, 'long lines wrap, over the code block inline white-space');
  assert.match(block, /^ {2}main pre:not\(\.pd-code-short\) \{ break-inside: auto; page-break-inside: auto; \}$/m, 'a long code block breaks across pages');
  assert.match(block, /^ {2}p, li \{ orphans: 3; widows: 3; \}$/m);
  assert.doesNotMatch(printStyle().replace(/@media print \{[\s\S]*$/, ''), /pre-wrap|pd-code-short|orphans/, 'nothing new outside print');
});

test('markShortCode marks code blocks of 30 lines or fewer only', () => {
  const pre = (body) => `<pre class="bp-codeblock" style="white-space:pre">${body}</pre>`;
  const html = [pre(lines(SHORT_CODE_LINES, 'a')), pre(lines(SHORT_CODE_LINES + 1, 'b')), '<pre class="mermaid">x</pre>'].join('');
  const marked = markShortCode(html);
  assert.equal(marked.match(/pd-code-short/g)?.length, 1);
  assert.ok(marked.startsWith('<pre class="bp-codeblock pd-code-short" style="white-space:pre">a 1\n'));
  assert.equal(markShortCode(pre('')), '<pre class="bp-codeblock pd-code-short" style="white-space:pre"></pre>');
});

test('render --standalone --print marks the 10-line block short, not the 90-line one, and keeps the 140-character line whole', () => {
  const r = run(['--print']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(preOf(r.stdout, 'short') ?? '', /class="bp-codeblock pd-code-short"/);
  assert.doesNotMatch(preOf(r.stdout, 'long') ?? '<pre class="bp-codeblock pd-code-short">', /pd-code-short/);
  assert.ok(r.stdout.includes('x'.repeat(121)), 'the long line is written whole');
  const print = styles(r.stdout).find((s) => s.includes('.pd-cover'));
  assert.ok(print, 'the page holds the print sheet');
  assert.match(printBlock(print), /pre, pre code \{ white-space: pre-wrap !important;/);
});

test('without --print the page is as it was: no short marks, no wrapping rules', () => {
  const plain = run([]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.doesNotMatch(plain.stdout, /pd-code-short|pre-wrap !important/);
  const printed = run(['--print']).stdout;
  const screen = (page) => styles(page).filter((s) => !s.includes('.pd-cover')).join('\n');
  assert.equal(screen(printed), screen(plain.stdout), 'the screen styles are unchanged');
});
