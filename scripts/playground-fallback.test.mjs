// The playground page carries its first example, the tour doc, already rendered inside the paper
// surface where the script mounts, so a slow connection, a search engine and a reader without
// JavaScript see a real doc. generate-docs-site.test.mjs checks the built page carries it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playgroundExamples } from './playground/examples.mjs';
import { fallbackHtml } from './playground/page.mjs';

test("fallbackHtml draws the tour's first heading inside the paper surface", () => {
  const examples = playgroundExamples();
  assert.equal(examples[0].id, 'starter', 'the tour is the doc the page opens on');
  const html = fallbackHtml(examples);
  assert.match(html, /^<div class="pg-render"><div class="bp-paper-surface bp-paper-article">[^]*<\/div><\/div>$/);
  assert.match(html, /<div class="bp-paper-surface bp-paper-article">[^]*<h1\b[^>]*>Hello, PortableDoc<\/h1>/);
  assert.doesNotMatch(html, /Loading the playground/);
  assert.equal(fallbackHtml(examples), html, 'same examples, same HTML');
});

test('fallbackHtml leaves a doc\'s text escaped, so a <script> in it never runs', () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: '<script>alert(1)</script>' }] }] };
  const html = fallbackHtml([{ id: 'x', doc }]);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});
