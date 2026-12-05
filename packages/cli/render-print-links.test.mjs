// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --print-links inline|endnotes|none: a printed page tells readers where its
// web links go, the address after the words (the default) or as numbered endnotes, while #links, links whose
// words are the address, and the screen page get nothing new.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { printLinks, printLinksStyle } from './render-print-links.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc = DOC) => spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const DOC = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'paragraph', content: [link('the tide tables', 'https://example.org/tides'), { type: 'text', value: ' and ' }, link('the moorings', '#moorings')] },
    { type: 'paragraph', content: [link('the harbour office', 'http://example.org/office'), { type: 'text', value: ' or ' }, link('https://example.org/bare', 'https://example.org/bare')] },
  ],
};

const BODY = '<p><a href="https://example.org/tides">the tide tables</a> and <a href="#moorings">the moorings</a></p>\n'
  + '<p><a href="http://example.org/office">the <strong>office</strong></a>, <a href="https://example.org/bare">https://example.org/bare</a>, <a href="https://example.org/tides">tides again</a></p>';

const styles = (page) => [...page.matchAll(/<style>\n([\s\S]*?)\n<\/style>/g)].map((m) => m[1]);
// The CSS left once every @media print block, braces counted, is taken out.
const screenRules = (css) => {
  let out = css;
  for (let at = out.indexOf('@media print {'); at !== -1; at = out.indexOf('@media print {')) {
    let depth = 0;
    let end = at;
    for (; end < out.length; end++) {
      if (out[end] === '{') depth += 1;
      else if (out[end] === '}' && --depth === 0) break;
    }
    out = out.slice(0, at) + out.slice(end + 1);
  }
  return out;
};

