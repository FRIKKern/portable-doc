// SPDX-License-Identifier: Apache-2.0
// Code lenses for `portable-doc lsp`: above each top-level heading, its section's words and reading time
// ("120 words · 1 min"), counted as `portable-doc stats --sections` counts them (section-stats.js). The
// server asks the editor to refresh them each time it publishes the doc's diagnostics.

import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { sectionStats } from './section-stats.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

/** The lens title for a section: "N words · M min". */
export const lensTitle = (s) => `${s.words} word${s.words === 1 ? '' : 's'} · ${s.minutes} min`;

/** One code lens per top-level heading of `text`; none for bad JSON, a file that is not a doc or one over MAX_DOC_BYTES. */
export function codeLenses(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const lenses = [];
  for (const s of sectionStats(Array.isArray(doc) ? doc : doc.blocks)) {
    const start = s.heading === null ? undefined : offsets.get(docPointer(doc, s.path));
    if (start === undefined) continue;
    const range = { start: positionAt(starts, start + shift), end: positionAt(starts, valueEnd(body, start) + shift) };
    lenses.push({ range, command: { title: lensTitle(s), command: '' } });
  }
  return lenses;
}
