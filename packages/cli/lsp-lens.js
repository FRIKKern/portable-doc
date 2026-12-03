// SPDX-License-Identifier: Apache-2.0
// Code lenses for `portable-doc lsp`: above each top-level heading, its section's words and reading time,
// counted as `portable-doc stats --sections` counts them (section-stats.js).

import { pointerOffsets } from './check-sarif.js';
import { isRenderable } from './shared.js';
import { sectionStats } from './section-stats.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

/** The lens title of a section: "N words · M min". */
export const lensTitle = (s) => `${s.words} ${s.words === 1 ? 'word' : 'words'} · ${s.minutes} min`;

/** One code lens per top-level heading of `text`, at its block; none for bad JSON or a file that is not a doc. */
export function codeLenses(text) {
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
    const start = offsets.get(docPointer(doc, s.path));
    if (start === undefined) continue;
    const range = { start: positionAt(starts, start + shift), end: positionAt(starts, valueEnd(body, start) + shift) };
    out.push({ range, command: { title: lensTitle(s), command: '' } });
  }
  return out;
}
