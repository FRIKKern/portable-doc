// The docs site's one search: search.json holds a section of every page the generator writes, and each page's
// header holds a box that loads it on first focus and lists the best matches, each a link to page#anchor.
import fs from 'node:fs';
import path from 'node:path';

const decode = (value) => value
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, digits) => String.fromCodePoint(Number(digits)))
  .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&nbsp;', ' ')
  .replaceAll('&amp;', '&');
const textOf = (html) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// Removes each element whose opening tag `open` matches (a non-global regex whose group 1 is the tag name),
// with all it holds, counting nested tags of the same name to find its end.
function dropElements(html, open) {
  let out = html;
  for (let match = open.exec(out); match; match = open.exec(out)) {
    const tags = new RegExp(`<(/?)${match[1]}\\b[^>]*>`, 'gi');
    tags.lastIndex = match.index + match[0].length;
    let depth = 1;
    let end = out.length;
    for (let tag = tags.exec(out); tag; tag = tags.exec(out)) {
      depth += tag[1] ? -1 : 1;
      if (depth === 0) {
        end = tag.index + tag[0].length;
        break;
      }
    }
    out = `${out.slice(0, match.index)} ${out.slice(end)}`;
  }
  return out;
}

/**
 * One page's sections: the words of its <main>, cut at each heading, section or article with an id. Each has
 * the page title, its heading (the page title when it has none), its anchor ('' for the page's top) and its text.
 * Code listings, scripts, rendered sample docs, the contents list and hidden parts are left out.
 */
export function pageSections(html) {
  const title = textOf(/<title>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? '').replace(/ · PortableDoc$/, '');
  let main = (/<main>([\s\S]*)<\/main>/.exec(html)?.[1] ?? '')
    .replace(/<(script|style|pre|noscript|nav)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a class="anchor"[^>]*>#<\/a>/g, '');
  main = dropElements(main, /<(div)\b[^>]*\s(?:id="playground"|class="golden[\s"])[^>]*>/);
  main = dropElements(main, /<(div|p|span|ul|section)\b[^>]*\shidden\b[^>]*>/);
  const cuts = [{ index: 0, anchor: '' }, ...[...main.matchAll(/<(?:h[1-6]|section|article)\b[^>]*?\sid="([^"]*)"[^>]*>/g)].map((m) => ({ index: m.index, anchor: decode(m[1]) }))];
  return cuts.map((cut, i) => {
    const chunk = main.slice(cut.index, cuts[i + 1]?.index ?? main.length);
    const head = /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/.exec(chunk);
    const heading = head ? textOf(head[1]) : '';
    const text = textOf(head ? `${chunk.slice(0, head.index)} ${chunk.slice(head.index + head[0].length)}` : chunk);
    return { title, heading: heading || title, anchor: cut.anchor, text };
  }).filter((section) => section.anchor || section.text || section.heading !== section.title);
}

/** The index of every .html page under `directory` but the golden snapshots in fixtures/, in path order. */
export function buildSearchIndex(directory) {
  const pages = fs.readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .filter((file) => !file.startsWith('fixtures/'))
    .sort();
  return { schema: 1, entries: pages.flatMap((file) => pageSections(fs.readFileSync(path.join(directory, file), 'utf8')).map((section) => ({ page: file, ...section }))) };
}

/** Writes search.json into `directory` from the pages already there and returns its entry count. */
export function writeSearchIndex(directory) {
  const index = buildSearchIndex(directory);
  fs.writeFileSync(path.join(directory, 'search.json'), `${JSON.stringify(index)}\n`);
  return index.entries.length;
}

// The match, run in the page too, so it holds no outside name. Every word of the query must be in a section's
// heading, page title or text, case-insensitive; a word in the heading counts most, then the title, then each
// time the text holds it (up to 10). Best first, ties in index order; at most `limit`.
export function searchIndex(entries, query, limit = 10) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits = [];
  entries.forEach((entry, index) => {
    const heading = entry.heading.toLowerCase();
    const title = entry.title.toLowerCase();
    const text = entry.text.toLowerCase();
    let score = 0;
    for (const word of words) {
      const inHeading = heading.includes(word);
      const inTitle = title.includes(word);
      const count = text.split(word).length - 1;
      if (!inHeading && !inTitle && !count) return;
      score += (inHeading ? 100 : 0) + (inTitle ? 20 : 0) + Math.min(count, 10);
    }
    hits.push({ index, score });
  });
  return hits.sort((a, b) => b.score - a.score || a.index - b.index).slice(0, limit).map((hit) => entries[hit.index]);
}