test('printLinks inline marks only links whose words are the address; other links stay as written', () => {
  const r = printLinks(BODY);
  assert.equal(r.count, 4, 'four web links; the #link is not one');
  assert.equal(r.html, BODY.replace('<a href="https://example.org/bare">', '<a href="https://example.org/bare" data-pd-bare-link>'));
  const css = printLinksStyle('inline');
  assert.match(css, /^@media print \{/);
  assert.match(css, /a\[href\^="https:\/\/"\]::after \{ content: " \(" attr\(href\) "\)"; font-size: 0\.85em; overflow-wrap: anywhere; \}/);
  assert.match(css, /a\[data-pd-bare-link\]::after \{ content: none; \}/);
  assert.doesNotMatch(css, /href\^="#"/, 'no rule prints a #link');
});

test('printLinks endnotes numbers web links in order, one number per address, and lists them print-only', () => {
  const r = printLinks(BODY, 'endnotes');
  assert.match(r.html, /tide tables<\/a><sup class="pd-link-ref">1<\/sup> and <a href="#moorings">the moorings<\/a><\/p>/, 'the #link gets no number');
  assert.match(r.html, /<strong>office<\/strong><\/a><sup class="pd-link-ref">2<\/sup>/);
  assert.match(r.html, /data-pd-bare-link>https:\/\/example\.org\/bare<\/a>, /, 'the bare link gets no number');
  assert.match(r.html, /tides again<\/a><sup class="pd-link-ref">1<\/sup>/, 'a repeated address keeps its number');
  assert.ok(r.html.endsWith('<section class="pd-print-links" aria-label="Links">\n<h2>Links</h2>\n<ol>\n<li>https://example.org/tides</li>\n<li>http://example.org/office</li>\n</ol>\n</section>'));
  const css = printLinksStyle('endnotes');
  assert.match(css, /@media screen \{ \.pd-link-ref, \.pd-print-links \{ display: none; \} \}/, 'hidden on screen');
  assert.match(css, /@media print \{ main a\[href\^="http:\/\/"\]::after, main a\[href\^="https:\/\/"\]::after \{ content: none; \}/, 'no inline address beside the numbers');
  assert.match(css, /\.pd-print-links li \{ overflow-wrap: anywhere; \}/, 'long addresses wrap');
});

test('printLinks none leaves the body as it is; its style only takes addresses away in print', () => {
  assert.deepEqual(printLinks(BODY, 'none'), { html: BODY, count: 0 });
  assert.equal(printLinksStyle('none'), '@media print { main a[href^="http://"]::after, main a[href^="https://"]::after { content: none; } }');
  assert.deepEqual(printLinks('<p><a href="#x">x</a></p>', 'endnotes'), { html: '<p><a href="#x">x</a></p>', count: 0 }, 'no web links, no Links list');
});

test('printLinks leaves screen styles unchanged: every new rule outside @media print hides print-only parts', () => {
  for (const mode of ['inline', 'none']) assert.equal(screenRules(printLinksStyle(mode)).trim(), '', mode);
  assert.equal(screenRules(printLinksStyle('endnotes')).trim(), '@media screen { .pd-link-ref, .pd-print-links { display: none; } }');
});

// The cases below run the CLI, which needs the React build (CI).

test('render --standalone prints web link addresses by default, not after #links nor twice for a bare link', () => {
  const r = run([]);
  assert.equal(r.status, 0, r.stderr);
  const css = styles(r.stdout).find((s) => s.includes('data-pd-bare-link'));
  assert.ok(css, 'a <style> holds the print link rules');
  assert.match(css, /main a\[href\^="https:\/\/"\]::after \{ content: " \(" attr\(href\) "\)"/);
  assert.match(r.stdout, /<a href="https:\/\/example\.org\/bare"[^>]* data-pd-bare-link>/);
  assert.doesNotMatch(r.stdout, /pd-link-ref|pd-print-links/);
});

test('render --standalone --print-links endnotes writes numbered superscripts and a print-only Links list in order', () => {
  const r = run(['--print-links', 'endnotes']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /the tide tables<\/a><sup class="pd-link-ref">1<\/sup>/);
  assert.match(r.stdout, /the harbour office<\/a><sup class="pd-link-ref">2<\/sup>/);
  assert.equal(r.stdout.match(/class="pd-link-ref"/g).length, 2, 'the #link and the bare link get no number');
  assert.match(r.stdout, /<section class="pd-print-links" aria-label="Links">\n<h2>Links<\/h2>\n<ol>\n<li>https:\/\/example\.org\/tides<\/li>\n<li>http:\/\/example\.org\/office<\/li>\n<\/ol>\n<\/section>/);
  assert.ok(styles(r.stdout).some((s) => s.includes('.pd-print-links { display: none; }')));
});

test('render --standalone --print-links none removes the addresses and endnotes, even under --print', () => {
  const plain = run(['--print-links', 'none']);
  assert.equal(plain.status, 0, plain.stderr);
  assert.doesNotMatch(plain.stdout, /data-pd-bare-link|pd-link-ref|pd-print-links/);
  assert.ok(!styles(plain.stdout).includes(printLinksStyle('inline')), 'no address rule');
  const printed = run(['--print', '--print-links', 'none']);
  assert.equal(printed.status, 0, printed.stderr);
  assert.ok(styles(printed.stdout).includes(printLinksStyle('none')), "--print's address rule is overridden");
});

test('render --standalone screen styles are unchanged by the print link rules', () => {
  const on = run([]);
  const off = run(['--print-links', 'none']);
  assert.equal(on.status, 0, on.stderr);
  const sheet = printLinksStyle('inline');
  assert.ok(on.stdout.includes(`<style>\n${sheet}\n</style>\n`));
  assert.equal(on.stdout.replace(`<style>\n${sheet}\n</style>\n`, '').replace(' data-pd-bare-link', ''), off.stdout, 'only the print rules and the bare-link mark differ');
});

test('--print-links is a usage error off a standalone html page or with an unknown value', () => {
  const cases = [
    [['render', '--format', 'html', '--print-links', 'inline'], '--print-links is for --format html --standalone'],
    [['render', '--format', 'html', '--standalone', '--print-links', 'footnotes'], '--print-links must be inline, endnotes or none, not "footnotes"'],
  ];
  for (const [args, words] of cases) {
    const r = spawnSync(process.execPath, [bin, ...args], { cwd: root, input: JSON.stringify(DOC), encoding: 'utf8' });
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.includes(words), `${args.join(' ')}: ${r.stderr}`);
  }
});
