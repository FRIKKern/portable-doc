// SPDX-License-Identifier: Apache-2.0
// Wikilinks, { type: 'wikilink', target, children, alias? }, as `portable-doc links` lists them, and
// `links --check` resolving each [[target]] or [[target#heading]] against the docs it was given, then the docs in its folder.

import path from 'node:path';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { anchorsOf } from './doc-anchors.js';
import { links } from './link-list.js';
import { clearest, closest } from './shared.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
const words = (v, depth = 0) => (depth >= MAX_VALUE_DEPTH ? '' : typeof v === 'string' ? v : Array.isArray(v) ? v.map((x) => words(x, depth + 1)).join('') : isMap(v) ? (typeof v.value === 'string' ? v.value : typeof v.text === 'string' ? v.text : words(v.children, depth + 1)) : '');

/**
 * Every wikilink under `blocks`, in document order: { href: '[[target]]', text, path, kind: 'wikilink', target };
 * with `writable`, each also has set(target), which puts a new target in its node.
 */
export function wikilinks(blocks, writable = false) {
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
        const link = { href: `[[${v.target}]]`, text, path: at, kind: 'wikilink', target: v.target };
        if (writable) link.set = (target) => void (v.target = target);
        return void out.push(link);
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
    const { cut, page, heading, hit, ok } = lookup(file, l.target, pages, nearby);
    if (ok) continue;
    let near;
    if (hit === undefined) {
      const found = page === '' ? undefined : closest(page, [...pages, ...nearby()].flatMap((p) => p.names));
      near = found === undefined ? undefined : `[[${found}${cut < 0 ? '' : `#${heading}`}]]`;
    } else if (heading !== '') {
      const found = closest(heading, hit.anchors);
      near = found === undefined ? undefined : `[[${page}#${found}]]`;
    }
    missing.push({ href: l.href, path: l.path, near });
  }
  return { missing, checked: list.length };
}

/** A [[target]] split and looked up as missingWikilinks does: { cut, page, heading, hit, ok }, hit the page it names, ok when it is there. */
function lookup(file, target, pages, nearby) {
  const cut = target.indexOf('#');
  const page = (cut < 0 ? target : target.slice(0, cut)).trim();
  const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
  const key = page.toLowerCase();
  const local = () => nearby().find((p) => p.base === key) ?? nearby().find((p) => p.keys.has(key));
  const hit = page === '' ? pages.find((p) => p.file === file) : (pages.find((p) => p.keys.has(key)) ?? local());
  const lower = hit === undefined ? [] : hit.anchors.map((a) => a.toLowerCase());
  const ok = hit !== undefined && (heading === '' || lower.includes(heading.toLowerCase()) || lower.includes(slug(heading)));
  return { cut, page, heading, hit, ok };
}

/**
 * What --fix rewrites a missing [[target]] to (without the brackets): the one page nearest by title or file name,
 * its #heading kept, or the one heading anchor or block id nearest in the page it names, none tied;
 * undefined when it is there or nothing is that clear.
 */
export function clearWikilink(file, target, pages, nearby = () => []) {
  const { cut, page, heading, hit, ok } = lookup(file, target, pages, nearby);
  if (ok) return undefined;
  if (hit === undefined) {
    if (page === '') return undefined;
    // A page given and also in the folder is one page; its title and file name are two names for it.
    const names = [...pages, ...nearby()].flatMap((p) => p.names.map((name) => ({ name, page: path.resolve(p.file) })));
    const found = clearest(page, names, (n) => n.name, (n) => n.page);
    return found === undefined ? undefined : `${found.name}${cut < 0 ? '' : `#${heading}`}`;
  }
  const found = clearest(heading, hit.anchors);
  return found === undefined ? undefined : `${page}#${found}`;
}
