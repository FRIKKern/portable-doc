import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { headingAnchors } from '@portable-doc/react';
import { renderPage } from '../examples/react-app/src/render.mjs';

// The React example's Contents sidebar: one link per headingAnchors entry, each landing on an id
// the page body carries, indented by level; the page title from the doc; no sidebar without headings.

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));
const navOf = (html) => html.match(/<nav aria-label="Contents">([\s\S]*?)<\/nav>/)?.[1];

test('the starter page has one Contents link per heading anchor, each landing on a body id', () => {
  const anchors = headingAnchors(starter);
  assert.ok(anchors.length >= 2, 'the starter has headings to list');
  const html = renderPage(starter);
  const nav = navOf(html);
  assert.ok(nav, 'the page has a Contents nav');
  const links = [...nav.matchAll(/<li class="toc-l(\d)"><a href="#([^"]*)">/g)].map((m) => ({ level: Number(m[1]), id: m[2] }));
  assert.deepEqual(links, anchors.map((a) => ({ level: a.level, id: a.id })));
  const main = html.slice(html.indexOf('<main>'));
  const bodyIds = new Set([...main.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1]));
  for (const { id } of links) assert.ok(bodyIds.has(id), `#${id} lands on a heading in the body`);
  assert.ok(new Set(links.map((l) => l.level)).size > 1, 'the starter lists headings at more than one level');
  assert.match(html, /\.toc-l2\{padding-left:1rem\}/);
});

test("the page title is the doc's title, else its first heading", () => {
  const first = headingAnchors(starter)[0];
  assert.ok(renderPage(starter).includes(`<title>${first.text}</title>`));
  assert.ok(renderPage({ ...starter, title: 'A titled doc' }).includes('<title>A titled doc</title>'));
});

test('a doc without headings gets no sidebar', () => {
  const html = renderPage({ blocks: [{ type: 'paragraph', text: 'Only text.' }] });
  assert.doesNotMatch(html, /<nav/);
  assert.doesNotMatch(html, /<style>/);
  assert.match(html, /<title>PortableDoc example<\/title>/);
  assert.match(html, /<div class="bp-paper-surface">/);
});

test('a heading with markup in its text is escaped in the sidebar and the title', () => {
  const html = renderPage({ blocks: [{ type: 'heading', level: 2, text: '<script>alert(1)</script> & more' }] });
  assert.doesNotMatch(html, /<script>/);
  assert.match(navOf(html), /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; more<\/a>/);
  assert.match(html, /<title>&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; more<\/title>/);
});
