// SPDX-License-Identifier: Apache-2.0
// The docs site's Writing style page is the guide lint --style-guide writes for the site's own config, built
// with the site: its sections are the guide's headings in order, the Lint rules page links it, it is in the
// nav, the search list and llms.txt, and two builds give the same bytes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';
import { siteStyleGuide } from './lib/docs-writing-style.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-style-guide-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const site = path.join(tmp, 'site');
generateDocsSite(site);
const read = (file, dir = site) => fs.readFileSync(path.join(dir, file), 'utf8');
const words = (block) => (block.content ?? []).map((n) => n.value ?? '').join('');

test('writing-style.html holds the guide lint --style-guide writes for the site config, its headings in order', () => {
  const guide = siteStyleGuide();
  // The site's Markdown renderer puts each heading one level down: the guide's ## is an <h3>, its ### an <h4>.
  const want = guide.blocks.filter((b) => b.type === 'heading').map((b) => [b.level + 1, words(b)]);
  assert.ok(want.some(([level]) => level === 3) && want.some(([level]) => level === 4), 'the guide has sections and rules');
  const html = read('writing-style.html');
  // Each heading is <hN id="…">its words<a class="anchor" …>#</a></hN>.
  const got = [...html.matchAll(/<h([34]) id="[^"]+">([^<]*)</g)].map(([, level, text]) => [Number(level), text]);
  assert.deepEqual(got, want);
  assert.match(html, /<h1>Writing style<\/h1>/);
  assert.ok(html.includes(guide.blocks.find((b) => b.type === 'paragraph').content[0].value.split(':')[0]), 'the guide\'s opening line');
  const manifest = JSON.parse(read('build-manifest.json'));
  assert.equal(manifest.writingStyle.page, 'writing-style.html');
});

test('the Lint rules page links the Writing style page, and every page has it in the nav', () => {
  assert.match(read('lint-rules.html'), /<main>[^]*<a href="writing-style\.html">Writing style<\/a>/);
  for (const page of ['index.html', 'lint-rules.html', 'writing-style.html']) {
    assert.match(read(page), /<nav><[^]*<a href="lint-rules\.html">Lint rules<\/a><a href="writing-style\.html">Writing style<\/a>/, `${page}: nav`);
  }
  assert.match(read('blocks/paragraph.html'), /<a href="\.\.\/writing-style\.html">Writing style<\/a>/);
});

test('the Writing style page is in the search list and in llms.txt', () => {
  const entries = JSON.parse(read('search.json')).entries.filter((entry) => entry.page === 'writing-style.html');
  assert.ok(entries.length > 1, 'search indexes the page\'s sections');
  const first = siteStyleGuide().blocks.find((b) => b.type === 'heading' && b.level === 2);
  assert.ok(entries.some((entry) => entry.heading === words(first)), 'a section heading is searchable');
  assert.match(read('llms.txt'), /^- \[Writing style\]\(writing-style\.html\): /m);
});

test('two builds give the same writing-style.html bytes', () => {
  const again = path.join(tmp, 'again');
  generateDocsSite(again);
  assert.ok(fs.readFileSync(path.join(again, 'writing-style.html')).equals(fs.readFileSync(path.join(site, 'writing-style.html'))), 'writing-style.html differs between builds');
});
