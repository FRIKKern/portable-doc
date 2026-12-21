// SPDX-License-Identifier: Apache-2.0
// The import_html tool's work: HTML an agent already holds as { doc, notices }, the blocks
// readHtml gives, the title from <title> or the first h1, meta.lang from <html lang>, and one
// notice per element kind the import dropped. Nothing is fetched: base_url only rewrites the
// relative addresses in the result, as `portable-doc import <address>` does after its fetch.

import { readHtml } from '@portable-doc/text';
import { fullAddresses } from '../cli/import-url.js';

/** The code of the notice that the import left out every element of one kind. */
export const ELEMENT_DROPPED = 'element_dropped';

// A language tag, as pageLang reads meta.lang.
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
// Hidden text readHtml skips to its close tag; script and style also give a notice.
const HIDDEN = new Set(['script', 'style', 'template', 'title']);
const DROPPED = { script: 'its code', style: 'its CSS', form: 'its fields (its words stay)', iframe: 'the page it frames' };
const TAG = /<!--|<(script|style|template|title|form|iframe)(?=[\s/>])/gi;
// How much of one tag is read for an attribute, so a huge unclosed tag stays linear.
const TAG_READ = 2048;
const MAX_HOSTS = 20;

const lineAt = (s, at) => s.slice(0, at).split('\n').length;

const SPACE = /\s/;
const spaceAt = (s, i) => i < s.length && SPACE.test(s[i]);

/**
 * A reader of attribute `name` in the tags of `s`: called with a tag's start, it gives the value
 * \s name \s*=\s*("..."|'...'|bare) finds in that tag cut at its first > and at TAG_READ, or
 * undefined. Over calls at rising starts the work is linear in `s`: the next > is kept, and each
 * place `name` follows white space is read once, into where its value starts and ends and how far
 * the tag must reach to hold it. Such a place that fails in every tag is dropped for good.
 */
function attrReader(s, name) {
  const find = new RegExp(String.raw`\s${name}`, 'gi');
  const places = [];
  let first = 0;
  let searched = 0;
  let searchedAll = false;
  let gt = -2;
  let last = -1;
  const reset = () => {
    places.length = 0;
    first = 0;
    searched = 0;
    searchedAll = false;
    gt = -2;
  };
  // Reads the next place at or past `at` where `name` follows white space and a value can stand; false when none is left.
  const more = (at) => {
    while (!searchedAll) {
      find.lastIndex = Math.max(searched, at);
      const m = find.exec(s);
      if (!m) {
        searchedAll = true;
        break;
      }
      searched = m.index + 1;
      let eq = m.index + m[0].length;
      while (spaceAt(s, eq)) eq++;
      if (s[eq] !== '=') continue;
      let from = eq + 1;
      while (spaceAt(s, from)) from++;
      const ch = s[from];
      if (ch === '"' || ch === "'") {
        const close = s.indexOf(ch, from + 1);
        if (close === -1) continue;
        places.push({ at: m.index, end: m.index + m[0].length, need: close + 1, from: from + 1, to: close, cut: false });
        return true;
      }
      if (from >= s.length || ch === '>') continue;
      let to = from + 1;
      while (to < s.length && !spaceAt(s, to) && s[to] !== '"' && s[to] !== "'" && s[to] !== '>') to++;
      places.push({ at: m.index, end: m.index + m[0].length, need: from + 1, from, to, cut: true });
      return true;
    }
    return false;
  };
  return (at) => {
    if (at < last) reset();
    last = at;
    if (gt !== -1 && gt < at) gt = s.indexOf('>', at);
    const stop = Math.min(gt === -1 ? s.length : gt, at + TAG_READ);
    while (first < places.length && places[first].at < at) first++;
    for (let i = first; ; i++) {
      if (i === places.length && !more(at)) return undefined;
      const place = places[i];
      if (place.at < at) {
        first = i + 1;
        continue;
      }
      if (place.end > stop) return undefined;
      if (place.need <= stop) {
        const to = place.cut ? Math.min(place.to, stop) : place.to;
        return { value: s.slice(place.from, to), from: place.from, to };
      }
    }
  };
}

const hostOf = (src) => {
  try {
    const url = new URL(String(src ?? '').trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** One element_dropped notice per kind (script, style, form, iframe) the page holds, comments and hidden text skipped. */
export function droppedNotices(s) {
  const lower = s.toLowerCase();
  const seen = new Map();
  const src = attrReader(s, 'src');
  let lastFrom = -1;
  let lastTo = -1;
  let lastValue;
  TAG.lastIndex = 0;
  for (let m = TAG.exec(s); m; m = TAG.exec(s)) {
    if (!m[1]) {
      const end = s.indexOf('-->', m.index + 4);
      if (end === -1) break;
      TAG.lastIndex = end + 3;
      continue;
    }
    const name = m[1].toLowerCase();
    if (DROPPED[name]) {
      const kind = seen.get(name) ?? { count: 0, line: lineAt(s, m.index), hosts: new Set() };
      kind.count += 1;
      seen.set(name, kind);
      if (name === 'iframe' && kind.hosts.size < MAX_HOSTS) {
        // The src the iframe before read, or one the same, gives the host already added, or none.
        const found = src(m.index);
        if (found && (found.from !== lastFrom || found.to !== lastTo) && found.value !== lastValue) {
          lastFrom = found.from;
          lastTo = found.to;
          lastValue = found.value;
          const host = hostOf(found.value);
          if (host) kind.hosts.add(host);
        }
      }
    }
    if (HIDDEN.has(name)) {
      const stop = lower.indexOf(`</${name}`, TAG.lastIndex);
      if (stop === -1) break;
      TAG.lastIndex = stop + 2;
    }
  }
  return [...seen].map(([element, { count, line, hosts }]) => ({
    code: ELEMENT_DROPPED,
    path: '/blocks',
    line,
    element,
    count,
    ...(hosts.size ? { hosts: [...hosts] } : {}),
    fix: `the import leaves out ${DROPPED[element]}`,
  }));
}

/** The page's <html lang>, when it is a language tag. */
function langOf(s) {
  const at = s.search(/<html(?=[\s/>])/i);
  if (at === -1) return undefined;
  const lang = attrReader(s, 'lang')(at)?.value.trim();
  return lang && LANG.test(lang) ? lang : undefined;
}

// The words of a heading's content, white space run together: each text pushed to `out` once, joined once.
function words(v, out = []) {
  if (Array.isArray(v)) for (const x of v) words(x, out);
  else if (v && typeof v === 'object') {
    if (typeof v.value === 'string') out.push(v.value);
    else words(v.children ?? v.content, out);
  }
  return out;
}

/**
 * HTML as { doc, notices }: doc { title?, meta: { lang }?, blocks }, its blocks readHtml's, its
 * title the <title> or else the first top-level h1's words; with `base`, each relative link and
 * image address made full against it; with `wholePage`, all of the page, not only its article.
 * Fetches nothing.
 */
export function importHtml(html, base, wholePage = false) {
  const { blocks, notices, title } = readHtml(html, { wholePage });
  const h1 = blocks.find((b) => b.type === 'heading' && b.level === 1);
  const named = title || (h1 ? words(h1.content).join('').replace(/\s+/g, ' ').trim() : '');
  const lang = langOf(html);
  const doc = { ...(named ? { title: named } : {}), ...(lang ? { meta: { lang } } : {}), blocks };
  if (base) fullAddresses(doc, base);
  const all = [...notices, ...droppedNotices(html)].sort((a, b) => a.line - b.line);
  return { doc, notices: all };
}
