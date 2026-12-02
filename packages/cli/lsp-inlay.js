// SPDX-License-Identifier: Apache-2.0
// Inlay hints in `portable-doc lsp`: after each #anchor link value (a link mark or node, an action, card or
// toc href) the text of the block it names ("→ Set up the database"), or "→ nothing"; after each block id
// how many links in the doc point at that block ("2 links"), none when no link does. Anchors resolve as the
// dead-link diagnostics read them: a block id first, else a heading's anchor key (anchor-key.js). Only hints
// inside the requested range are made, and a doc over MAX_DOC_BYTES gets none.

import { toPlainText } from '@portable-doc/text';
import { anchorKeys } from './anchor-key.js';
import { eachBlock } from './block-walk.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { model } from './lsp-navigate.js';
import { offsetAt, positionAt } from './lsp-text.js';
import { clip } from './words.js';

/** The inlay hints of a doc's text whose places fall inside `range`; [] for bad JSON, a file that is not a doc or one too big. */
export function inlayHints(text, range) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const m = model(text);
  if (!m) return [];
  const from = offsetAt(text, m.starts, range?.start ?? { line: 0, character: 0 });
  const to = range?.end ? offsetAt(text, m.starts, range.end) : text.length;
  const inside = (offset) => offset >= from && offset <= to;

  // Where each anchor goes: the first block with that id, else the first heading with that anchor key.
  const byId = new Map();
  for (const i of m.ids) if (!byId.has(i.id)) byId.set(i.id, i.path);
  const heads = outline(m.blocks);
  const byKey = new Map();
  anchorKeys(m.blocks).forEach((k, n) => {
    if (!byKey.has(k)) byKey.set(k, heads[n].path);
  });
  const own = m.links.filter((l) => l.file === null && !l.wiki && l.href.startsWith('#') && l.href !== '#');
  const pathOf = (l) => byId.get(l.anchor) ?? byKey.get(`#${l.anchor}`);

  // What a hint calls the block at a path: its heading text, else its words, else its type; worked out once per path.
  const headText = new Map(heads.map((h) => [h.path, h.text]));
  let byPath;
  const names = new Map();
  const named = (path) => {
    if (!names.has(path)) names.set(path, name(path));
    return names.get(path);
  };
  const name = (path) => {
    const head = headText.get(path);
    if (head) return clip(head, 40);
    if (!byPath) {
      byPath = new Map();
      eachBlock(m.blocks, (b, p) => byPath.set(p, b));
    }
    const block = byPath.get(path);
    const words = toPlainText([block]).trim().replace(/\s+/g, ' ');
    return words ? clip(words, 40) : `the ${block?.type ?? 'untyped'} block`;
  };

  const hints = [];
  const hint = (offset, label) => hints.push({ position: positionAt(m.starts, offset), label, paddingLeft: true });
  const incoming = new Map();
  for (const l of own) {
    const path = pathOf(l);
    if (path !== undefined) incoming.set(path, (incoming.get(path) ?? 0) + 1);
  }
  for (const i of m.ids) {
    const n = incoming.get(i.path) ?? 0;
    if (n > 0 && inside(i.end)) hint(i.end, `${n} link${n === 1 ? '' : 's'}`);
  }
  for (const l of own) {
    if (!inside(l.end)) continue;
    const path = pathOf(l);
    hint(l.end, `→ ${path === undefined ? 'nothing' : named(path)}`);
  }
  return hints.sort((a, b) => a.position.line - b.position.line || a.position.character - b.position.character);
}
