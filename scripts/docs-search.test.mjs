import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CODES } from '@portable-doc/validate';
import { pageSections, searchBox, searchIndex, snippetOf } from './docs-search.mjs';
import { generateDocsSite } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-search-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('pageSections cuts a page at each id, keeps code apart as its distinct words and leaves out scripts, sample docs and hidden parts', () => {
  const html = '<title>Guide &amp; more · PortableDoc</title><header>Header words</header><main><h1>Guide</h1><p>Top words.</p>'
    + '<pre class="source"><code>listing &quot;a&quot; listing</code></pre><script>run()</script><div class="find" hidden><label>Find</label></div>'
    + '<h2 id="one">One<a class="anchor" href="#one" aria-label="Link to this section">#</a></h2><p>First &lt;part&gt;.</p>'
    + '<div class="golden bp-paper-surface"><div><h2 id="inside">Sample</h2></div><p>sample words</p></div>'
    + '<section class="code" id="two"><h2><a href="#two"><code>two</code></a></h2><p>Second part.</p></section></main>';
  assert.deepEqual(pageSections(html), [
    { title: 'Guide & more', heading: 'Guide', anchor: '', text: 'Top words.', code: 'listing "a"' },
    { title: 'Guide & more', heading: 'One', anchor: 'one', text: 'First <part>.' },
    { title: 'Guide & more', heading: 'two', anchor: 'two', text: 'Second part.' },
  ]);
});

test('searchIndex needs every word, ranks a heading match first and keeps at most the limit', () => {
  const entries = [
    { page: 'a.html', title: 'A', heading: 'Intro', anchor: '', text: 'links and more links' },
    { page: 'b.html', title: 'B', heading: 'Links', anchor: 'links', text: 'nothing else' },
    { page: 'c.html', title: 'C', heading: 'Other', anchor: '', text: 'links only' },
  ];
  assert.deepEqual(searchIndex(entries, 'LINKS').map((entry) => entry.page), ['b.html', 'a.html', 'c.html']);
  assert.deepEqual(searchIndex(entries, 'links more').map((entry) => entry.page), ['a.html']);
  assert.deepEqual(searchIndex(entries, 'links', 1).map((entry) => entry.page), ['b.html']);
  assert.deepEqual(searchIndex(entries, '  '), []);
  const coded = [...entries, { page: 'd.html', title: 'D', heading: 'Code', anchor: '', text: 'prose', code: 'links_tool' }];
  assert.deepEqual(searchIndex(coded, 'links_tool').map((entry) => entry.page), ['d.html'], 'a word only code holds finds its section');
  assert.deepEqual(searchIndex(coded, 'links').map((entry) => entry.page), ['b.html', 'a.html', 'c.html', 'd.html'], 'code weighs least');
  assert.equal(snippetOf('short text', 'text'), 'short text');
  assert.match(snippetOf(`${'word '.repeat(40)}target and after`, 'target'), /^… .*target and after$/);
});

test('the header box is hidden until its script runs, then lists matches as links that arrow keys pick and Escape closes', async () => {
  const html = searchBox('../');
  assert.match(html, /^<div class="site-search" data-base="\.\.\/" hidden>/);
  assert.doesNotMatch(html, /(?:href|src)="/, 'the box links nothing itself');
  const dom = new JSDOM(`<!doctype html><header>${html}</header>`, { runScripts: 'dangerously' });
  try {
    const { document, Event, KeyboardEvent } = dom.window;
    const entries = [{ page: 'mcp.html', title: 'MCP server', heading: 'Ops', anchor: 'ops', text: 'set-link fixes an address' }];
    dom.window.fetch = async (url) => ({ json: async () => (url === '../search.json' ? { entries } : {}) });
    const box = document.getElementById('site-search');
    const list = document.getElementById('site-search-results');
    assert.equal(document.querySelector('.site-search').hidden, false, 'the script shows the box');
    box.dispatchEvent(new Event('focus'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    box.value = 'set-link';
    box.dispatchEvent(new Event('input'));
    assert.equal(list.hidden, false);
    assert.deepEqual([...list.querySelectorAll('a')].map((link) => link.getAttribute('href')), ['../mcp.html#ops']);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    assert.equal(list.querySelector('[role=option]').getAttribute('aria-selected'), 'true');
    assert.equal(box.getAttribute('aria-activedescendant'), 'site-search-0');
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    assert.equal(list.hidden, true);
  } finally {
    dom.window.close();
  }
});

test('the built search.json covers the spec, command line, MCP and codes pages, and set-link finds the MCP section first', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const { entries } = JSON.parse(fs.readFileSync(path.join(out, 'search.json'), 'utf8'));
  const has = (page, anchor) => entries.some((entry) => entry.page === page && entry.anchor === anchor);
  assert.ok(has('spec.html', 'spec'), 'no spec.html#spec');
  assert.ok(has('cli.html', 'validate'), 'no cli.html#validate');
  assert.ok(has('mcp.html', 'prompts'), 'no mcp.html#prompts');
  assert.ok(has('codes.html', CODES[0]), `no codes.html#${CODES[0]}`);
  assert.ok(entries.some((entry) => entry.page.startsWith('blocks/')), 'no block page');
  assert.ok(!entries.some((entry) => entry.page.startsWith('fixtures/')), 'a golden snapshot is indexed');
  const pages = new Map();
  for (const entry of entries.filter((e) => e.anchor)) {
    if (!pages.has(entry.page)) pages.set(entry.page, fs.readFileSync(path.join(out, entry.page), 'utf8'));
    assert.ok(pages.get(entry.page).includes(`id="${entry.anchor}"`), `${entry.page}#${entry.anchor} has no element`);
  }
  const [first] = searchIndex(entries, 'set-link');
  assert.equal(first?.page, 'mcp.html');
  assert.match(first.text, /set-link/);
  for (const file of ['index.html', 'spec.html', 'blocks/paragraph.html']) {
    const base = file.startsWith('blocks/') ? '../' : '';
    assert.ok(fs.readFileSync(path.join(out, file), 'utf8').includes(`<div class="site-search" data-base="${base}" hidden>`), `${file}: no search box`);
  }
});
