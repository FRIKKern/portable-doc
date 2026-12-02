// SPDX-License-Identifier: Apache-2.0
// Following and renaming anchors for `portable-doc lsp`: go to definition on a #link opens the block
// whose id or heading anchor it names (in this doc, or in a ./other.json#anchor), references lists every
// link in the doc to that block, and rename changes a block's id and every #link to it, as ids --rename does.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { anchors, slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { outline } from './commands/outline.js';
import { pointerOffsets } from './check-sarif.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { shown } from './words.js';

// The fields that hold an address, as link-list.js reads them; a wikilink holds its own in "target".
const ADDRESS = new Set(['href', 'src', 'poster', 'url']);
const unescape = (step) => step.replace(/~1/g, '/').replace(/~0/g, '~');
const valueAt = (doc, pointer) => pointer.split('/').slice(1).map(unescape).reduce((v, k) => (v !== null && typeof v === 'object' ? v[k] : undefined), doc);

/** The blocks of `text` with their spans and the spans of their ids, and every link with its span; null for bad JSON or a non-doc. */
function index(text) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const offsets = pointerOffsets(body);
  const span = (pointer) => {
    const from = offsets.get(pointer);
    return from === undefined ? undefined : { from: from + shift, to: valueEnd(body, from) + shift };
  };
  const tree = Array.isArray(doc) ? doc : doc.blocks;
  const blocks = [];
  eachBlock(tree, (block, path) => {
    const at = span(docPointer(doc, path));
    if (at) blocks.push({ block, path, span: at, idSpan: Object.hasOwn(block, 'id') ? span(docPointer(doc, `${path}/id`)) : undefined });
  });
  const links = [];
  for (const pointer of offsets.keys()) {
    const cut = pointer.lastIndexOf('/');
    const key = unescape(pointer.slice(cut + 1));
    if (!ADDRESS.has(key) && key !== 'target') continue;
    const href = valueAt(doc, pointer);
    if (typeof href !== 'string') continue;
    const wiki = key === 'target';
    if (wiki && valueAt(doc, pointer.slice(0, cut))?.type !== 'wikilink') continue;
    links.push({ href, wiki, span: span(pointer) });
  }
  // Each heading's anchor to its block, as anchor-key.js finds a heading by its #anchor.
  const heads = outline(tree);
  const byPath = new Map(blocks.map((b) => [b.path, b]));
  const anchored = new Map(anchors(heads).map((a, i) => [a, byPath.get(heads[i].path)]));
  return { blocks, links, anchored, starts: lineStarts(text) };
}

const range = (ix, s) => ({ start: positionAt(ix.starts, s.from), end: positionAt(ix.starts, s.to) });
const inside = (s, offset) => s !== undefined && offset >= s.from && offset <= s.to;

/** The block of `ix` that `key` names: the first with that id, else the heading with that anchor (or, for a wikilink, its slug). */
function blockFor(ix, key, wiki) {
  if (key === '') return undefined;
  const byId = ix.blocks.find((b) => b.block.id === key);
  if (byId) return byId;
  return ix.anchored.get(key) ?? (wiki ? ix.anchored.get(slug(key)) : undefined);
}