// A few words of `text`: its start, or around the first query word when that comes later. Run in the page too.
export function snippetOf(text, query, size = 160) {
  const lower = text.toLowerCase();
  const found = String(query).toLowerCase().split(/\s+/).filter(Boolean).map((word) => lower.indexOf(word)).filter((at) => at >= 0);
  const at = found.length ? Math.min(...found) : 0;
  const start = at > 60 ? text.lastIndexOf(' ', at - 40) + 1 : 0;
  return (start > 0 ? '… ' : '') + text.slice(start, start + size) + (start + size < text.length ? ' …' : '');
}

const searchScript = `<script>(() => {
  const searchIndex = ${searchIndex};
  const snippetOf = ${snippetOf};
  const wrap = document.querySelector('.site-search');
  const box = document.getElementById('site-search');
  const list = document.getElementById('site-search-results');
  const base = wrap.dataset.base;
  let entries = null;
  let loading = null;
  let active = -1;
  const options = () => [...list.querySelectorAll('[role=option]')];
  const mark = (n) => {
    const items = options();
    active = n >= 0 && n < items.length ? n : -1;
    items.forEach((item, i) => item.setAttribute('aria-selected', String(i === active)));
    if (active >= 0) box.setAttribute('aria-activedescendant', items[active].id);
    else box.removeAttribute('aria-activedescendant');
  };
  const close = () => {
    list.hidden = true;
    box.setAttribute('aria-expanded', 'false');
    mark(-1);
  };
  const show = () => {
    const query = box.value.trim();
    list.replaceChildren();
    if (!entries || !query) return close();
    const hits = searchIndex(entries, query, 10);
    if (!hits.length) {
      const none = document.createElement('li');
      none.textContent = 'No section holds those words.';
      list.append(none);
    }
    hits.forEach((entry, i) => {
      const item = document.createElement('li');
      item.id = 'site-search-' + i;
      item.setAttribute('role', 'option');
      const link = document.createElement('a');
      link.href = base + entry.page + (entry.anchor ? '#' + encodeURIComponent(entry.anchor) : '');
      const heading = document.createElement('strong');
      heading.textContent = entry.heading;
      const where = document.createElement('span');
      where.className = 'where';
      where.textContent = entry.title;
      const words = document.createElement('span');
      words.className = 'snippet';
      words.textContent = snippetOf(entry.text, query);
      link.append(heading, ' ', where, words);
      item.append(link);
      list.append(item);
    });
    list.hidden = false;
    box.setAttribute('aria-expanded', 'true');
    mark(-1);
  };
  const load = () => {
    loading = loading || fetch(base + 'search.json').then((reply) => reply.json()).then((index) => { entries = index.entries; show(); }).catch(() => { loading = null; });
  };
  box.addEventListener('focus', load);
  box.addEventListener('input', show);
  box.addEventListener('keydown', (event) => {
    const items = options();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!items.length) return;
      event.preventDefault();
      if (list.hidden) show();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const count = options().length;
      mark(active < 0 ? (step > 0 ? 0 : count - 1) : (active + step + count) % count);
    } else if (event.key === 'Enter' && items.length && !list.hidden) {
      event.preventDefault();
      items[Math.max(active, 0)].querySelector('a').click();
    } else if (event.key === 'Escape') close();
  });
  list.addEventListener('click', (event) => { if (event.target.closest('a')) close(); });
  document.addEventListener('click', (event) => { if (!wrap.contains(event.target)) close(); });
  wrap.hidden = false;
})();</script>`;

/** The header's search box for a page `base` deep ('' or '../'); hidden until its script runs, so it never shows without one. */
export function searchBox(base = '') {
  return `<div class="site-search" data-base="${base}" hidden><input id="site-search" type="search" placeholder="Search the docs" aria-label="Search the docs" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="site-search-results"><ul id="site-search-results" role="listbox" aria-label="Search results" hidden></ul></div>${searchScript}`;
}

export const searchCss = `.site-search { position: relative; margin-left: auto; } .site-search input { font: inherit; padding: 4px 8px; width: 16em; max-width: 100%; }
  #site-search-results { position: absolute; right: 0; z-index: 10; width: min(32rem, 90vw); margin: 4px 0 0; padding: 4px; list-style: none; background: #fff; border: 1px solid #bcd0cb; border-radius: 10px; box-shadow: 0 8px 24px rgb(0 0 0 / .12); }
  #site-search-results li { padding: 6px 8px; } #site-search-results [role=option] { padding: 0; } #site-search-results a { display: block; padding: 6px 8px; border-radius: 6px; font-weight: 400; color: inherit; }
  #site-search-results [aria-selected=true] a, #site-search-results a:hover { background: #e3f1ed; } .site-search .where { font-size: .8em; opacity: .7; } .site-search .snippet { display: block; font-size: .85em; opacity: .85; overflow-wrap: anywhere; }
  @media (prefers-color-scheme: dark) { #site-search-results { background: #17211f; border-color: #38534c; } #site-search-results [aria-selected=true] a, #site-search-results a:hover { background: #24302d; } }`;
