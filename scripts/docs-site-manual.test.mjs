import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';
import { MANUAL_PAGES, manualHref, partId } from './lib/docs-manual.mjs';
import { htmlFiles, siteHtmlProblems } from './lib/docs-site-html.mjs';
import { MIN_BLOCK_GOLDENS } from './lib/pack.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-site-manual-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const site = path.join(tmp, 'site');
generateDocsSite(site);
const manual = fs.readFileSync(path.join(site, 'manual.html'), 'utf8');
const index = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
const blockTypes = [...index.matchAll(/<li data-names="[^"]*" data-fields="[^"]*"><a href="blocks\/([^"]+)\.html">/g)].map((m) => m[1]);

test('manual.html holds every nav page, then every block type in the index order, under one contents list', () => {
  assert.ok(blockTypes.length >= MIN_BLOCK_GOLDENS, 'the index lists no block types');
  const parts = [...MANUAL_PAGES, ...blockTypes.map((type) => `blocks/${type}.html`)].map(partId);
  const contents = /<nav class="manual-contents"[^>]*>([\s\S]*?)<\/nav>/.exec(manual)?.[1] ?? '';
  assert.deepEqual([...contents.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]).filter((id) => id !== 'appendix'), parts);
  assert.equal(manual.match(/<nav class="manual-contents"/g).length, 1, 'more than one contents list');
  assert.equal(manual.match(/<nav class="contents"/g), null, 'a page kept its own contents list');
  const sections = [...manual.matchAll(/<section class="part[^"]*" id="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(sections, parts);
  for (const file of MANUAL_PAGES) {
    const h1 = /<h1>([\s\S]*?)<\/h1>/.exec(/<main>([\s\S]*)<\/main>/.exec(fs.readFileSync(path.join(site, file), 'utf8'))[1])[1];
    assert.ok(manual.includes(`<h1>${h1}</h1>`), `${file}'s heading is not in the manual`);
  }
  assert.ok(manual.indexOf('id="appendix"') > manual.indexOf(`id="${partId('recipes.html')}"`), 'the appendix is not after the pages');
  assert.match(manual, /@media print \{[^]*break-before: page[^]*a\[href\^="http"\]::after/);
  assert.equal(/<script\b/.test(/<main>([\s\S]*)<\/main>/.exec(manual)[1]), false, 'a page brought its script');
});

test('every id in manual.html is unique and every #link in it resolves', () => {
  const problems = siteHtmlProblems(site, htmlFiles(site)).filter((p) => p.startsWith('manual.html:'));
  assert.deepEqual(problems, [], problems.join('\n'));
  assert.ok((manual.match(/href="#/g) ?? []).length > 500, 'the manual holds few in-page links');
  assert.ok(manual.includes(`id="${partId('codes.html')}-unknown_block_type"`), 'the codes page ids are not prefixed with its name');
});

test('a link between pages becomes an in-page anchor; a link to a page outside the manual stays a page link', () => {
  const parts = new Set([...MANUAL_PAGES, 'blocks/paragraph.html']);
  assert.equal(manualHref('cli.html', 'lint-rules.html#table-head', parts), '#lint-rules-table-head');
  assert.equal(manualHref('cli.html', 'formats.html', parts), '#formats');
  assert.equal(manualHref('cli.html', '#check', parts), '#cli-check');
  assert.equal(manualHref('blocks/paragraph.html', '../codes.html#unknown_block_type', parts), '#codes-unknown_block_type');
  assert.equal(manualHref('blocks/paragraph.html', '../playground.html#example=block-paragraph', parts), 'playground.html#example=block-paragraph');
  assert.equal(manualHref('blocks/paragraph.html', '../css/paper-surface.css', parts), 'css/paper-surface.css');
  assert.equal(manualHref('spec.html', 'https://example.com/a#b', parts), 'https://example.com/a#b');
  assert.ok(manual.includes('id="lint-rules-table-head"'), 'the lint rule anchor is missing');
  const cli = /<section class="part" id="cli">([\s\S]*?)<\/section><section class="part" id="mcp">/.exec(manual)?.[1] ?? '';
  assert.ok(cli.includes('href="#formats"'), 'the CLI page link to Formats is not an in-page anchor');
  assert.equal(/href="(?:\.\.\/)?(?:lint-rules|formats|codes)\.html/.test(cli), false, 'the CLI part still links to a page in the manual');
});

test('the home page and every page footer link the manual; search finds no word twice through it', () => {
  assert.match(index, /<main>[^]*href="manual.html"/);
  assert.match(fs.readFileSync(path.join(site, 'blocks', 'paragraph.html'), 'utf8'), /<footer><a href="\.\.\/manual\.html">/);
  const entries = JSON.parse(fs.readFileSync(path.join(site, 'search.json'), 'utf8')).entries.filter((entry) => entry.page === 'manual.html');
  assert.equal(entries.length, 1, 'search indexes the manual\'s copies of other pages');
});

test('two builds give the same manual.html bytes', () => {
  const again = path.join(tmp, 'again');
  generateDocsSite(again);
  assert.ok(fs.readFileSync(path.join(again, 'manual.html')).equals(fs.readFileSync(path.join(site, 'manual.html'))), 'manual.html differs between builds');
});
