// SPDX-License-Identifier: Apache-2.0
// The tag pages: one generated doc per tag listing the docs that carry it, each with its summary, and an
// index of every tag with its count. `portable-doc tags --index` writes them; publish --tag-pages adds them.

import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { titleOf } from './outline-folder.js';
import { tagRows } from './tags-core.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });

/** A tag as a file name: lowercased, each run of other than letters, digits, _ and - a hyphen. */
export const tagFile = (tag) => tag.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'tag';

/** A doc's line beside its link: its meta.summary, else its first 30 words as excerpt gives them. */
function summaryOf(doc) {
  const said = isMap(doc) && isMap(doc.meta) && typeof doc.meta.summary === 'string' ? doc.meta.summary.trim() : '';
  return said || toExcerpt(doc, { words: 30 });
}

/** A relative link from folder `from` to `file`, each part encoded, starting ./ or ../ as safeUrl keeps it. */
function hrefTo(from, file) {
  const rel = path.relative(from, file).split(path.sep).map(encodeURIComponent).join('/');
  return rel.startsWith('../') ? rel : `./${rel}`;
}

/**
 * The tag pages of `docs` ([{ file: an absolute path, doc }]) for the folder `dir` they go in:
 * { pages: [{ file, doc }], skipped: [tag] }, <dir>/<tag>.json each and <dir>/index.json last.
 * A doc with meta.generated true (a tag page) is not read; with `allowed` (lint.tags), a tag outside it is skipped.
 */
export function tagPages(docs, dir, allowed) {
  const sources = docs.filter((d) => !(isMap(d.doc) && isMap(d.doc.meta) && d.doc.meta.generated === true));
  const byFile = new Map(sources.map((d) => [d.file, d.doc]));
  const rows = tagRows(sources).sort((a, b) => byText(a.tag, b.tag));
  const kept = Array.isArray(allowed) && allowed.length ? rows.filter((r) => allowed.includes(r.tag)) : rows;
  const skipped = rows.filter((r) => !kept.includes(r)).map((r) => r.tag);
  const taken = new Set(['index']);
  const pages = [];
  const listed = [];
  for (const row of kept) {
    const base = tagFile(row.tag);
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
    taken.add(name);
    const file = path.join(dir, `${name}.json`);
    const entries = row.docs.map((f) => ({ title: titleOf(byFile.get(f), f), href: hrefTo(dir, f), summary: summaryOf(byFile.get(f)) }));
    entries.sort((a, b) => byText(a.title, b.title) || byText(a.href, b.href));
    const items = entries.map((e) => [link(e.title, e.href), ...(e.summary ? [{ type: 'text', value: `: ${e.summary}` }] : [])]);
    pages.push({ file, doc: { title: row.tag, meta: { generated: true }, blocks: [{ type: 'heading', level: 1, text: row.tag }, { type: 'list', ordered: false, items }] } });
    listed.push({ tag: row.tag, count: row.docs.length, href: hrefTo(dir, file) });
  }
  const items = listed.map((t) => [link(t.tag, t.href), { type: 'text', value: ` (${t.count} ${t.count === 1 ? 'doc' : 'docs'})` }]);
  const blocks = [{ type: 'heading', level: 1, text: 'Tags' }, items.length ? { type: 'list', ordered: false, items } : { type: 'paragraph', text: 'No doc carries a tag.' }];
  pages.push({ file: path.join(dir, 'index.json'), doc: { title: 'Tags', meta: { generated: true }, blocks } });
  return { pages, skipped };
}
