// SPDX-License-Identifier: Apache-2.0
// render --standalone --print: printed pages carry a running header (the title, the current h2) and
// "page n of m" through CSS paged media, none on the cover; --print-header and --print-footer set them
// from {title}, {section}, {page}, {pages} and {date} (meta.date, never the clock). Screen styles stay.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { printStyle } from './print-page.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc = DOC) => spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const DOC = {
  title: 'Harbour "runbook"',
  meta: { date: '2026-05-01' },
  blocks: [
    { type: 'paragraph', text: 'Read this before you moor.' },
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'paragraph', text: 'Inner berths first.' },
  ],
};

const printSheet = (page) => [...page.matchAll(/<style>\n([\s\S]*?)\n<\/style>/g)].map((m) => m[1]).find((s) => s.includes('.pd-cover'));
const block = (css, head) => {
  const at = css.indexOf(`${head} {\n`);
  assert.notEqual(at, -1, `the sheet has ${head}`);
  return css.slice(at, css.indexOf('\n}', at) + 2);
};
const pageRule = (css) => block(css, '@page');
const firstRule = (css) => block(css, '@page :first');

test('render --standalone --print writes @page rules: the title left, the h2 right, page n of m below', () => {
  const r = run(['--print']);
  assert.equal(r.status, 0, r.stderr);
  const css = printSheet(r.stdout);
  assert.ok(css, 'a <style> holds the print rules');
  const page = pageRule(css);
  assert.match(page, /margin: 2\.5cm 2cm;/, 'the margins leave room for the header and footer');
  assert.match(page, /@top-left \{ content: "Harbour \\22 runbook\\22 "; /, 'the title, its quotes escaped, on the left');
  assert.match(page, /@top-right \{ content: string\(section\); /, 'the current section on the right');
  assert.match(page, /@bottom-center \{ content: "page " counter\(page\) " of " counter\(pages\); /);
  assert.match(css, /@media print \{[\s\S]*main h2 \{ string-set: section content\(text\); \}/, 'each h2 sets the section string');
});

test('@page :first, the cover, has no header or footer', () => {
  const first = firstRule(printSheet(run(['--print']).stdout));
  for (const box of ['top-left', 'top-center', 'top-right', 'bottom-center']) assert.match(first, new RegExp(`@${box} \\{ content: none; \\}`), box);
});

test('--print-footer and --print-header take templates; {date} is meta.date', () => {
  const r = run(['--print', '--print-footer', '{title} - {page}', '--print-header', '{section} ({date}, {pages} pages)']);
  assert.equal(r.status, 0, r.stderr);
  const page = pageRule(printSheet(r.stdout));
  assert.match(page, /@bottom-center \{ content: "Harbour \\22 runbook\\22 " " - " counter\(page\); /);
  assert.match(page, /@top-center \{ content: string\(section\) " \(" "2026-05-01" ", " counter\(pages\) " pages\)"; /);
  assert.doesNotMatch(page, /@top-left|@top-right/, 'a header template takes the place of both default boxes');
  const undated = pageRule(printSheet(run(['--print', '--print-footer', 'on {date}'], { ...DOC, meta: {} }).stdout));
  assert.match(undated, /@bottom-center \{ content: "on " ""; /, 'no meta.date is no date, not today');
});

test('an empty template prints nothing there; template words cannot close the style element', () => {
  assert.match(pageRule(printStyle(2, { header: '' })), /@top-center \{ content: none; /);
  const css = printStyle(2, { title: '</style><script>', footer: '</style>' });
  assert.doesNotMatch(css, /<\/style>|<script>/);
  assert.match(css, /"\\3c \/style\\3e \\3c script\\3e "/);
});

test('screen styles are unchanged: the screen rule and the print-media rules stay as they were', () => {
  const css = printSheet(run(['--print', '--print-header', '{title}']).stdout);
  assert.match(css, /^@media screen \{\n {2}\.pd-cover \{ display: none; \}\n\}\n@page \{/, 'the one screen rule only hides the cover');
  const screenless = css.replace(/@page[^{]*\{(?:[^{}]|\{[^{}]*\})*\}\n/g, '');
  assert.doesNotMatch(screenless, /@top-|@bottom-|counter\(/, 'margin boxes live only in @page');
});

test('--print-header and --print-footer are usage errors without --print or with an unknown place', () => {
  const cases = [
    [['--print-header', '{title}'], '--print-header is for --print'],
    [['--print-footer', '{page}'], '--print-footer is for --print'],
    [['--print', '--print-footer', 'page {n}'], '--print-footer knows {title}, {section}, {page}, {pages} and {date}, not {n}'],
    [['--print', '--print-header', 'x'.repeat(201)], '--print-header takes at most 200 characters'],
  ];
  for (const [args, words] of cases) {
    const r = run(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.includes(words), `${args.join(' ')}: ${r.stderr}`);
  }
});
