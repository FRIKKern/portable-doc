// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --print: the page prints as a document. A cover from the title,
// meta.author and meta.date, a page break before each top-level heading (--break-level to choose),
// page numbers, and external link addresses after their words, all in print CSS. On screen nothing
// changes: the page without the print style and cover is byte for byte the page without --print.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { printCover, printCss, topLevel } from './print-page.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', '--format', 'html', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const doc = {
  title: 'Harbour <guide>',
  meta: { author: 'Ada Pier', date: '2026-12-01' },
  blocks: [
    { type: 'paragraph', content: [text('Read before you sail.')] },
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'paragraph', content: [text('The tide table', [{ type: 'link', href: 'https://example.org/tides' }]), text(' and '), text('boats', [{ type: 'link', href: '#boats' }])] },
    { type: 'table', rows: [['Port', 'Depth'], ['North', '4 m']] },
    { type: 'heading', level: 2, text: 'Boats' },
    { type: 'heading', level: 3, text: 'Moorings' },
    { type: 'paragraph', content: [text('Two buoys.')] },
  ],
};

const policyOf = (page) => page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1];
const directives = (policy) => Object.fromEntries(policy.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));

test('render --standalone --print writes print CSS: a cover, a break before each h2, page numbers, link addresses', () => {
  const r = run(['--standalone', '--print'], doc);
  assert.equal(r.status, 0, r.stderr);
  const page = r.stdout;
  const style = page.match(/<style>\n(\.pd-print-cover \{ display: none; \}[\s\S]*?)<\/style>\n/);
  assert.ok(style, 'the print style is its own inline <style>');
  const css = style[1];
  assert.match(css, /@media print \{/);
  assert.match(css, /\.pd-print-cover \{ display: flex;[^}]*break-after: page; \}/, 'the cover is a page of its own on paper');
  assert.match(css, /main h2 \{ break-before: page; \}/, 'each top-level section starts a page');
  assert.match(css, /main table, main pre, main figure \{ break-inside: avoid; \}/);
  assert.match(css, /@page \{[^\n]*@bottom-center \{ content: counter\(page\) " \/ " counter\(pages\);/);
  assert.match(css, /@page :first \{ @bottom-center \{ content: none; \} \}/, 'no number on the cover');
  assert.match(css, /a\[href\^="https:"\]::after \{ content: " \(" attr\(href\) "\)";/);
  assert.equal(css.indexOf('@media print'), css.indexOf('\n') + 1, 'on screen only the cover is hidden; every other rule is print only');
  const cover = page.match(/<body>\n(<header class="pd-print-cover">[\s\S]*?<\/header>\n)<main>/);
  assert.ok(cover, 'the cover opens the body, before <main>');
  assert.match(cover[1], /<p class="pd-print-title">Harbour &#60;guide&#62;<\/p>/);
  assert.match(cover[1], /<p class="pd-print-author">Ada Pier<\/p>/);
  assert.match(cover[1], /<p class="pd-print-date"><time>2026-12-01<\/time><\/p>/);
  assert.match(page, /href="https:\/\/example\.org\/tides"/);
  assert.match(page, /<table/);
});

test('--print keeps the Content-Security-Policy: the same policy, the one script by its hash, inline styles allowed', () => {
  const plain = run(['--standalone'], doc);
  const print = run(['--standalone', '--print'], doc);
  assert.equal(print.status, 0, print.stderr);
  const policy = policyOf(print.stdout);
  assert.ok(policy, 'the page holds a Content-Security-Policy');
  assert.equal(policy, policyOf(plain.stdout));
  const scripts = [...print.stdout.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1, '--print adds no script');
  const d = directives(policy);
  assert.deepEqual(d['script-src'], [`'sha256-${crypto.createHash('sha256').update(scripts[0]).digest('base64')}'`]);
  assert.deepEqual(d['style-src'], ["'unsafe-inline'"], 'the print <style> is covered');
  assert.deepEqual(d['default-src'], ["'none'"]);
});

test('without --print the page is byte for byte as before: --print only adds its <style> and the cover', () => {
  const plain = run(['--standalone'], doc);
  const print = run(['--standalone', '--print'], doc);
  assert.equal(plain.status, 0, plain.stderr);
  assert.doesNotMatch(plain.stdout, /pd-print/);
  const stripped = print.stdout.replace(`<style>\n${printCss(2)}</style>\n`, '').replace(printCover(doc, 'Harbour <guide>'), '');
  assert.notEqual(stripped, print.stdout);
  assert.equal(stripped, plain.stdout);
});

test('--break-level chooses the heading a page breaks before; else the doc\'s top heading level', () => {
  const r = run(['--standalone', '--print', '--break-level', '3'], doc);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /main h3 \{ break-before: page; \}/);
  assert.doesNotMatch(r.stdout, /main h2 \{ break-before/);
  assert.equal(topLevel({ blocks: [{ type: 'heading', level: 3, text: 'a' }, { type: 'heading', level: 1, text: 'b' }] }), 1);
  assert.equal(topLevel([{ type: 'paragraph', text: 'no headings' }]), 2);
});

test('--print and --break-level are usage errors where they do not apply', () => {
  for (const [args, words] of [
    [['--print'], '--print is for --standalone'],
    [['--standalone', '--break-level', '2'], '--break-level is for --print'],
    [['--standalone', '--print', '--break-level', '7'], '--break-level takes a whole number from 1 to 6, not "7"'],
  ]) {
    const r = run(args, doc);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stderr}`);
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.includes(words), `${args.join(' ')}: ${r.stderr}`);
  }
});

test('the cover: the title alone when the doc has no author or date; a list of authors joined', () => {
  assert.equal(printCover({ blocks: [] }, 'Notes'), '<header class="pd-print-cover">\n<p class="pd-print-title">Notes</p>\n</header>\n');
  const many = printCover({ meta: { author: ['Ada', { name: 'Bo & Co' }], date: 5 } }, 'T');
  assert.match(many, /<p class="pd-print-author">Ada, Bo &#38; Co<\/p>/);
  assert.doesNotMatch(many, /pd-print-date/);
});
