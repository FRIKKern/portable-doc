// SPDX-License-Identifier: Apache-2.0
// Links in `portable-doc lsp`: a document link for each address in a link mark, link node or block href
// (a #anchor to its block's line, a relative .json path to that file, http and https as they are), and a
// dead-link Warning on each #anchor or relative .json path that names nothing, looked up as `links --check`
// does (commands/links.js). Web addresses are never fetched. A doc over MAX_DOC_BYTES gets no link work,
// at most MAX_LINK_CHECKS links are checked per change, and each address is looked up on disk once per change.

import { anchors } from './anchors.js';
import { outline } from './commands/outline.js';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { anchorsOf } from './doc-anchors.js';
import { found, fragment, isRelative, ownFound, target } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

export const MAX_LINK_CHECKS = 5000;
const WARNING = 2;
// The fields that hold an address, as link-list.js reads them.
const ADDRESS = new Set(['href', 'src', 'poster', 'url']);
const isJson = (href) => isRelative(href) && /\.json$/i.test(target(href));
const isWebAddress = (href) => /^https?:\/\//i.test(href);

/** A doc's text read for links: each address with the range of its JSON string's words; null for bad JSON, a file that is not a doc or one too big. */
function model(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const at = pointerOffsets(body);
  const starts = lineStarts(text);
  const range = (from, to) => ({ start: positionAt(starts, from + shift), end: positionAt(starts, to + shift) });
  const under = Array.isArray(doc) ? '/' : '/blocks/';
  const links = [];
  for (const [pointer, start] of at) {
    if (!pointer.startsWith(under) || body[start] !== '"' || !ADDRESS.has(pointer.slice(pointer.lastIndexOf('/') + 1))) continue;
    const end = valueEnd(body, start);
    const href = JSON.parse(body.slice(start, end));
    if (href !== '') links.push({ href, range: range(start + 1, end - 1) });
  }
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  // The line of the block a #anchor names: the first with that id, else the heading with that anchor.
  // Both maps are built once per model on first use, so N #anchor links cost one walk, not N.
  let ids;
  let heads;
  const lineOf = (anchor) => {
    if (!ids) {
      ids = new Map();
      eachBlock(blocks, (b, p) => {
        if (typeof b?.id === 'string' && !ids.has(b.id)) ids.set(b.id, p);
      });
      heads = new Map();
      const outlined = outline(blocks);
      anchors(outlined).forEach((a, i) => {
        if (!heads.has(a)) heads.set(a, outlined[i].path);
      });
    }
    const path = ids.get(anchor) ?? heads.get(anchor.replace(/^#/, ''));
    const start = path === undefined ? undefined : at.get(docPointer(doc, path));
    return start === undefined ? undefined : positionAt(starts, start + shift).line;
  };
  return { doc, links, lineOf };
}

/** The document links of a doc's text at `uri`: { range, target } for each #anchor that names a block, relative .json path and web address. */
export function documentLinks(text, uri) {
  const m = model(text);
  if (!m) return [];
  const out = [];
  for (const l of m.links) {
    let to;
    if (l.href.startsWith('#')) {
      const line = fragment(l.href) === '' ? 0 : m.lineOf(fragment(l.href));
      if (line !== undefined) to = `${uri}#L${line + 1}`;
    } else if (isWebAddress(l.href)) to = l.href;
    else if (isJson(l.href)) {
      try {
        to = new URL(l.href, uri).href;
      } catch {
        to = undefined;
      }
    }
    if (to !== undefined) out.push({ range: l.range, target: to });
  }
  return out;
}

/**
 * The dead links of a doc's text: { doc, dead: [{ href, range }] }, each #anchor naming no heading or block id and each
 * relative .json path (from `file`'s folder) that is not there, at most MAX_LINK_CHECKS links checked; null when the doc gets no link work.
 */
export function deadLinks(text, file) {
  const m = model(text);
  if (!m) return null;
  let names;
  const seen = new Map();
  const anchors = new Map();
  const out = [];
  let checked = 0;
  for (const l of m.links) {
    const own = l.href.startsWith('#');
    if (!own && !(file && isJson(l.href))) continue;
    if (++checked > MAX_LINK_CHECKS) break;
    let ok;
    if (own) ok = ownFound((names ??= anchorsOf(m.doc)), l.href);
    else {
      if (!seen.has(l.href)) {
        try {
          seen.set(l.href, found(file, l.href, anchors));
        } catch {
          seen.set(l.href, true); // a file that cannot be read is not called dead
        }
      }
      ok = seen.get(l.href);
    }
    if (!ok) out.push(l);
  }
  return { doc: m.doc, dead: out };
}

/** A dead-link Warning for each link deadLinks finds. */
export function linkDiagnostics(text, file) {
  return (deadLinks(text, file)?.dead ?? []).map((l) => {
    const own = l.href.startsWith('#');
    return { range: l.range, severity: WARNING, source: 'portable-doc', code: 'dead-link', message: `dead link ${JSON.stringify(l.href)}: ${own ? 'no heading or block id in this doc has that name' : 'no such file from this doc\'s folder, or no such heading or block id in it'}` };
  });
}
