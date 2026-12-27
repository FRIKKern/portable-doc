// SPDX-License-Identifier: Apache-2.0
// render --standalone --search: the doc's search index, built as portable-doc index builds it, and the browser-safe
// reader (search-reader.js), both inline in the page, with a search box that ranks the page's sections as search does.
// No fetch and no other file: the index is a JSON data block, the reader and box one script the page's policy allows by hash.

import fs from 'node:fs';
import { indexBuilder } from './index-file.js';

export const MAX_SEARCH_BYTES = 2 * 1024 * 1024;

// The reader as a classic script: its exports become plain names inside the page script's own scope.
const READER = fs.readFileSync(new URL('./search-reader.js', import.meta.url), 'utf8').replace(/^export /gm, '');

// The box: typing shows up to ten ranked sections; arrows move, Enter or a click scrolls there and marks the words briefly.
// What is closed around the hit opens first: <details> here, tabs by the pd-reveal event render-tabs.js listens for.
const BOX = `
const index = JSON.parse(document.getElementById('pd-search-index').textContent);
const box = document.getElementById('pd-search');
const input = document.getElementById('pd-search-q');
const list = document.getElementById('pd-search-hits');
const note = document.getElementById('pd-search-note');
const main = document.querySelector('main');
const anchors = new Set();
for (const s of index.sections) if (s[2] !== null) anchors.add(s[2]);
let rows = [];
let wanted = [];
let at = -1;
let timer;
const pick = (i) => {
  at = i;
  const items = list.children;
  for (let n = 0; n < items.length; n++) items[n].setAttribute('aria-selected', n === i ? 'true' : 'false');
  if (i < 0) input.removeAttribute('aria-activedescendant');
  else {
    input.setAttribute('aria-activedescendant', 'pd-search-hit-' + i);
    items[i].scrollIntoView({ block: 'nearest' });
  }
};
const unmark = () => {
  for (const m of main.querySelectorAll('mark.pd-hit')) m.replaceWith(m.textContent);
  main.normalize();
};
const reveal = (el) => {
  for (let p = el; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
  el.dispatchEvent(new Event('pd-reveal', { bubbles: true }));
};
// Where the row's snippet is from: the text with most of the words, the name of its tab counted, the first of equals
// but for one in the same tabs that is open already. A tab's name alone counts least, and stands for its panel.
const hitOf = (found) => {
  let top = [];
  let most = 0;
  for (const [el, words] of found) {
    const panel = el.closest('[role="tabpanel"]');
    const name = panel && document.getElementById(panel.getAttribute('aria-labelledby'));
    if (name) for (const w of wordsOf(name.textContent)) if (wanted.includes(w.word)) words.add(w.word);
    const score = el.closest('[role="tablist"]') ? 0.5 : words.size;
    if (score > most) top = [];
    most = Math.max(most, score);
    if (score === most) top.push(el);
  }
  const first = top[0];
  if (!first) return null;
  if (most < 1) return document.getElementById(first.getAttribute('aria-controls')) || first;
  let tabs = null;
  for (let p = first; p; p = p.parentElement) if (p.matches('.bp-tabs, .bp-code-tabs')) tabs = p;
  return (tabs && top.find((el) => tabs.contains(el) && !el.closest('[hidden]'))) || first;
};
// Marks the words from the start to the next section, and gives the element holding the hit, null when only the heading does.
const mark = (start) => {
  clearTimeout(timer);
  unmark();
  const walk = document.createTreeWalker(main, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  if (start) walk.currentNode = start;
  const texts = [];
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) texts.push(n);
    else if (n !== start && /^H[1-6]$/.test(n.tagName) && anchors.has(n.id)) break;
  }
  const found = new Map();
  for (const node of texts) {
    const hits = wordsOf(node.data).filter((w) => wanted.includes(w.word));
    if (!hits.length) continue;
    if (!start || !start.contains(node)) {
      const el = node.parentElement.closest('button, p, li, pre, td, th, dt, dd, figcaption, summary, div');
      if (!found.has(el)) found.set(el, new Set());
      for (const w of hits) found.get(el).add(w.word);
    }
    const parts = document.createDocumentFragment();
    let from = 0;
    for (const w of hits) {
      const m = document.createElement('mark');
      m.className = 'pd-hit';
      m.textContent = node.data.slice(w.at, w.end);
      parts.append(node.data.slice(from, w.at), m);
      from = w.end;
    }
    parts.append(node.data.slice(from));
    node.replaceWith(parts);
  }
  timer = setTimeout(unmark, 2500);
  return hitOf(found);
};
const go = (i) => {
  const start = rows[i].anchor === null ? null : document.getElementById(rows[i].anchor);
  const hit = mark(start);
  if (start) reveal(start);
  if (hit) reveal(hit);
  // The section's heading, unless opening the hit closed the tab the heading is in.
  const to = start && hit && start.closest('[hidden]') ? hit : start || main;
  to.scrollIntoView({ block: 'start' });
};
const show = () => {
  wanted = queryWords(input.value);
  rows = wanted.length ? searchFile(index, input.value) : [];
  list.replaceChildren();
  rows.forEach((r, i) => {
    const li = document.createElement('li');
    li.id = 'pd-search-hit-' + i;
    li.setAttribute('role', 'option');
    const head = document.createElement('strong');
    head.textContent = r.heading === null ? document.title : r.heading;
    const text = document.createElement('span');
    r.snippet.split('**').forEach((part, n) => {
      if (n % 2 === 0) return text.append(part);
      const b = document.createElement('mark');
      b.textContent = part;
      text.append(b);
    });
    li.append(head, text);
    li.addEventListener('mousedown', (e) => e.preventDefault());
    li.addEventListener('click', () => go(i));
    list.append(li);
  });
  list.hidden = !rows.length;
  input.setAttribute('aria-expanded', rows.length ? 'true' : 'false');
  note.textContent = !wanted.length ? '' : rows.length ? rows.length + (rows.length === 1 ? ' section' : ' sections') : 'No section holds those words';
  pick(rows.length ? 0 : -1);
};
input.addEventListener('input', show);
input.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' && rows.length) pick((at + 1) % rows.length);
  else if (e.key === 'ArrowUp' && rows.length) pick((at - 1 + rows.length) % rows.length);
  else if (e.key === 'Enter' && at >= 0) go(at);
  else if (e.key === 'Escape') {
    input.value = '';
    show();
  } else return;
  e.preventDefault();
});
box.hidden = false;
`;

