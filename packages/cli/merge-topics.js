// SPDX-License-Identifier: Apache-2.0
// merge --by-tag and --all-tags: which docs and sections carry a tag, in what order, and where each topic doc goes.

import path from 'node:path';
import { slug } from './anchors.js';
import { isHeading, levelOf } from './block-walk.js';
import { isoOf } from './commands/feed.js';
import { tagsOf } from './commands/tags.js';

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const isTop = (b) => typeof b === 'object' && b !== null && typeof b.type === 'string' && isHeading(b);
/** The tags in a doc's meta.tags. */
const metaTags = (doc) => [...tagsOf(doc)].filter((t) => t.meta).map((t) => t.tag);
/** The #tag nodes in one heading. */
const headingTags = (b) => [...tagsOf([b])].map((t) => t.tag);

/** Each top-level section of `blocks` whose heading holds a #tag node: { from, to, tags }; one inside a section taken already stays in it. */
function sections(blocks) {
  const out = [];
  for (let at = 0; at < blocks.length; at++) {
    const tags = isTop(blocks[at]) ? headingTags(blocks[at]) : [];
    if (!tags.length) continue;
    const level = levelOf(blocks[at]);
    let to = at + 1;
    while (to < blocks.length && !(isTop(blocks[to]) && levelOf(blocks[to]) <= level)) to++;
    out.push({ from: at, to, tags });
    at = to - 1;
  }
  return out;
}

/** A doc's date for --by-date: meta.date, else meta.published, as an ISO date-time in UTC, or null. */
function dateOf(doc) {
  const meta = !Array.isArray(doc) && typeof doc.meta === 'object' && doc.meta !== null ? doc.meta : {};
  return isoOf(meta.date) ?? isoOf(meta.published);
}

/**
 * The parts of topic `tag` among `docs` ([{ name, doc, file }], in folder order): each doc whose meta.tags hold it, whole,
 * and with `withSections` each other doc's sections tagged #tag, joined in order. Each part is a copy
 * ({ name, file, doc }), so merge can rename its ids; with `byDate` the parts go oldest first, undated ones last.
 */
export function topicParts(docs, tag, { withSections = false, byDate = false } = {}) {
  const parts = [];
  for (const d of docs) {
    const all = blocksOf(d.doc);
    let blocks = metaTags(d.doc).includes(tag) ? all : [];
    if (!blocks.length && withSections) for (const s of sections(all)) if (s.tags.includes(tag)) blocks = blocks.concat(all.slice(s.from, s.to));
    if (!blocks.length) continue;
    const doc = { ...(Array.isArray(d.doc) ? {} : d.doc), blocks: structuredClone(blocks) };
    parts.push({ name: d.name, file: d.file, doc, date: dateOf(d.doc) });
  }
  if (byDate) parts.sort((a, b) => (a.date === null) - (b.date === null) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return parts;
}

/** Every tag `docs` carry in meta.tags, and with `withSections` in a top-level section's heading, in name order. */
export function topicTags(docs, withSections) {
  const found = new Set();
  for (const { doc } of docs) {
    for (const tag of metaTags(doc)) found.add(tag);
    if (withSections) for (const s of sections(blocksOf(doc))) for (const tag of s.tags) found.add(tag);
  }
  return [...found].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The file topic `tag` is written to under `dir`: a slug of each part of the tag, with -2, -3 when `taken` has it. */
export function topicFile(dir, tag, taken) {
  const base = path.join(dir, tag.split('/').map((p) => slug(p) || 'tag').join('/'));
  let file = `${base}.json`;
  for (let n = 2; taken.has(file); n++) file = `${base}-${n}.json`;
  taken.add(file);
  return file;
}

/** The link from a doc written to `out` (null: stdout, read from the working folder) back to `file`, ./ first and each part encoded. */
export function backHref(out, file) {
  const from = out === null ? process.cwd() : path.dirname(path.resolve(out));
  const rel = path.relative(from, path.resolve(file)).split(path.sep).join('/');
  return (rel.startsWith('../') ? rel : `./${rel}`).split('/').map((p) => (p === '.' || p === '..' ? p : encodeURIComponent(p))).join('/');
}

/** Is `file` the output `out` itself, or under it when it is a folder. */
export function isOutput(file, out) {
  const rel = path.relative(path.resolve(out), path.resolve(file));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}
