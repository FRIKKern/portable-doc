// SPDX-License-Identifier: Apache-2.0
// Inlay hints in `portable-doc lsp`: after each #anchor address (a link mark, link node, action, card or toc
// href) the text of the heading it names ("→ Set up"), or "→ nothing" when no heading or block id has that
// name; after each block id, how many #links in the doc point at that block ("2 links"), none for zero.
// Anchors resolve as the dead-link diagnostics read them: the first block with that id, else the heading
// whose anchor key (anchor-key.js) it is. Only hints inside the requested range are made, and a doc over
// MAX_DOC_BYTES gets none.

import { anchorKeys } from './anchor-key.js';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { fragment } from './commands/links.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

// The fields that hold an address, as link-list.js reads them.
const ADDRESS = new Set(['href', 'src', 'poster', 'url']);
const LONGEST = 40;
const clip = (s) => (s.length > LONGEST ? `${s.slice(0, LONGEST - 1)}…` : s);

/** The inlay hints of a doc's text inside `range`: a link's target after each #anchor value, a link count after each block id. */
export function inlayHints(text, range) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const starts = lineStarts(text);
  const from = range?.start ? offsetAt(text, starts, range.start) : 0;
  const to = range?.end ? offsetAt(text, starts, range.end) : text.length;
  const at = pointerOffsets(body);
  // Each place's offsets in `text`: its JSON string from the opening quote to just after the closing one.
  const place = (start) => ({ start: start + shift, end: valueEnd(body, start) + shift });
  const inside = (p) => p.end >= from && p.end <= to;

  const ids = [];
  eachBlock(blocks, (b, path) => {
    const start = at.get(`${docPointer(doc, path)}/id`);
    if (typeof b.id === 'string' && b.id.trim() !== '' && start !== undefined) ids.push({ id: b.id, path, ...place(start) });
  });
  const links = [];
  const under = Array.isArray(doc) ? '/' : '/blocks/';
  for (const [pointer, start] of at) {
    if (!pointer.startsWith(under) || body[start] !== '"' || !ADDRESS.has(pointer.slice(pointer.lastIndexOf('/') + 1))) continue;
    const href = JSON.parse(body.slice(start, valueEnd(body, start)));
    if (href.startsWith('#') && fragment(href) !== '') links.push({ anchor: fragment(href), ...place(start) });
  }

  // The block an anchor names, from maps built once: the first block with that id, else the heading with that anchor key.
  const byId = new Map();
  for (const i of ids) if (!byId.has(i.id)) byId.set(i.id, i.path);
  const heads = outline(blocks);
  const byKey = new Map();
  anchorKeys(blocks).forEach((k, n) => {
    if (!byKey.has(k)) byKey.set(k, heads[n].path);
  });
  const named = (anchor) => byId.get(anchor) ?? byKey.get(`#${anchor}`);
  const headText = new Map(heads.map((h) => [h.path, h.text]));
  const typeOf = new Map();
  eachBlock(blocks, (b, path) => typeOf.set(path, b.type));

  const hint = (offset, label) => ({ position: positionAt(starts, offset), label, paddingLeft: true });
  const out = [];
  for (const l of links.filter(inside)) {
    const path = named(l.anchor);
    const label = path === undefined ? 'nothing' : headText.has(path) ? clip(headText.get(path)) || '(no text)' : `${typeOf.get(path)} block`;
    out.push(hint(l.end, `→ ${label}`));
  }
  const shownIds = ids.filter(inside);
  if (shownIds.length) {
    // Every link in the doc counts toward a block's number, not only those in the range.
    const count = new Map();
    for (const l of links) {
      const path = named(l.anchor);
      if (path !== undefined) count.set(path, (count.get(path) ?? 0) + 1);
    }
    for (const i of shownIds) {
      const n = count.get(i.path) ?? 0;
      if (n > 0) out.push(hint(i.end, n === 1 ? '1 link' : `${n} links`));
    }
  }
  return out.sort((a, b) => a.position.line - b.position.line || a.position.character - b.position.character);
}