/** The page's one search script: the reader, then the box in a block of its own, so no name of the reader is shadowed by accident. */
export const SEARCH_SCRIPT = `(() => {\n${READER}\n{${BOX}}\n})();\n`;
if (/<\/script|<!--/i.test(SEARCH_SCRIPT)) throw new Error('the search script would close its <script> element');

const STYLE = `<style>
.pd-search { max-width: 48rem; margin: 0 auto 1.5rem; position: sticky; top: 0; z-index: 1; padding: .5rem 0; background: Canvas; }
.pd-search input { width: 100%; box-sizing: border-box; font: inherit; padding: .5rem .75rem; }
.pd-search ol { list-style: none; margin: .25rem 0 0; padding: 0; max-height: 60vh; overflow: auto; border: 1px solid GrayText; background: Canvas; }
.pd-search li { padding: .5rem .75rem; cursor: pointer; }
.pd-search li span { display: block; font-size: .875em; }
.pd-search li[aria-selected="true"] { background: Highlight; color: HighlightText; }
.pd-search-note { font-size: .875em; }
mark.pd-hit { outline: 2px solid Mark; }
@media print { .pd-search { display: none !important; } }
</style>`;

// Hidden until the script shows it, so with scripts off the page has no box that does nothing.
const BOX_HTML = `<div class="pd-search" id="pd-search" role="search" hidden>
<label for="pd-search-q">Search this page</label>
<input id="pd-search-q" type="search" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pd-search-hits">
<ol id="pd-search-hits" role="listbox" aria-label="Sections" hidden></ol>
<div class="pd-search-note" id="pd-search-note" aria-live="polite"></div>
</div>`;

const size = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB (${bytes} bytes)`;

/**
 * The search parts of a standalone page for `doc`: { index (the index file's value), style (for <head>), top (the box,
 * before <main>), end (the index as a JSON data block), script }, or { refused } when the index is over MAX_SEARCH_BYTES.
 * Every < in the JSON is written as the escape u003c, so no doc text can close the data block or open a comment in it.
 */
export function searchParts(doc, { max = MAX_SEARCH_BYTES } = {}) {
  const builder = indexBuilder();
  builder.add('', '', doc);
  const { value, text, bytes } = builder.done();
  if (bytes > max) return { refused: `the search index is ${size(bytes)}, over the ${max / 1024 / 1024} MB a page holds inline` };
  const json = text.trim().replace(/</g, '\\u003c');
  return { index: value, style: STYLE, top: BOX_HTML, end: `<script type="application/json" id="pd-search-index">${json}</script>`, script: SEARCH_SCRIPT };
}
