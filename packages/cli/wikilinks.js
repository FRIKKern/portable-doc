// SPDX-License-Identifier: Apache-2.0
// Wikilinks, { type: 'wikilink', target, children, alias? }, as `portable-doc links` lists them, and
// `links --check` resolving each [[target]] or [[target#heading]] against the docs it was given, then the docs in its folder,
// and render --wikilinks and book writing each one that names a doc as a link to that doc's output.

import path from 'node:path';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { anchorsOf } from './doc-anchors.js';
import { links } from './link-list.js';
import { closest } from './shared.js';
import { jsonFiles } from './check.js';
import { loadDoc } from './load-doc.js';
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
 * One [[target]] matched against `pages` (wikiPages), case ignored: [[Guide]] is a doc whose title or file name is Guide,
 * [[Guide#install]] a heading anchor or block id in it, [[#install]] one in `here`, the page of the doc it sits in.
 * When no page matches, `nearby()` (wikiPages of the .json docs in that doc's folder) is asked: file name, then title.
 * { page, anchor } when found (anchor '' for no #heading), else { near }: the nearest real [[title]] or [[title#anchor]]
 * within 2 edits, or undefined.
 */
export function matchWikilink(target, pages, here, nearby = () => []) {
  const cut = target.indexOf('#');
  const name = (cut < 0 ? target : target.slice(0, cut)).trim();
  const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
  const key = name.toLowerCase();
  const local = () => nearby().find((p) => p.base === key) ?? nearby().find((p) => p.keys.has(key));
  const hit = name === '' ? here : (pages.find((p) => p.keys.has(key)) ?? local());
  if (hit === undefined) {
    const found = name === '' ? undefined : closest(name, [...pages, ...nearby()].flatMap((p) => p.names));
    return { near: found === undefined ? undefined : `[[${found}${cut < 0 ? '' : `#${heading}`}]]` };
  }
  if (heading === '') return { page: hit, anchor: '' };
  const anchor = hit.anchors.find((a) => a.toLowerCase() === heading.toLowerCase()) ?? hit.anchors.find((a) => a.toLowerCase() === slug(heading));
  if (anchor !== undefined) return { page: hit, anchor };
  const found = closest(heading, hit.anchors);
  return { near: found === undefined ? undefined : `[[${name}#${found}]]` };
}

/**
 * One doc's wikilinks resolved against `pages` as matchWikilink does, [[#install]] against the page whose file is `file`.
 * { missing: [{ href, path, near }], checked }.
 */
export function missingWikilinks(file, doc, pages, nearby = () => []) {
  const list = wikilinks(blocksOf(doc));
  const here = pages.find((p) => p.file === file);
  const missing = [];
  for (const l of list) {
    const m = matchWikilink(l.target, pages, here, nearby);
    if (m.page === undefined) missing.push({ href: l.href, path: l.path, near: m.near });
  }
  return { missing, checked: list.length };
}

/**
 * render --wikilinks and book: a resolver from a wikilink's target to the address of the doc it names, as matchWikilink
 * matches it: `fileOf(page)` that doc's output (none for `here`, the doc being written), then #anchor.
 * A target that names no doc gives null and is kept in `misses`: [{ href, near }], once each.
 */
export function wikiResolver(pages, here, fileOf) {
  const seen = new Map();
  const resolve = (target) => {
    const m = matchWikilink(String(target).trim(), pages, here);
    if (m.page === undefined) {
      if (!seen.has(target)) seen.set(target, { href: `[[${target}]]`, near: m.near });
      return null;
    }
    const href = (m.page === here ? '' : fileOf(m.page)) + (m.anchor === '' ? '' : `#${encodeURIComponent(m.anchor)}`);
    return href === '' ? '#' : href;
  };
  return { resolve, misses: () => [...seen.values()] };
}

/** Each miss of a wikiResolver as a stderr line, as links --check words it. */
export const missLines = (name, misses) => misses.map((m) => `${name}: missing ${shown(m.href)}${m.near === undefined ? '' : `; did you mean ${shown(m.near)}?`}\n`).join('');

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The React renderer's wikilink option from a resolver: a wikilink it resolves becomes an <a href> around the same words. */
export const wikilinkHtml = (resolve) => (node, html) => {
  const target = typeof node.target === 'string' ? node.target : isMap(node.attrs) && typeof node.attrs.target === 'string' ? node.attrs.target : '';
  const href = resolve(target.trim());
  if (href === null || !/^<span [^>]*>[\s\S]*<\/span>$/.test(html)) return html;
  return html.replace(/^<span /, () => `<a href="${escHtml(href)}" `).replace(' bp-wikilink--unresolved', '').replace(/<\/span>$/, '</a>');
};

/**
 * render --wikilinks <folder>: the wikiResolver for `file` (its `doc`) among the .json docs under `folder`, each named by
 * its path from `file`'s folder (from `folder` for stdin) with .json made `ext`.
 */
export async function folderResolver(folder, file, doc, ext, io) {
  const docs = [];
  for (const f of jsonFiles(folder)) {
    const input = await loadDoc(f, io);
    if (!input.failure) docs.push({ file: path.resolve(f), doc: input.doc });
  }
  const pages = wikiPages(docs);
  const own = file === '-' ? undefined : path.resolve(file);
  const here = pages.find((p) => p.file === own) ?? wikiPages([{ file, doc }])[0];
  const from = own === undefined ? path.resolve(folder) : path.dirname(own);
  const fileOf = (p) => path.relative(from, p.file).replace(/\.json$/i, ext).split(path.sep).map(encodeURIComponent).join('/');
  return wikiResolver(pages, here, fileOf);
}
