// SPDX-License-Identifier: Apache-2.0
// Code lenses for `portable-doc lsp`: above each top-level heading, its section's words and reading time,
// counted as `portable-doc stats --sections` counts them (section-stats.js).

import { pointerOffsets } from './check-sarif.js';
import { isRenderable } from './shared.js';
import { sectionStats } from './section-stats.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

const counted = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One lens per top-level section heading of `text`: "N words · M min"; none for bad JSON or a file that is not a doc. */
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
    out.push({ range, command: { title: `${counted(s.words, 'word')} · ${s.minutes} min`, command: '' } });
  }
  return out;
}
