// SPDX-License-Identifier: Apache-2.0
// publish --search: search-index.json as index writes it, and search.html, a page that ranks every section from it in the browser.

import fs from 'node:fs';
import { indexBuilder, tooBig } from './index-file.js';
import { unlisted } from './sitemap.js';

/** The most sections search.html lists for a query. */
export const SHOWN = 20;
const READER = fs.readFileSync(new URL('./search-reader.js', import.meta.url), 'utf8');

/** `code` safe inside an HTML <script>: no </script or <!-- in it can end or bend the element. */
export const scriptSafe = (code) => code.replace(/<(\/script|!--)/gi, '<\\$1');

// The page's own code, after the reader: the box, the ?q= it carries, and each ranked section as a link with its snippet.
const PAGE = `
// The page.
const box = document.getElementById('q');
const list = document.getElementById('results');
const said = document.getElementById('said');
let index = null;
const marked = (into, text) =>
  text.split('**').forEach((part, i) => {
    if (i % 2 === 0) return void into.append(part);
    const mark = document.createElement('mark');
    mark.textContent = part;
    into.append(mark);
  });
function show() {
  const words = box.value;
  const here = new URL(location.href);
  here.searchParams.set('q', words);
  history.replaceState(null, '', here);
  list.replaceChildren();
  if (index === null) return;
  if (words.trim() === '') return void (said.textContent = '');
  const rows = searchFile(index, words, { limit: ${SHOWN} });
  said.textContent = rows.length ? rows.length + (rows.length === 1 ? ' section' : ' sections') : 'No section holds those words.';
  for (const row of rows) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    const page = row.url ?? row.file;
    link.href = page + (row.anchor ? '#' + encodeURIComponent(row.anchor) : '');
    link.textContent = row.heading ?? page;
    const where = document.createElement('small');
    where.textContent = page;
    const text = document.createElement('p');
    marked(text, row.snippet);
    item.append(link, ' ', where, text);
    list.append(item);
  }
}
box.value = new URLSearchParams(location.search).get('q') ?? '';
box.addEventListener('input', show);
document.getElementById('form').addEventListener('submit', (event) => {
  event.preventDefault();
  show();
});
fetch('search-index.json')
  .then((answer) => (answer.ok ? answer.json() : Promise.reject(new Error(answer.statusText))))
  .then(
    (value) => {
      index = value;
      said.textContent = '';
      show();
    },
    () => void (said.textContent = 'The search index could not be loaded.'),
  );
`;

/** search.html: a labelled box, the reader inline, and the sections it ranks from search-index.json beside it. */
export const searchHtml = () => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Search</title>
<style>
body { font: 16px/1.5 system-ui, sans-serif; max-width: 46rem; margin: 2rem auto; padding: 0 1rem; }
form { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; }
input { flex: 1; min-width: 12rem; font: inherit; padding: .3rem .5rem; }
li { margin: 1rem 0; }
small { color: #555; }
p { margin: .25rem 0; }
</style>
</head>
<body>
<main>
<h1>Search</h1>
<form id="form" role="search" action="search.html">
<label for="q">Search the docs</label>
<input id="q" name="q" type="search" autocomplete="off">
<button type="submit">Search</button>
</form>
<p id="said" role="status" aria-live="polite">Loading the search index…</p>
<ol id="results"></ol>
</main>
<script type="module">
${scriptSafe(READER + PAGE)}</script>
</body>
</html>
`;

/**
 * --search: [[name, text]] for search-index.json (each listed doc of `docs`, [{ id, doc }], at its address
 * under `root` with `ext`, as index and --sitemap name it) and search.html; a string says why the index is refused.
 */
export function searchFiles(docs, root, ext) {
  const builder = indexBuilder({ root, ext });
  for (const d of docs) if (!unlisted(d.doc)) builder.add(`${d.id}.json`, `${d.id}.json`, d.doc);
  const { text, bytes } = builder.done();
  const big = tooBig(bytes);
  if (big) return `portable-doc publish: ${big}; nothing written, publish a smaller folder or leave out --search\n`;
  return [
    ['search-index.json', text],
    ['search.html', searchHtml()],
  ];
}

/** Each doc of `docs` with a link to search.html?q= under `root` before its first block, so a page leads to the search. */
export function addSearchLinks(docs, root) {
  const href = new URL('search.html?q=', root).href;
  const link = () => ({ type: 'paragraph', content: [{ type: 'text', value: 'Search', marks: [{ type: 'link', href }] }] });
  docs.forEach((d, i) => {
    docs[i] = { ...d, doc: Array.isArray(d.doc) ? [link(), ...d.doc] : { ...d.doc, blocks: [link(), ...d.doc.blocks] } };
  });
}
