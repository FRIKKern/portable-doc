import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';
import { manualPart } from './lib/docs-manual.mjs';
import { htmlFiles, siteHtmlProblems } from './lib/docs-site-html.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-site-manual-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const site = path.join(tmp, 'site');
generateDocsSite(site);
const read = (file) => fs.readFileSync(path.join(site, file), 'utf8');
const manual = read('manual.html');
const main = /<main>([\s\S]*)<\/main>/.exec(manual)[1];

test('manual.html holds every nav page in order, then each block type in the home page order, under one contents list', () => {
  const blocks = [...read('index.html').matchAll(/<a href="blocks\/([^"]+)\.html">/g)].map((m) => `blocks-${m[1]}`);
  assert.ok(blocks.length > 50, 'the home page lists no block types');
  const parts = [...main.matchAll(/<section class="part" id="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(parts, ['spec', 'codes', 'lint-rules', 'cli', 'mcp', 'formats', 'old-names', 'starters', 'examples', 'appendix', ...blocks]);
  assert.equal(main.match(/<nav class="contents"/g).length, 1, 'one contents list');
  const contents = /<nav class="contents"[\s\S]*?<\/nav>/.exec(main)[0];
  for (const part of parts) assert.ok(contents.includes(`<a href="#${part}">`), `the contents list has no #${part}`);
  assert.ok(contents.includes('<a href="#lint-rules--table-head">'), 'the contents list has no lint rule');
  assert.match(read('index.html'), /<main>[\s\S]*<a href="manual\.html">/, 'the home page links the manual');
  assert.match(read('cli.html'), /<footer><a href="manual\.html">/, 'the footer links the manual');
  assert.match(manual, /@media print \{[\s\S]*body > header[\s\S]*break-before: page[\s\S]*attr\(href\)/, 'no print stylesheet');
});

test('every id in manual.html is unique and every #link in it resolves', () => {
  const problems = siteHtmlProblems(site, htmlFiles(site)).filter((p) => p.startsWith('manual.html:'));
  assert.deepEqual(problems, [], problems.join('\n'));
  const ids = new Set([...manual.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  // A sample doc drawn on a page may link to headings it does not hold (a lone toc block), so samples are left out.
  const golden = main.replace(/<div class="golden[\s\S]*?<\/div>(?=\s*<h[23]>(?:Input|JSON)<)/g, '');
  const missing = [...golden.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]).filter((id) => !ids.has(decodeURIComponent(id)));
  assert.deepEqual(missing, [], 'in-page links with no id behind them');
  for (const page of ['spec', 'codes', 'lint-rules', 'cli', 'mcp', 'formats', 'old-names', 'starters', 'examples']) {
    assert.ok(!main.includes(`href="${page}.html`), `a link to ${page}.html was left as a page link`);
  }
  assert.ok(!main.includes('href="blocks/'), 'a link to a block page was left as a page link');
  assert.ok(main.includes('<a href="#cli">Command line</a>'), 'the Starters link to the command line is not an in-page anchor');
});

test('a link from the CLI page to a lint rule becomes an in-page anchor; other addresses keep pointing out', () => {
  const parts = new Set(['cli.html', 'lint-rules.html', 'blocks/paragraph.html']);
  const html = '<main><h2 id="lint">lint</h2><a href="#lint">self</a><a href="lint-rules.html#table-head">rule</a><a href="https://example.com/x">out</a>'
    + '<a href="playground.html#example=a">try</a><a href="blocks/paragraph.html">p</a><label for="q">Q</label><input id="q"><script>x()</script></main>';
  assert.equal(manualPart('cli.html', html, parts), '<h2 id="cli--lint">lint</h2><a href="#cli--lint">self</a><a href="#lint-rules--table-head">rule</a><a href="https://example.com/x">out</a>'
    + '<a href="playground.html#example=a">try</a><a href="#blocks-paragraph">p</a><label for="cli--q">Q</label><input id="cli--q">');
  assert.equal(manualPart('blocks/paragraph.html', '<main><a href="../playground.html#example=block-paragraph">t</a><a href="../cli.html#top">c</a><nav class="neighbours"><a href="x.html">x</a></nav></main>', parts),
    '<a href="playground.html#example=block-paragraph">t</a><a href="#cli">c</a>');
});

test('two builds give manual.html with identical bytes, and search.json indexes its top alone', () => {
  const again = path.join(tmp, 'again');
  generateDocsSite(again);
  assert.ok(fs.readFileSync(path.join(again, 'manual.html')).equals(fs.readFileSync(path.join(site, 'manual.html'))), 'manual.html differs between builds');
  const entries = JSON.parse(read('search.json')).entries.filter((entry) => entry.page === 'manual.html');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].anchor, '');
});
