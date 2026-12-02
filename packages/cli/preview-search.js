// SPDX-License-Identifier: Apache-2.0
// The folder preview's search: /search answers as `portable-doc search` ranks, and the
// page's script, served as its own file so the page's Content-Security-Policy stays as it is.

import { queryWords } from './search-index.js';

/** At most this many sections per answer. */
export const SEARCH_LIMIT = 20;

/**
 * The answer to /search?q=: `words`, the query's words that rank (none for a blank or stop-word query),
 * and `results`, the best sections first as { file, heading, anchor, snippet, score }, [] when no word ranks.
 */
export function searchResults(index, q) {
  const words = queryWords(q);
  const results = words.length ? index.search(q, { limit: SEARCH_LIMIT }).map(({ file, heading, anchor, snippet, score }) => ({ file, heading, anchor, snippet, score })) : [];
  return { words, results };
}

// The folder page's script: asks /search as the person types (debounced), lists the sections with the
// snippet's **words** marked, each linked to its doc at its heading, and keeps the words in #q= so a reload keeps them.
// It writes text only (textContent), never markup.
export const SEARCH_SCRIPT = String.raw`'use strict';
(() => {
  const box = document.getElementById('pd-search');
  const docs = document.getElementById('pd-docs');
  const found = document.getElementById('pd-results');
  if (!box || !docs || !found) return;
  let timer = null;
  let asked = 0;
  const marked = (snippet) => {
    const p = document.createElement('p');
    snippet.split('**').forEach((part, i) => {
      if (part === '') return;
      if (i % 2) {
        const mark = document.createElement('mark');
        mark.textContent = part;
        p.append(mark);
      } else p.append(part);
    });
    return p;
  };
  const show = (words, results) => {
    found.replaceChildren();
    const searching = words.length > 0;
    docs.hidden = searching;
    found.hidden = !searching;
    if (!searching) return;
    if (!results.length) {
      const none = document.createElement('p');
      none.textContent = 'No section holds these words.';
      found.append(none);
      return;
    }
    const list = document.createElement('ol');
    for (const r of results) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = '/doc/' + encodeURIComponent(r.file) + (r.anchor ? '#' + encodeURIComponent(r.anchor) : '');
      link.textContent = r.heading === null ? r.file : r.heading;
      const where = document.createElement('span');
      where.className = 'pd-links';
      where.textContent = ' ' + r.file;
      item.append(link, where);
      if (r.snippet) item.append(marked(r.snippet));
      list.append(item);
    }
    found.append(list);
  };
  const ask = async () => {
    const q = box.value;
    const mine = ++asked;
    history.replaceState(null, '', q.trim() ? '#q=' + encodeURIComponent(q) : location.pathname + location.search);
    let answer = { words: [], results: [] };
    if (q.trim()) {
      try {
        const res = await fetch('/search?q=' + encodeURIComponent(q));
        if (res.ok) answer = await res.json();
      } catch {
        // The preview stopped: the list stays.
      }
    }
    if (mine === asked) show(answer.words, answer.results);
  };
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
    ask();
  }
})();
`;
