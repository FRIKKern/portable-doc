// SPDX-License-Identifier: Apache-2.0
// Code lenses for `portable-doc lsp`: above each top-level heading, its section's words and reading time
// ("120 words · 1 min"), counted as `stats --sections` counts them. The lens only shows; it runs nothing.

import { pointerOffsets } from './check-sarif.js';
import { sectionStats } from './section-stats.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

/** The lens title for a section's counts. */
export const lensTitle = (s) => `${s.words} ${s.words === 1 ? 'word' : 'words'} · ${s.minutes} min`;

/** One lens per top-level heading of `text`, on its block's range; none for bad JSON, a file that is not a doc or a doc with no heading. */
export function codeLenses(text) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const out = [];
  for (const s of sectionStats(Array.isArray(doc) ? doc : doc.blocks)) {
    if (s.heading === null) continue;
    const start = offsets.get(docPointer(doc, s.path));
    if (start === undefined) continue;
    const range = { start: positionAt(starts, start + shift), end: positionAt(starts, valueEnd(body, start) + shift) };
    out.push({ range, command: { title: lensTitle(s), command: '' } });
  }
  return out;
}
