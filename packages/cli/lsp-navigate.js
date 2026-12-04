// SPDX-License-Identifier: Apache-2.0
// Anchors in `portable-doc lsp`: go to definition on a #link opens the block it names (a block id or a
// heading anchor, anchor-key.js), references lists every link in the doc to that block, and rename
// gives a block a new id and points each #link to the old one at it, as `ids --rename` does.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { anchors, slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { outline } from './commands/outline.js';
import { pointerOffsets } from './check-sarif.js';
import { renameId } from './rename-id.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// The fields that hold an address, as link-list.js reads them.
const ADDRESS = new Set(['href', 'src', 'poster', 'url']);
const unescape = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The value at a JSON Pointer in `doc`, else undefined. */
function valueAt(doc, pointer) {
  let v = doc;
  for (const s of pointer.split('/').slice(1)) {
    const k = Array.isArray(v) ? Number(s) : unescape(s);
    if (typeof v !== 'object' || v === null || !Object.hasOwn(v, k)) return undefined;
    v = v[k];
  }
  return v;
}

/** An address's anchor: { file, anchor }, file null for #anchor in this doc, a relative path for ./other.json#anchor; else null. */
function addressAnchor(href) {
  if (href.startsWith('#')) return { file: null, anchor: decode(href.slice(1)) };
  const m = /^(?![a-z][a-z0-9+.-]*:|\/)([^?#]+)(?:\?[^#]*)?#(.+)$/i.exec(href);
  return m ? { file: m[1], anchor: decode(m[2]) } : null;
}

/** A wikilink target's anchor: [[#heading]] in this doc, [[page#heading]] in page.json beside it; else null. */
function wikiAnchor(target) {
  const at = target.indexOf('#');
  if (at < 0) return null;
  const page = target.slice(0, at).trim();
  const anchor = target.slice(at + 1).trim();
  return { file: page === '' ? null : /\.json$/i.test(page) ? page : `${page}.json`, anchor };
}

/** A doc's text read for anchors: its block ids, links and wikilink targets, each with the offsets of its JSON string; null for bad JSON or a file that is not a doc. */
export function model(text, parsed = parseText(text)) {
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const at = parsed.at ?? pointerOffsets(body);
  const starts = parsed.starts ?? lineStarts(text);
  const token = (start) => ({ start: start + shift, end: valueEnd(body, start) + shift });
  const ids = [];
  eachBlock(blocks, (b, path) => {
    const start = at.get(`${docPointer(doc, path)}/id`);
    if (typeof b.id === 'string' && start !== undefined) ids.push({ id: b.id, path, ...token(start) });
  });
  const links = [];
  const wikis = [];
  const under = Array.isArray(doc) ? '/' : '/blocks/';
  for (const [pointer, start] of at) {
    if (!pointer.startsWith(under)) continue;
    const cut = pointer.lastIndexOf('/');
    const key = unescape(pointer.slice(cut + 1));
    // Only an address field or a wikilink's target holds a link: the rest skip the walk to their parent.
    if (!ADDRESS.has(key) && key !== 'target') continue;
    const parent = valueAt(doc, pointer.slice(0, cut));
    const v = isMap(parent) ? parent[key] : undefined;
    if (typeof v !== 'string') continue;
    const wiki = key === 'target' && parent.type === 'wikilink';
    const target = ADDRESS.has(key) ? addressAnchor(v) : wiki ? wikiAnchor(v) : null;
    if (target) links.push({ ...target, href: v, wiki, ...token(start) });
    if (wiki) wikis.push({ target: v, ...token(start) });
  }
  const range = (from, to) => ({ start: positionAt(starts, from), end: positionAt(starts, to) });
  const blockRange = (path) => {
    const start = at.get(docPointer(doc, path));
    return start === undefined ? null : range(start + shift, valueEnd(body, start) + shift);
  };
  // The block an anchor names, from maps built once per model on first use, so resolving every link
  // (references) costs one walk, not one per link: the first block with that id, else the first heading
  // with that anchor.
  let byId;
  let byHead;
  const named = (anchor) => {
    if (!byId) {
      byId = new Map();
      for (const i of ids) if (!byId.has(i.id)) byId.set(i.id, i.path);
      byHead = new Map();
      const heads = outline(blocks);
      anchors(heads).forEach((a, n) => {
        if (!byHead.has(a)) byHead.set(a, heads[n].path);
      });
    }
    return byId.get(anchor) ?? byHead.get(anchor.replace(/^#/, ''));
  };
  return { doc, blocks, body, shift, at, starts, ids, links, wikis, range, blockRange, named };
}

/** The path of the block `anchor` names in `m`: the first with that id, else the heading with that anchor (a wikilink's heading text slugged too). */
export function resolve(m, anchor, wiki) {
  if (anchor === '') return undefined;
  const hit = m.named(anchor);
  return hit ?? (wiki && slug(anchor) !== anchor ? resolve(m, slug(anchor), false) : undefined);
}

/** What `position` is on: { id } a block's id value, { link } a link string, else null. */
export function siteAt(m, text, position) {
  const offset = offsetAt(text, m.starts, position);
  const inside = (s) => offset >= s.start && offset <= s.end;
  const id = m.ids.find(inside);
  if (id) return { id, path: id.path };
  const link = m.links.find(inside);
  if (link) return { link, path: link.file === null ? resolve(m, link.anchor, link.wiki) : undefined };
  return null;
}

const readFile = (uri) => {
  try {
    return fs.readFileSync(fileURLToPath(uri), 'utf8');
  } catch {
    return undefined;
  }
};

/** The location of the block a link at `position` names, in this doc or in the one it names (open, else on disk); else null. */
export function definition(text, uri, position, open = () => undefined) {
  const m = model(text);
  const site = m && siteAt(m, text, position);
  if (!site?.link) return null;
  if (site.link.file === null) return site.path === undefined ? null : { uri, range: m.blockRange(site.path) };
  let there;
  try {
    there = new URL(site.link.file, uri).href;
  } catch {
    return null;
  }
  const other = model(open(there) ?? (there.startsWith('file:') ? readFile(there) : undefined) ?? '');
  const path = other && resolve(other, site.link.anchor, site.link.wiki);
  return path === undefined || !other ? null : { uri: there, range: other.blockRange(path) };
}

/** Every link in the doc to the block at `position` (its id, or a link to it), with its id value when `declaration`. */
export function references(text, uri, position, declaration = false) {
  const m = model(text);
  const site = m && siteAt(m, text, position);
  if (site?.path === undefined) return [];
  const id = m.ids.find((i) => i.path === site.path);
  const places = [...(declaration && id ? [id] : []), ...m.links.filter((l) => l.file === null && resolve(m, l.anchor, l.wiki) === site.path)];
  return places.map((p) => ({ uri, range: m.range(p.start, p.end) }));
}

/** The block id a rename at `position` changes: { id, block, m, site }, else { refused }. */
function renameTarget(text, position) {
  const m = model(text);
  const site = m && siteAt(m, text, position);
  if (!site) return { refused: 'rename works on a block\'s "id" value or a #link to a block' };
  if (site.link?.file) return { refused: `${shown(site.link.href)} names another doc; rename the id there` };
  if (site.path === undefined) return { refused: `no block in this doc has the anchor ${shown(`#${site.link.anchor}`)}` };
  const block = m.ids.find((i) => i.path === site.path);
  if (!block) return { refused: `the heading at ${shown(site.path)} has no id to rename; give it one with portable-doc ids --write` };
  return { id: block.id, block, m, site };
}

/** The range and old id a rename at `position` starts from, else { refused }. */
export function prepareRename(text, position) {
  const t = renameTarget(text, position);
  if (t.refused) return t;
  const s = t.site.id ?? t.site.link;
  return { range: t.m.range(s.start + 1, s.end - 1), placeholder: t.id };
}

// An id a #link can name: no spaces, no #, nothing a URL would have to escape.
export const VALID = /^[^\s#%?"\\/<>]+$/;

/** The WorkspaceEdit giving the block at `position` the id `to` and moving each #link to its old id, as ids --rename does; else { refused }. */
export function rename(text, uri, position, to) {
  const t = renameTarget(text, position);
  if (t.refused) return t;
  if (typeof to !== 'string' || !VALID.test(to)) return { refused: `${shown(String(to))} is not a valid id: one word, with no spaces, #, %, ?, /, quotes or angle brackets` };
  const done = renameId(structuredClone(t.m.doc), t.id, to);
  if (done.refused) return done;
  const edit = (s, value) => ({ range: t.m.range(s.start, s.end), newText: JSON.stringify(value) });
  const links = t.m.links.filter((l) => !l.wiki && l.href === `#${t.id}`);
  return { changes: { [uri]: [edit(t.block, to), ...links.map((l) => edit(l, `#${to}`))] } };
}
