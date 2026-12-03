// SPDX-License-Identifier: Apache-2.0
// Heading links for `portable-doc lsp`. On a heading, Copy link to this heading is a code action whose command,
// portable-doc.copyLink, returns ./<path from the workspace folder>.json#<anchor> (the anchor render --heading-ids
// writes) for the client to put on the clipboard. On a heading with no id, Give this heading an id is a quick fix
// that sets the id ids writes (a slug of its text, -2, -3 when taken), so a later word change keeps its links.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { anchors, slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { outline } from './doc-anchors.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

export const COPY_LINK = 'portable-doc.copyLink';
// A quick fix of its own sub-kind: offered with quickfix, and kept apart from lint's fixes.
const FIX_KIND = 'quickfix.id';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
// An anchor as a link target: spaces and parentheses, which would end it, percent-encoded, as outline --markdown writes it.
const href = (id) => id.replace(/\s/g, encodeURIComponent).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));

/** The heading under `position` in `text`: { doc, body, shift, starts, offsets, heading, anchor, others (the other headings' anchors), block, pointer }, else null. */
function headingAt(text, position) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  let offset = offsetAt(text, starts, position);
  while (offset < text.length && (text[offset] === ' ' || text[offset] === '\t')) offset++;
  const offsets = pointerOffsets(body);
  const heads = outline(blocksOf(doc));
  const names = anchors(heads);
  for (const [i, h] of heads.entries()) {
    const pointer = docPointer(doc, h.path);
    const start = offsets.get(pointer);
    if (start === undefined || offset < start + shift || offset > valueEnd(body, start) + shift) continue;
    let block;
    eachBlock(blocksOf(doc), (b, p) => {
      if (!block && p === h.path) block = b;
    });
    return { doc, body, shift, starts, offsets, heading: h, anchor: names[i], others: names.filter((_, j) => j !== i), block, pointer };
  }
  return null;
}

/** The link to the heading at `position` in `text` of `uri`: ./<path from the workspace folder in `roots`>#<anchor>, else null. */
export function headingLink(text, uri, position, roots) {
  let file = null;
  try {
    file = typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
  const found = file && headingAt(text, position);
  if (!found) return null;
  const root = roots.find((r) => under(r, file)) ?? path.dirname(file);
  return `./${path.relative(root, file).split(path.sep).join('/')}#${href(found.anchor)}`;
}

/** The heading link actions for `params` (an LSP codeAction request's) over `text`: Copy link, and Give this heading an id when it has none. */
export function headingLinkActions(text, params) {
  const found = headingAt(text, params.range?.start);
  if (!found) return [];
  const uri = params.textDocument.uri;
  const wanted = (kind) => !params.context?.only || params.context.only.some((k) => kind === k || kind.startsWith(`${k}.`));
  const actions = [];
  // A command, not an edit: no kind, so it is offered only when the client asks for every kind.
  if (!params.context?.only) actions.push({ title: 'Copy link to this heading', command: { title: 'Copy link to this heading', command: COPY_LINK, arguments: [uri, params.range.start] } });
  if (found.heading.id !== null || !wanted(FIX_KIND)) return actions;
  const base = slug(found.heading.text);
  const typeAt = found.offsets.get(`${found.pointer}/type`);
  if (base === '' || typeAt === undefined || Object.hasOwn(found.block, 'id')) return actions;
  // Unique among every block id in the doc, as ids writes it, and every other heading's anchor, so no link moves.
  const taken = new Set(found.others);
  eachBlock(blocksOf(found.doc), (b) => typeof b.id === 'string' && b.id.trim() !== '' && taken.add(b.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  const at = positionAt(found.starts, valueEnd(found.body, typeAt) + found.shift);
  const edit = { changes: { [uri]: [{ range: { start: at, end: at }, newText: `, "id": ${jsonSafe(JSON.stringify(id))}` }] } };
  actions.push({ title: 'Give this heading an id', kind: FIX_KIND, edit });
  return actions;
}
