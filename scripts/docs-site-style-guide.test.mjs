import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';
import { siteStyleGuide, styleGuideBody } from './lib/docs-style-guide.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-site-style-guide-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const site = path.join(tmp, 'site');
generateDocsSite(site);
const read = (file, dir = site) => fs.readFileSync(path.join(dir, file), 'utf8');

test('style-guide.html holds the sections and rules lint --style-guide gives for the site\'s portable-doc.json, in order', () => {
  const guide = siteStyleGuide();
  const want = guide.blocks.filter((b) => b.type === 'heading').map((b) => [`h${b.level + 1}`, b.content[0].value]);
  assert.ok(want.some(([, text]) => text === 'Headings'), 'the guide has no Headings section');
  const page = read('style-guide.html');
  const article = /<article class="spec">([\s\S]*)<\/article>/.exec(page)?.[1] ?? '';
  const got = [...article.matchAll(/<(h[2-6]) id="[^"]*">([^<]*)<\/\1>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(got, want);
  assert.match(page, /<h1>Writing style<\/h1>/);
  assert.equal(JSON.parse(read('build-manifest.json')).styleGuide.page, 'style-guide.html');
});

test('the Lint rules page and the nav link it, and it is in the search list and llms.txt', () => {
  assert.match(read('lint-rules.html'), /<main>[^]*<a href="style-guide\.html">Writing style<\/a>/);
  assert.match(read('index.html'), /<nav>.*<a href="lint-rules\.html">Lint rules<\/a><a href="style-guide\.html">Writing style<\/a>/);
  assert.ok(JSON.parse(read('search.json')).entries.some((entry) => entry.page === 'style-guide.html'), 'search.json has no style-guide.html');
  assert.match(read('llms.txt'), /- \[Writing style\]\(style-guide\.html\): /);
});

test('two builds write the same style-guide.html, byte for byte', () => {
  const again = path.join(tmp, 'again');
  generateDocsSite(again);
  assert.equal(read('style-guide.html', again), read('style-guide.html'));
});

test('the guide follows the portable-doc.json it is built from: an ignored rule is listed off', () => {
  const dir = path.join(tmp, 'config');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ root: true, lint: { ignore: ['long-sentence'] } }));
  const guide = siteStyleGuide(dir);
  const off = guide.blocks.find((b) => b.type === 'list');
  assert.ok(off.items.some((item) => item.content[0].value === 'long-sentence: in lint.ignore'), 'long-sentence is not listed off');
  const body = styleGuideBody(guide, (markdown) => `<pre>${markdown.length}</pre>`);
  assert.match(body, /^<h1>Writing style<\/h1>[^]*href="lint-rules\.html"/);
});
