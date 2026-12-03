// SPDX-License-Identifier: Apache-2.0
// Code lenses for `portable-doc lsp`: one above each top-level heading reading "N words · M min", the
// section's counts as `stats --sections` gives them (section-stats.js), so the long sections show as you write.

import { pointerOffsets } from './check-sarif.js';
import { sectionStats } from './section-stats.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';
import { MAX_DOC_BYTES } from './commands/rename.js';

const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The lenses of `text`: one per top-level section with a heading, at its heading block; none for bad JSON, a file that is not a doc or one over MAX_DOC_BYTES. */
export function codeLenses(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const out = [];
  for (const s of sectionStats(Array.isArray(doc) ? doc : doc.blocks)) {
    const start = s.heading === null ? undefined : offsets.get(docPointer(doc, s.path));
    if (start === undefined) continue;
    const range = { start: positionAt(starts, start + shift), end: positionAt(starts, valueEnd(body, start) + shift) };
    out.push({ range, command: { title: `${counted(s.words, 'word')} · ${s.minutes} min`, command: '' } });
  }
  return out;
}
