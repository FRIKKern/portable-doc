// SPDX-License-Identifier: Apache-2.0
// Code lenses for `portable-doc lsp`: above each top-level heading, its section's words and reading
// time, counted as `portable-doc stats --sections` counts them (section-stats.js).

import { pointerOffsets } from './check-sarif.js';
import { isRenderable } from './shared.js';
import { sectionStats } from './section-stats.js';
import { docPointer, lineStarts, parseText, positionAt } from './lsp-text.js';

/** One lens per top-level heading of `text` reading "N words · M min"; none for bad JSON or a file that is not a doc. */
export function codeLenses(text) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const out = [];
  for (const s of sectionStats(Array.isArray(doc) ? doc : doc.blocks)) {
    if (s.heading === null) continue; // the intro has no heading to stand above
    const at = offsets.get(docPointer(doc, s.path));
    if (at === undefined) continue;
    const start = positionAt(starts, at + shift);
    out.push({ range: { start, end: start }, command: { title: `${s.words} ${s.words === 1 ? 'word' : 'words'} · ${s.minutes} min`, command: '' } });
  }
  return out;
}
