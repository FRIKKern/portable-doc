// SPDX-License-Identifier: Apache-2.0
// Code lenses for `portable-doc lsp`: above each top-level heading, its section's words and reading time,
// counted as `portable-doc stats --sections` counts them (section-stats.js).

import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { sectionStats } from './section-stats.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt } from './lsp-text.js';

/** One lens per top-level heading of `text`, at its block's start: "N words · M min". None for bad JSON or a file that is not a doc. */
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
    const at = s.heading === null ? undefined : offsets.get(docPointer(doc, s.path));
    if (at === undefined) continue;
    const start = positionAt(starts, at + shift);
    out.push({ range: { start, end: start }, command: { title: `${s.words} ${s.words === 1 ? 'word' : 'words'} · ${s.minutes} min`, command: '' } });
  }
  return out;
}
