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
        // sets (not enumerable, so not listed) puts a new [[target]] back in the node, for links --fix.
        const link = { href: `[[${v.target}]]`, text, path: at, kind: 'wikilink', target: v.target };
        return void out.push(Object.defineProperty(link, 'sets', { value: [(href) => void (v.target = href.slice(2, -2))] }));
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
 * { missing: [{ href, path, near }], checked }, near the nearest real [[title]] or [[title#anchor]] within 2 edits,
 * as `pick` (closest, or closestOnly for links --fix) chooses it; each row's sets, not enumerable, rewrites the link.
 */
export function missingWikilinks(file, doc, pages, nearby = () => [], pick = closest) {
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
      const found = page === '' ? undefined : pick(page, [...pages, ...nearby()].flatMap((p) => p.names));
      near = found === undefined ? undefined : `[[${found}${cut < 0 ? '' : `#${heading}`}]]`;
    } else if (heading !== '') {
      const lower = hit.anchors.map((a) => a.toLowerCase());
      if (lower.includes(heading.toLowerCase()) || lower.includes(slug(heading))) continue;
      const found = pick(heading, hit.anchors);
      near = found === undefined ? undefined : `[[${page}#${found}]]`;
    } else continue;
    missing.push(Object.defineProperty({ href: l.href, path: l.path, near }, 'sets', { value: l.sets }));
  }
  return { missing, checked: list.length };
}
