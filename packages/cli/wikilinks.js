// SPDX-License-Identifier: Apache-2.0
// Wikilinks, { type: 'wikilink', target, children, alias? }, as `portable-doc links` lists them, and
// `links --check` resolving each [[target]] or [[target#heading]] against the docs it was given, then the docs in its folder.

import path from 'node:path';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { anchorsOf } from './doc-anchors.js';
import { links } from './link-list.js';
import { closest } from './shared.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
const words = (v, depth = 0) => (depth >= MAX_VALUE_DEPTH ? '' : typeof v === 'string' ? v : Array.isArray(v) ? v.map((x) => words(x, depth + 1)).join('') : isMap(v) ? (typeof v.value === 'string' ? v.value : typeof v.text === 'string' ? v.text : words(v.children, depth + 1)) : '');

/** Every wikilink under `blocks`, in document order: { href: '[[target]]', text, path, kind: 'wikilink', target }. */
export function wikilinks(blocks) {
  const paths = new Set();
  eachBlock(blocks, (_, at) => paths.add(at));
  const out = [];
  eachBlock(blocks, (block, at) => {
    // A nested block is skipped here: eachBlock visits it with its own path.
    const walk = (v, p, depth) => {
      if (depth >= MAX_VALUE_DEPTH || (depth > 0 && paths.has(p))) return;
      if (Array.isArray(v)) return void v.forEach((x, i) => walk(x, `${p}/${i}`, depth + 1));
      if (!isMap(v)) return;
      if (v.type === 'wikilink' && typeof v.target === 'string') {
        const text = (typeof v.alias === 'string' && v.alias.trim() !== '' ? v.alias : words(v.children)).trim();
        return void out.push({ href: `[[${v.target}]]`, text, path: at, kind: 'wikilink', target: v.target });
      }
      for (const [k, x] of Object.entries(v)) walk(x, `${p}/${step(k)}`, depth + 1);
    };
    walk(block, at, 0);
  });
  return out;
}

/** The links of `blocks` (link-list.js) and their wikilinks, together in block order. */
export function allLinks(blocks) {
  const rank = new Map();
  eachBlock(blocks, (_, at) => rank.set(at, rank.size));
  return [...links(blocks), ...wikilinks(blocks)].sort((a, b) => (rank.get(a.path) ?? 0) - (rank.get(b.path) ?? 0));
}

const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/**
 * The pages a [[target]] can name, from [{ file, doc }]: each doc's title and its file name without .json,
 * and its heading anchors and block ids for a #heading. A doc on stdin ('-') has no file name.
 */
export function wikiPages(docs) {
  return docs.map(({ file, doc }) => {
    const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
    const base = file === '-' ? '' : path.basename(file).replace(/\.json$/i, '');
    const names = [title, base].filter((n) => n !== '');
    return { file, names, base: base.toLowerCase(), keys: new Set(names.map((n) => n.toLowerCase())), anchors: [...anchorsOf(doc)] };
  });
}

/**
 * One doc's wikilinks resolved against `pages` (wikiPages), case ignored: [[Guide]] is a doc whose title or
 * file name is Guide, [[Guide#install]] a heading anchor or block id in it, [[#install]] one in this doc.
 * When no given doc matches, `nearby()` (wikiPages of the .json docs in this doc's folder) is asked: file name, then title.
 * { missing: [{ href, path, near }], checked }, near the nearest real [[title]] or [[title#anchor]] within 2 edits.
 */
export function missingWikilinks(file, doc, pages, nearby = () => []) {
  const list = wikilinks(blocksOf(doc));
  const missing = [];
  for (const l of list) {
    const cut = l.target.indexOf('#');
    const page = (cut < 0 ? l.target : l.target.slice(0, cut)).trim();
    const heading = cut < 0 ? '' : l.target.slice(cut + 1).trim();
    const key = page.toLowerCase();
    const local = () => nearby().find((p) => p.base === key) ?? nearby().find((p) => p.keys.has(key));
    const hit = page === '' ? pages.find((p) => p.file === file) : (pages.find((p) => p.keys.has(key)) ?? local());
    let near;
    if (hit === undefined) {
      const found = page === '' ? undefined : closest(page, [...pages, ...nearby()].flatMap((p) => p.names));
      near = found === undefined ? undefined : `[[${found}${cut < 0 ? '' : `#${heading}`}]]`;
    } else if (heading !== '') {
      const lower = hit.anchors.map((a) => a.toLowerCase());
      if (lower.includes(heading.toLowerCase()) || lower.includes(slug(heading))) continue;
      const found = closest(heading, hit.anchors);
      near = found === undefined ? undefined : `[[${page}#${found}]]`;
    } else continue;
    missing.push({ href: l.href, path: l.path, near });
  }
  return { missing, checked: list.length };
}

const sameDoc = (a, b) => a === b || (a !== '-' && b !== '-' && path.resolve(a) === path.resolve(b));

/**
 * A wikilink resolver for render --wikilinks and book: target => address, or null when no page in `pages`
 * (wikiPages) matches it as links --check matches, case ignored. `hrefOf(pageFile)` is the address of that
 * doc's output (guide.html, chapter-2.xhtml); #heading adds the anchor as the doc has it, and [[#install]] is #install.
 */
export function wikiResolver(file, pages, hrefOf) {
  return (target) => {
    if (typeof target !== 'string') return null;
    const cut = target.indexOf('#');
    const key = (cut < 0 ? target : target.slice(0, cut)).trim().toLowerCase();
    const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
    const page = key === '' ? pages.find((p) => sameDoc(p.file, file)) : pages.find((p) => p.keys.has(key));
    if (page === undefined) return null;
    let anchor = '';
    if (heading !== '') {
      anchor = page.anchors.find((a) => a.toLowerCase() === heading.toLowerCase()) ?? page.anchors.find((a) => a.toLowerCase() === slug(heading));
      if (anchor === undefined) return null;
    }
    const to = key === '' && anchor !== '' ? '' : hrefOf(page.file);
    return `${to}${anchor === '' ? '' : `#${encodeURIComponent(anchor)}`}` || null;
  };
}

/** The address of `to`'s output from `from`'s folder, with `ext` for .json: ../notes/guide.html, each part encoded. */
export const outputHref = (from, to, ext) =>
  path
    .relative(from === '-' ? '.' : path.dirname(path.resolve(from)), path.resolve(to))
    .replace(/\.json$/i, ext)
    .split(path.sep)
    .map(encodeURIComponent)
    .join('/');

/** Each wikilink of `doc` the resolver will leave as written, as a stderr line naming the nearest page. */
export const unresolvedLines = (name, file, doc, pages) =>
  missingWikilinks(file, doc, pages).missing.map((l) => `${name}: wikilink ${shown(l.href)} at ${shown(l.path)} matches no doc${l.near === undefined ? '' : `; did you mean ${shown(l.near)}?`}; left as written\n`);
