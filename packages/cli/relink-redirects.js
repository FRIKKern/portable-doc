// SPDX-License-Identifier: Apache-2.0
// `relink --redirects <map.json>`: each link to an anchor that `anchors --since --redirects` mapped to a new
// name rewritten to it, in the doc itself (#from) and in every other doc that links it (./doc.json#from, [[Doc#from]]).

import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { readRedirects } from './anchor-redirects.js';
import { slug } from './anchors.js';
import { anchorsOf } from './doc-anchors.js';
import { addresses, fragment, isRelative, target } from './link-list.js';
import { UsageError, errorLine, readUtf8, readWords } from './shared.js';
import { wikiPages, wikilinks } from './wikilinks.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const posix = (p) => p.split(path.sep).join('/');

/** The entries of the redirects file at `file` (JSON, or the js script anchors writes); a usage error when it is not one. */
export function readRedirectsFile(file) {
  let text;
  try {
    text = readUtf8(file).replace(/^﻿/, '');
  } catch (error) {
    throw new UsageError(`--redirects ${shown(file)}: ${readWords(error)}`);
  }
  const map = readRedirects(text);
  if (map.error) throw new UsageError(`--redirects ${shown(file)}: ${map.error} of { doc, from, to }`);
  return map.entries;
}

/** The loaded doc (`docs`: [{ abs }]) an entry's doc path names: from the working folder, else the one doc whose path ends with it. */
function docOf(docs, doc) {
  const exact = docs.filter((d) => d.abs === path.resolve(doc));
  if (exact.length) return { hit: exact[0] };
  const tail = `/${posix(path.normalize(doc)).replace(/^(\.\/)+/, '')}`;
  const ends = docs.filter((d) => posix(d.abs).endsWith(tail));
  return ends.length === 1 ? { hit: ends[0] } : { why: ends.length ? `names ${ends.length} docs given` : 'is not among the docs given' };
}

/** `href` with its #fragment swapped for `to`, written plainly when the old one was, else %-escaped. */
const withAnchor = (href, from, to) => {
  const at = href.indexOf('#');
  return `${href.slice(0, at)}#${href.slice(at + 1) === from ? to : encodeURIComponent(to)}`;
};

/**
 * The changes `entries` make in `docs` ([{ abs, doc }], loaded), the docs left as they are:
 * { changes: Map(doc => [{ path, from, to, sets }]), skipped: [{ doc, from, to, why }] }.
 * An entry whose old anchor is still in its doc (a stale redirect), or whose new one is not, is skipped.
 */
export function redirectChanges(docs, entries) {
  const moves = new Map();
  const skipped = [];
  for (const e of entries) {
    const found = docOf(docs, e.doc);
    const names = found.hit ? anchorsOf(found.hit.doc) : null;
    const why = found.why ?? (names.has(e.from) ? `#${e.from} is still there (stale redirect)` : !names.has(e.to) ? `#${e.to} is not there` : undefined);
    if (why) {
      skipped.push({ doc: e.doc, from: e.from, to: e.to, why });
      continue;
    }
    if (!moves.has(found.hit)) moves.set(found.hit, new Map());
    if (!moves.get(found.hit).has(e.from)) moves.get(found.hit).set(e.from, e.to);
  }
  const pages = wikiPages(docs.map((d) => ({ file: d.abs, doc: d.doc })));
  const byFile = new Map(docs.map((d) => [d.abs, d]));
  const changes = new Map();
  for (const d of docs) {
    const places = [];
    for (const a of addresses(blocksOf(d.doc))) {
      const own = a.href.startsWith('#');
      if (!own && (!isRelative(a.href) || !a.href.includes('#'))) continue;
      const to = moves.get(own ? d : byFile.get(path.resolve(path.dirname(d.abs), target(a.href))))?.get(fragment(a.href));
      if (to !== undefined) places.push({ path: a.path, from: a.href, to: withAnchor(a.href, fragment(a.href), to), sets: a.sets });
    }
    // [[Page#Heading]] as links --check resolves it: the doc by title or file name ([[#x]] this one), the heading as its anchor or slug.
    for (const w of wikilinks(blocksOf(d.doc))) {
      const cut = w.target.indexOf('#');
      if (cut < 0) continue;
      const page = w.target.slice(0, cut).trim().toLowerCase();
      const heading = w.target.slice(cut + 1).trim();
      const hit = page === '' ? d : byFile.get(pages.find((p) => p.keys.has(page))?.file);
      const map = moves.get(hit);
      if (!map) continue;
      const from = [...map.keys()].find((k) => k.toLowerCase() === heading.toLowerCase() || k === slug(heading));
      if (from === undefined) continue;
      const next = `${w.target.slice(0, cut)}#${map.get(from)}`;
      places.push({ path: w.path, from: w.href, to: `[[${next}]]`, sets: [() => w.set(next)] });
    }
    if (places.length) changes.set(d, places);
  }
  return { changes, skipped };
}

/** relinkFile's refuse: why `doc` cannot be written after the change, or nothing. */
export const unvalid = (name) => (doc) => {
  const result = validate(doc);
  return result.ok ? undefined : `after the change it would not validate (${errorLine(name, result.errors[0])})`;
};
