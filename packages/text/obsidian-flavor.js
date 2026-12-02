// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'obsidian': a doc written back as an Obsidian note, in the forms the import
// reads (from-markdown.js, obsidian-embed.js), so a vault imported and written back stays a vault:
//   > [!tip]- Title       a callout, - folded, + foldable and open
//   [[Note#Heading|words]]  a link to another doc of the folder (./note.json#heading)
//   The gist. ^summary    a paragraph's or list item's id, when a link names it (#^summary)
//   ![[photo.png|300]]    a vault image, video or note embed
//   $$ … $$  and  $…$     an equation
// Wikilinks and #tags are written so by every Markdown writer (inline.js).

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { asList, isMap, nonblank, paras, quote, str } from './util.js';

/** The `flavor` option: absent (false) or 'obsidian' (true), else a TypeError. */
export function obsidianOf(options) {
  const v = isMap(options) ? options.flavor : undefined;
  if (v !== undefined && v !== 'obsidian') throw new TypeError("toMarkdown: flavor must be 'obsidian'");
  return v === 'obsidian';
}

/** The `blockIds` option: absent ('linked'), 'always', or an array of ids other notes link to, else a TypeError. */
export function blockIdsOf(options) {
  const v = isMap(options) ? options.blockIds : undefined;
  if (v === undefined) return 'linked';
  if (v === 'always' || (Array.isArray(v) && v.every((s) => typeof s === 'string'))) return v;
  throw new TypeError("toMarkdown: blockIds must be 'always' or an array of ids");
}

// A block id import reads back from a trailing ^name (from-markdown.js BLOCK_ID).
const ID = /^[A-Za-z0-9-]+$/;
const LINKED = /#\^([A-Za-z0-9-]+)$/;

/** The ids to write as ^id: 'always', or a Set of those `ids` names and those a link or wikilink in `doc` names as #^id. */
export function idsToWrite(doc, ids) {
  if (ids === 'always') return ids;
  const out = new Set(asList(ids));
  const walk = (x, depth) => {
    if (depth >= MAX_VALUE_DEPTH) return;
    if (Array.isArray(x)) return void x.forEach((y) => walk(y, depth + 1));
    if (!isMap(x)) return;
    for (const [k, y] of Object.entries(x)) {
      const m = (k === 'target' || k === 'href') && typeof y === 'string' ? LINKED.exec(y) : null;
      if (m) out.add(m[1]);
      else walk(y, depth + 1);
    }
  };
  walk(doc, 0);
  return out;
}

/** ' ^id' after a paragraph or list item whose id the flavor writes, else ''. */
export function obsidianId(ctx, b) {
  const o = ctx.md ? ctx.state.obsidian : null;
  if (!o || !isMap(b) || typeof b.id !== 'string' || !ID.test(b.id)) return '';
  return o.ids === 'always' || o.ids.has(b.id) ? ` ^${b.id}` : '';
}

/**
 * A relative link to a doc, ./Note.json#heading or Note%20two.json, as the note name a wikilink
 * takes, Note#heading or Note two; null for any other address.
 */
export function docName(href) {
  const m = /^(?![a-z][a-z0-9+.-]*:)(?:\.\.?\/)*([^/?#][^?#]*?)\.json(#[^#]*)?$/i.exec(str(href).trim());
  if (!m) return null;
  try {
    return decodeURIComponent(m[1].split('/').pop() + (m[2] ?? ''));
  } catch {
    return null;
  }
}

// Each tone's callout type, as Obsidian names them.
const TYPES = { info: 'note', success: 'tip', warning: 'warning', danger: 'danger', loss: 'failure', neutral: 'note', peace: 'note' };

/** A callout as `> [!type]± title`, its text after the marker when it has no title, then its body, all in the quote. */
export function obsidianCallout(b, ctx, tone, content, blocks) {
  const sign = b.collapsed === true ? '-' : b.collapsible === true ? '+' : '';
  const title = nonblank(b.title) ? ctx.text(nonblank(b.title), { oneLine: true }) : '';
  const head = `[!${TYPES[tone] ?? 'note'}]${sign}`;
  const first = title || content;
  return quote(paras(first === '' ? head : `${head} ${first}`, title ? content : '', ctx.narrow(2).blocks(blocks)));
}

/** An equation as $$ lines (display) or $tex$; null when its TeX holds a $, which would end it early. */
export const obsidianMath = (tex, display) => (tex.includes('$') ? null : display ? `$$\n${tex}\n$$` : `$${tex}$`);
