// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --print-links: a printed page still says where its web links go. inline (the
// default) prints each address after its link's words, endnotes numbers the links and ends the page with a Links
// list, none prints neither. #links and links whose words are their address get nothing; the screen page is unchanged.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { printLinks } from './print-links.js';
import { standalonePage } from './shared.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const plain = (value) => ({ type: 'text', value });
const DOC = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'paragraph', content: [plain('See the '), link('tide tables', 'https://example.org/tides'), plain(' and the '), link('harbour map', 'http://example.org/map'), plain('.')] },
    { type: 'paragraph', content: [plain('Back to '), link('the top', '#tides'), plain(', or '), link('https://example.org/office', 'https://example.org/office'), plain(' and the '), link('tables again', 'https://example.org/tides'), plain('.')] },
  ],
};

const styles = (page) => [...page.matchAll(/<style>\n([\s\S]*?)\n<\/style>/g)].map((m) => m[1]);
const linkSheet = (page) => styles(page).find((s) => s.includes('attr(href)') && s.includes('main a['));
const bodyOf = (page) => page.slice(page.indexOf('</head>'));

test('the default print CSS writes each web link address after its words, not after #links or links already showing their address', () => {
  const r = run([], DOC);
  assert.equal(r.status, 0, r.stderr);
  const css = linkSheet(r.stdout);
  assert.ok(css, 'a <style> holds the print link rules');
  assert.match(css, /^@media print \{\n/, 'the rules are print only');
  assert.match(css, /main a\[href\^="https:\/\/" i\]::after[^{]*\{ content: " \(" attr\(href\) "\)"; font-size: 0\.85em; overflow-wrap: anywhere; \}/, 'the address follows in small text and long ones wrap');
  assert.match(css, /main a\[href="https:\/\/example\.org\/office"\]::after \{ content: none; \}/, 'a link whose words are its address gets no copy');
  assert.doesNotMatch(css, /#tides|example\.org\/tides/, 'a #link and a link with words of its own need no rule of their own');
  assert.doesNotMatch(bodyOf(r.stdout), /pd-link-ref|pd-link-notes/, 'nothing is added to the page body');
});

test('--print-links none takes the link rules out, and the page is otherwise byte for byte the default page', () => {
  const on = run([], DOC);
  const off = run(['--print-links', 'none'], DOC);
  assert.equal(off.status, 0, off.stderr);
  assert.equal(linkSheet(off.stdout), undefined, 'no link rules');
  assert.doesNotMatch(off.stdout, /pd-link-ref|pd-link-notes/);
  assert.equal(on.stdout.replace(`<style>\n${linkSheet(on.stdout)}\n</style>\n`, ''), off.stdout, 'only the print link rules differ');
});

test('--print-links endnotes numbers each web link in superscript and ends the page with a Links list, addresses in order, hidden on screen', () => {
  const r = run(['--print-links', 'endnotes'], DOC);
  assert.equal(r.status, 0, r.stderr);
  const body = bodyOf(r.stdout);
  const refs = [...body.matchAll(/<\/a><sup class="pd-link-ref">(\d+)<\/sup>/g)].map((m) => m[1]);
  assert.deepEqual(refs, ['1', '2', '1'], 'two addresses, the tide tables linked twice under one number');
  assert.match(body, />tide tables<\/a><sup class="pd-link-ref">1<\/sup>/);
  assert.match(body, />harbour map<\/a><sup class="pd-link-ref">2<\/sup>/);
  assert.match(body, />the top<\/a>, or /, 'a #link gets no number');
  assert.match(body, />https:\/\/example\.org\/office<\/a> and/, 'a link showing its address gets no number');
  assert.match(body, /<section class="pd-link-notes">\n<h2>Links<\/h2>\n<ol>\n<li>https:\/\/example\.org\/tides<\/li>\n<li>http:\/\/example\.org\/map<\/li>\n<\/ol>\n<\/section>\n<\/main>/, 'the list ends the page');
  const css = styles(r.stdout).find((s) => s.includes('.pd-link-notes'));
  assert.match(css, /^@media screen \{\n {2}\.pd-link-ref, \.pd-link-notes \{ display: none; \}\n\}/, 'screens show neither');
  assert.doesNotMatch(css, /attr\(href\)/, 'no address after the words as well');
  assert.equal(linkSheet(r.stdout), undefined);
});

test('with --print, endnotes and none leave the print sheet without link addresses; inline keeps them', () => {
  for (const [mode, has] of [['inline', true], ['endnotes', false], ['none', false]]) {
    const r = run(['--print', '--print-links', mode], DOC);
    assert.equal(r.status, 0, r.stderr);
    const print = styles(r.stdout).find((s) => s.includes('.pd-cover'));
    assert.equal(/a\[href\^="https:\/\/"\]::after/.test(print), has, `--print-links ${mode}`);
  }
});

test('the screen page is unchanged: a page with no web link is byte for byte the same in every mode', () => {
  const page = { title: 'Harbour', css: '', body: '<p>Go <a href="#tides">up</a> or <a href="https://example.org">example.org</a>.</p>\n' };
  const before = standalonePage(page);
  for (const mode of ['inline', 'endnotes', 'none']) assert.equal(standalonePage({ ...page, printLinks: mode }), before, mode);
  assert.ok(before.includes(page.body), 'the body is as given');
});

test('addresses are read from escaped HTML and written back escaped, so none closes the style or the list', () => {
  const body = '<p><a href="https://example.org/?a=1&amp;b=&quot;&lt;/style&gt;">words</a> <a href="https://example.org/x&lt;y">https://example.org/x&lt;y</a></p>\n';
  const inline = printLinks(body, 'inline');
  assert.equal(inline.body, body);
  assert.doesNotMatch(inline.style, /<\/style/i);
  assert.match(inline.style, /main a\[href="https:\/\/example\.org\/x\\3c y"\]::after \{ content: none; \}/, 'the address as a CSS string');
  const notes = printLinks(body, 'endnotes');
  assert.match(notes.body, /<li>https:\/\/example\.org\/\?a=1&#38;b=&#34;&#60;\/style&#62;<\/li>/);
  assert.equal(notes.body.match(/class="pd-link-ref"/g).length, 1);
});

test('--print-links is for --format html --standalone and takes inline, endnotes or none', () => {
  const bad = run(['--print-links', 'footnotes'], DOC);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--print-links must be inline, endnotes or none, not "footnotes"/);
  const loose = spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--print-links', 'none'], { cwd: root, input: JSON.stringify(DOC), encoding: 'utf8' });
  assert.equal(loose.status, 2);
  assert.match(loose.stderr, /--print-links is for --format html --standalone/);
});