/** A link split into the file it names ('' for this doc) and its anchor; null when it names no anchor. */
function partsOf(link) {
  if (link.wiki) {
    const cut = link.href.indexOf('#');
    return cut < 0 ? null : { file: link.href.slice(0, cut).trim() === '' ? '' : `${link.href.slice(0, cut).trim()}.json`, key: link.href.slice(cut + 1).trim() };
  }
  if (link.href.startsWith('#')) return { file: '', key: link.href.slice(1) };
  const m = /^([^#?:]+\.json)#(.+)$/i.exec(link.href);
  return m && !m[1].startsWith('/') ? { file: m[1], key: m[2] } : null;
}

/** What `position` is on: a link (with the block in this doc it names) or a block's "id" value; null for neither. */
function subject(ix, text, position) {
  const offset = offsetAt(text, ix.starts, position);
  const link = ix.links.find((l) => inside(l.span, offset));
  if (link) {
    const parts = partsOf(link);
    return { link, parts, block: parts?.file === '' ? blockFor(ix, parts.key, link.wiki) : undefined };
  }
  const owner = ix.blocks.findLast((b) => inside(b.idSpan, offset));
  return owner ? { block: owner } : null;
}

/** The links of `ix` that name `block` in this doc. */
const linksTo = (ix, block) =>
  ix.links.filter((l) => {
    const parts = partsOf(l);
    return parts?.file === '' && blockFor(ix, parts.key, l.wiki) === block;
  });

/** The location the link or id at `position` names; `textOf(uri)` gives an open or saved doc's text. Null when none. */
export function definition(text, position, uri, textOf) {
  const ix = index(text);
  const at = ix && subject(ix, text, position);
  if (!at) return null;
  if (at.block) return { uri, range: range(ix, at.block.span) };
  if (!at.parts || at.parts.file === '') return null;
  let other;
  try {
    other = new URL(at.parts.file, uri).href;
  } catch {
    return null;
  }
  const there = textOf(other);
  const ox = there === undefined ? null : index(there);
  const hit = ox && blockFor(ox, at.parts.key, at.link.wiki);
  return hit ? { uri: other, range: range(ox, hit.span) } : null;
}

/** Every link in the doc to the block that the link or id at `position` names, and that block's id when `declaration`. */
export function references(text, position, uri, declaration) {
  const ix = index(text);
  const at = ix && subject(ix, text, position);
  if (!at?.block) return [];
  const found = linksTo(ix, at.block).map((l) => ({ uri, range: range(ix, l.span) }));
  if (declaration) found.unshift({ uri, range: range(ix, at.block.idSpan ?? at.block.span) });
  return found;
}

/** The id a rename at `position` would change, with its range; null when `position` is on no id or #link to this doc. */
export function prepareRename(text, position) {
  const ix = index(text);
  const at = ix && subject(ix, text, position);
  if (!at?.block) return null;
  const s = at.link ? at.link.span : at.block.idSpan;
  const id = at.block.block.id;
  const placeholder = typeof id === 'string' && id.trim() !== '' ? id : (at.parts?.key ?? '');
  return { range: range(ix, { from: s.from + 1, to: Math.max(s.from + 1, s.to - 1) }), placeholder };
}

/** A new id is one word: not blank, no spaces and no '#', so it reads the same in a #link. */
const validId = (id) => /^[^\s#]+$/u.test(id);

/**
 * Rename the block that the id or #link at `position` names to `newName`: { edit } a WorkspaceEdit changing its
 * id (adding one to a heading found by its anchor) and every link in the doc to it; { refused } why not.
 */
export function rename(text, position, uri, newName) {
  const ix = index(text);
  const at = ix && subject(ix, text, position);
  if (!at?.block) return { refused: 'rename works on a block id or a #link to a block in this doc' };
  const to = String(newName ?? '').replace(/^#/, '');
  if (!validId(to)) return { refused: `"${shown(to)}" is not a valid id: give one word with no spaces and no #` };
  const { block, span, idSpan } = at.block;
  const from = typeof block.id === 'string' && block.id.trim() !== '' ? block.id : undefined;
  if (from !== undefined) {
    const same = ix.blocks.filter((b) => b.block.id === from);
    if (same.length > 1) return { refused: `${same.length} blocks have id "${shown(from)}" (${same.map((b) => b.path).join(', ')}), so a #link to it is not one block's` };
  }
  if (to === from) return { edit: { changes: { [uri]: [] } } };
  const taken = ix.blocks.find((b) => b !== at.block && (b.block.id === to || b === ix.anchored.get(to)));
  if (taken) return { refused: `id "${shown(to)}" is already used, at ${taken.path}` };
  const edits = linksTo(ix, at.block).map((l) => ({ range: range(ix, l.span), newText: JSON.stringify(`#${to}`) }));
  if (idSpan) edits.unshift({ range: range(ix, idSpan), newText: JSON.stringify(to) });
  else edits.unshift({ range: range(ix, { from: span.from + 1, to: span.from + 1 }), newText: ` "id": ${JSON.stringify(to)},` });
  return { edit: { changes: { [uri]: edits } } };
}

/** The text of the doc at `uri`: open in the editor (`open`), else read from disk; undefined when neither. */
export const textFrom = (open) => (uri) => {
  if (open.has(uri)) return open.get(uri);
  try {
    return readFileSync(fileURLToPath(uri), 'utf8');
  } catch {
    return undefined;
  }
};
