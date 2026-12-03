// SPDX-License-Identifier: Apache-2.0
// Code lenses for `portable-doc lsp`: one above each top-level heading reading "N words · M min", from the
// section counts `stats --sections` gives (section-stats.js), so the numbers are stats'. The intro before
// the first heading gets none. A doc over MAX_DOC_BYTES, bad JSON or a file that is not a doc gets none.

import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { sectionStats } from './section-stats.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt } from './lsp-text.js';

/** The lenses of `text`: [{ range, command: { title, command: '' } }], one per top-level section heading. */
export function codeLenses(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  if (!Array.isArray(blocks)) return [];
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const out = [];
  for (const s of sectionStats(blocks)) {
    if (s.heading === null) continue;
    const at = offsets.get(docPointer(doc, s.path));
    if (at === undefined) continue;
    const start = positionAt(starts, at + shift);
    out.push({ range: { start, end: start }, command: { title: `${s.words} ${s.words === 1 ? 'word' : 'words'} · ${s.minutes} min`, command: '' } });
  }
  return out;
}
