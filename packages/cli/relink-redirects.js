// SPDX-License-Identifier: Apache-2.0
// relink --redirects: each link to an anchor that an anchors --redirects map renamed, moved to the new anchor:
// #install inside the doc that had it, ./guide.json#install and [[Guide#install]] in the docs that link it.

import path from 'node:path';
import { readRedirects } from './anchor-redirects.js';
import { slug } from './anchors.js';
import { addresses, folderPages, fragment, isRelative, target } from './commands/links.js';
import { anchorsOf } from './doc-anchors.js';
import { UsageError, readUtf8, readWords } from './shared.js';
import { wikiMatches, wikiPages, wikilinks } from './wikilinks.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const norm = (file) => path.resolve(file).split(path.sep).join('/');

/** The entries of the redirects map (json or js, as anchors --redirects writes it) at `file`; a usage error when it is not one. */
export function readRedirectsFile(file) {
  let text;
  try {
    text = readUtf8(file);
  } catch (error) {
    throw new UsageError(`${shown(file)}: cannot read: ${readWords(error)}`);
  }
  const map = readRedirects(text.replace(/^\uFEFF/, ''));
  if (map.error) throw new UsageError(`${shown(file)}: ${map.error} of { doc, from, to }, as anchors --redirects writes`);
  return map.entries;
}

/** The loaded doc an entry's `doc` names: the one at that path from here, else the one whose path ends in it. */
function docOf(docs, name) {
  const want = name.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  const exact = docs.filter((d) => norm(d.file) === norm(want));
  return exact.length ? exact : docs.filter((d) => norm(d.file).endsWith(`/${want}`));
}

/**
 * The places to move in `docs` ([{ file, doc }]) for `entries` ([{ doc, from, to }]): { places: Map(file -> [{ path,
 * from, to, sets }]), skipped: [{ doc, from, to, why }] }. An entry is skipped when its doc is not one doc of `docs`,
 * or its old anchor is still in that doc (the redirect is stale). Wikilinks resolve as links --check resolves them.
 */
export function redirectPlaces(docs, entries) {
  const moves = new Map();
  const skipped = [];
  for (const e of entries) {
    const hits = docOf(docs, e.doc);
    const why = hits.length === 0 ? 'no doc here has that path' : hits.length > 1 ? 'more than one doc here ends in that path' : anchorsOf(hits[0].doc).has(e.from) ? `#${e.from} is still in the doc, so the redirect is stale` : undefined;
    if (why) skipped.push({ doc: e.doc, from: e.from, to: e.to, why });
    else if (!moves.has(`${norm(hits[0].file)}#${e.from}`)) moves.set(`${norm(hits[0].file)}#${e.from}`, e.to);
  }
  const places = new Map();
  if (!moves.size) return { places, skipped };
  const pages = wikiPages(docs);
  const cache = new Map();
  for (const d of docs) {
    const list = [];
    for (const a of addresses(blocksOf(d.doc))) {
      const cut = a.href.indexOf('#');
      if (cut < 0 || !(a.href.startsWith('#') || isRelative(a.href))) continue;
      const at = a.href.startsWith('#') ? d.file : path.resolve(path.dirname(d.file), target(a.href));
      const to = moves.get(`${norm(at)}#${fragment(a.href)}`);
      if (to !== undefined) list.push({ path: a.path, from: a.href, to: `${a.href.slice(0, cut)}#${to}`, sets: a.sets });
    }
    for (const l of wikilinks(blocksOf(d.doc))) {
      const cut = l.target.indexOf('#');
      if (cut < 0) continue;
      const page = l.target.slice(0, cut).trim();
      const heading = l.target.slice(cut + 1).trim();
      const hit = page === '' ? { file: d.file } : (pages.find((p) => p.keys.has(page.toLowerCase())) ?? wikiMatches(page, folderPages(d.file, cache))[0]);
      if (hit === undefined) continue;
      const lower = heading.toLowerCase();
      const name = [...moves.keys()].find((k) => k.startsWith(`${norm(hit.file)}#`) && [lower, slug(heading)].includes(k.slice(norm(hit.file).length + 1).toLowerCase()));
      if (name === undefined) continue;
      const next = `${l.target.slice(0, cut)}#${moves.get(name)}`;
      list.push({ path: l.path, from: l.href, to: `[[${next}]]`, sets: [() => l.set(next)] });
    }
    if (list.length) places.set(d.file, list);
  }
  return { places, skipped };
}
