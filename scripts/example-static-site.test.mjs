import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSite, pageHref, readDocs } from '../examples/static-site/src/build.mjs';

// The static-site example: a folder of docs as linked HTML pages with an index. Importing it writes
// nothing: only `npm start` in examples/static-site writes out/.

const docs = readDocs(fileURLToPath(new URL('../examples/static-site/docs/', import.meta.url)));
const site = buildSite(docs);
const html = (file) => site.find((p) => p.file === file)?.html;

test('the two sample docs give a.html, b.html and index.html', () => {
  assert.deepEqual(docs.map((d) => d.name), ['a', 'b']);
  assert.deepEqual(site.map((p) => p.file), ['a.html', 'b.html', 'index.html']);
  for (const { html: page } of site) assert.match(page, /^<!doctype html>/);
});

test('the index links each page by its title', () => {
  const index = html('index.html');
  assert.ok(index.includes('<a href="a.html">Getting started</a>'));
  assert.ok(index.includes('<a href="b.html">Options</a>'));
});

test('a page has its title, a meta description, heading ids, and its .json link points at the .html', () => {
  const a = html('a.html');
  assert.match(a, /<title>Getting started<\/title>/);
  assert.match(a, /<meta name="description" content="[^"]*Write each page as a doc[^"]*">/);
  assert.match(a, /<h2 id="next">Next<\/h2>/);
  assert.match(a, /href="\.\/b\.html#options"/);
  assert.doesNotMatch(a, /b\.json/);
  assert.match(a, /href="https:\/\/example\.com\/spec\.json"/, 'an https link stays as it is');
  assert.match(html('b.html'), /href="\.\/a\.html"/);
});

test('pageHref rewrites only relative .json addresses', () => {
  assert.equal(pageHref('./b.json'), './b.html');
  assert.equal(pageHref('../x/b.json?v=1#top'), '../x/b.html?v=1#top');
  assert.equal(pageHref('https://example.com/b.json'), 'https://example.com/b.json');
  assert.equal(pageHref('//cdn.example.com/b.json'), '//cdn.example.com/b.json');
  assert.equal(pageHref('./b.json.txt'), './b.json.txt');
  assert.equal(pageHref('#part'), '#part');
});

test('the docs are not changed by the build', () => {
  const before = JSON.stringify(docs);
  buildSite(docs);
  assert.equal(JSON.stringify(docs), before);
});
