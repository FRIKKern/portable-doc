// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --print: the page prints as a document (a cover, a page per
// section, no cut tables, page numbers, link addresses on paper) while its screen look, its policy
// and, without --print, its every byte stay as they were.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const text = (value) => [{ type: 'text', value }];
const DOC = {
  title: 'Harbour <guide>',
  meta: { author: 'The harbour office', date: '2026-05-01' },
  blocks: [
    { type: 'paragraph', text: 'Read this before you moor.' },
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'table', head: [text('Berth'), text('Boats')], rows: [[text('Inner'), text('12')], [text('Outer'), text('4')]] },
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'paragraph', content: [{ type: 'text', value: 'See the tide tables', marks: [{ type: 'link', href: 'https://example.org/tides' }] }] },
  ],
};

const styles = (page) => [...page.matchAll(/<style>\n([\s\S]*?)\n<\/style>/g)].map((m) => m[1]);
const policyOf = (page) => page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1];

test('render --standalone --print writes a print stylesheet: cover, a break per h2, unbroken tables, page numbers, link addresses', () => {
  const r = run(['--print'], DOC);
  assert.equal(r.status, 0, r.stderr);
  const page = r.stdout;
  const print = styles(page).find((s) => s.includes('.pd-cover'));
  assert.ok(print, 'a <style> holds the @media print rules');
  assert.match(print, /@media screen \{\s*\.pd-cover \{ display: none; \}/, 'the cover is hidden on screen');
  assert.match(print, /\.pd-cover \{[^}]*break-after: page/, 'the cover is a page of its own');
  assert.match(print, /main h1, main h2 \{ break-before: page;/, 'each h1 and h2 starts a page');
  assert.match(print, /table, pre, figure \{ break-inside: avoid;/);
  assert.match(print, /@page \{[\s\S]*counter\(page\)/, 'pages are numbered');
  assert.match(print, /a\[href\^="https:\/\/"\]::after[^{]*\{ content: " \(" attr\(href\) "\)"/, 'web links print their address');
  assert.match(page, /<header class="pd-cover">\n<p class="pd-cover-title">Harbour &#60;guide&#62;<\/p>\n<p class="pd-cover-author">The harbour office<\/p>\n<p class="pd-cover-date"><time>2026-05-01<\/time><\/p>\n<\/header>\n<main>/);
  assert.equal(page.match(/<h2[ >]/g)?.length, 2, 'both sections are on the page');
  assert.match(page, /<table/);
  assert.match(page, /href="https:\/\/example\.org\/tides"/);
});

test('render --standalone --print keeps the Content-Security-Policy: the same policy, the theme script by its hash, inline styles allowed', () => {
  const plain = run([], DOC);
  const printed = run(['--print'], DOC);
  assert.equal(printed.status, 0, printed.stderr);
  const policy = policyOf(printed.stdout);
  assert.ok(policy, 'the page holds a Content-Security-Policy meta tag');
  assert.equal(policy, policyOf(plain.stdout));
  const directives = Object.fromEntries(policy.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
  const scripts = [...printed.stdout.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1, 'still one inline script: the theme');
  assert.deepEqual(directives['script-src'], [`'sha256-${crypto.createHash('sha256').update(scripts[0]).digest('base64')}'`]);
  assert.deepEqual(directives['style-src'], ["'unsafe-inline'"], 'the inline print style is allowed by the policy as it was');
  assert.deepEqual(directives['default-src'], ["'none'"]);
});

test('without --print the page is byte for byte the page with the print style and cover taken out', () => {
  const plain = run([], DOC);
  const printed = run(['--print'], DOC);
  assert.equal(plain.status, 0, plain.stderr);
  assert.doesNotMatch(plain.stdout, /pd-cover/);
  const print = styles(printed.stdout).find((s) => s.includes('.pd-cover'));
  const cover = printed.stdout.match(/<header class="pd-cover">[\s\S]*?<\/header>\n/)[0];
  assert.equal(printed.stdout.replace(`<style>\n${print}\n</style>\n`, '').replace(cover, ''), plain.stdout);
});

test('--break-level chooses the headings that start a page; a doc with no author or date gets a cover of its title', () => {
  const r = run(['--print', '--break-level', '3'], { blocks: DOC.blocks });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /main h1, main h2, main h3 \{ break-before: page;/);
  assert.match(r.stdout, /<header class="pd-cover">\n<p class="pd-cover-title">Portable Doc<\/p>\n<\/header>/);
  const one = run(['--print', '--break-level', '1'], DOC);
  assert.match(one.stdout, /\n {2}main h1 \{ break-before: page;/);
});

test('--print and --break-level are usage errors where they do not apply', () => {
  const cases = [
    [['render', '--format', 'html', '--print'], '--print is for --standalone'],
    [['render', '--format', 'html', '--standalone', '--break-level', '3'], '--break-level is for --print'],
    [['render', '--format', 'html', '--standalone', '--print', '--break-level', '7'], '--break-level takes a whole number from 1 to 6, not "7"'],
  ];
  for (const [args, words] of cases) {
    const r = spawnSync(process.execPath, [bin, ...args], { cwd: root, input: JSON.stringify(DOC), encoding: 'utf8' });
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.includes(words), `${args.join(' ')}: ${r.stderr}`);
  }
});
