// SPDX-License-Identifier: Apache-2.0
// The folder preview's search: GET /search?q= ranks the folder's sections as `portable-doc search`
// does, and /search.js is the box on the folder page that asks it as the person types.

import { queryWords } from './search-index.js';

/** The most sections one answer lists. */
export const SEARCH_LIMIT = 20;

/**
 * The answer to `q` from `index`: { words, results: [{ file, heading, anchor, snippet, score }] },
 * best first, at most SEARCH_LIMIT. `words` are the query's folded words; none (a blank or
 * stop-word query) means no results, and the page shows the folder list again.
 */
export function searchAnswer(index, q) {
  const words = queryWords(q);
  const results = words.length ? index.search(q, { limit: SEARCH_LIMIT }).map(({ file, heading, anchor, snippet, score }) => ({ file, heading, anchor, snippet, score })) : [];
  return { words, results };
}

/**
 * The search box's script, served as a file so the page's Content-Security-Policy stays as it is.
 * It asks /search a moment after the typing stops, keeps the words in the address (#q=) so a
 * reload keeps them, and marks the snippet's **words** with <mark>, built as nodes, never as HTML.
 */
export const searchScript = `'use strict';
(() => {
  const box = document.getElementById('pd-search');
  const list = document.getElementById('pd-results');
  const docs = document.getElementById('pd-docs');
  if (!box || !list || !docs) return;
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const marked = (snippet) => {
    const p = el('p', undefined, 'pd-snippet');
    snippet.split(/\\*\\*(.+?)\\*\\*/).forEach((part, i) => p.append(i % 2 ? el('mark', part) : part));
    return p;
  };
  const item = (r) => {
    const li = el('li');
    const a = el('a', r.heading ?? r.file);
    a.href = '/doc/' + encodeURIComponent(r.file) + (r.anchor ? '#' + encodeURIComponent(r.anchor) : '');
    li.append(a, ' ', el('span', r.file, 'pd-links'));
    if (r.snippet) li.append(marked(r.snippet));
    return li;
  };
  const show = (words, results) => {
    const searching = words.length > 0;
    docs.hidden = searching;
    list.hidden = !searching;
    list.replaceChildren(...(searching && !results.length ? [el('li', 'No section matches these words.')] : results.map(item)));
  };
  let asked = 0;
  const ask = async () => {
    const q = box.value;
    history.replaceState(null, '', q.trim() ? '#q=' + encodeURIComponent(q) : location.pathname);
    const mine = ++asked;
    if (!q.trim()) return show([], []);
    try {
      const res = await fetch('/search?q=' + encodeURIComponent(q));
      const answer = await res.json();
      if (mine === asked) show(answer.words, answer.results);
    } catch {
      // The preview stopped: the list stays as it was.
    }
  };
  let timer = 0;
  box.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(ask, 150);
  });
  const kept = /^#q=(.*)$/.exec(location.hash);
  if (kept) {
    try {
      box.value = decodeURIComponent(kept[1]);
    } catch {
      box.value = '';
    }
    void ask();
  }
})();
`;
