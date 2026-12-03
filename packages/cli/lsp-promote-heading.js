// SPDX-License-Identifier: Apache-2.0
// Promote section and Demote section, refactor.rewrite code actions of `portable-doc lsp` on a top-level heading:
// one WorkspaceEdit moves the heading and every heading in its section (as the section tool cuts it) one level
// up or down, each block laid out as format writes it, its id and other fields kept. Offered only when every
// level stays between 1 and 6, the doc still validates and lint's heading-jump rule finds no jump the doc did
// not have before (regradeSection in regrade-section.js, which the playground's Outline shares). A doc over
// MAX_DOC_BYTES, or one an edit would change a value of, gets none.

import { isHeading } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lossyAt } from './json.js';
import { regradeSection } from './regrade-section.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

const KIND = 'refactor.rewrite';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const isTop = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);

/** The Promote section and Demote section actions for `params` (an LSP codeAction request's) over `text`; [] off a top-level heading. */
export function promoteHeadingActions(text, params) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const blocks = blocksOf(doc);
  const starts = lineStarts(text);
  // The cursor in a line's indent counts as on the line's first value.
  let offset = offsetAt(text, starts, params.range?.start);
  while (offset < text.length && (text[offset] === ' ' || text[offset] === '\t')) offset++;
  const offsets = pointerOffsets(body);
  const span = (i) => {
    const start = offsets.get(docPointer(doc, `/blocks/${i}`));
    return start === undefined ? null : [start + shift, valueEnd(body, start) + shift];
  };
  const at = blocks.findIndex((b, i) => isTop(b) && span(i) && span(i)[0] <= offset && offset <= span(i)[1]);
  if (at === -1) return [];
  const uri = params.textDocument.uri;

  return [
    ['Promote section', -1],
    ['Demote section', 1],
  ].flatMap(([title, step]) => {
    const done = regradeSection(doc, at, step);
    if (!done) return [];
    const list = blocksOf(done.doc);
    const edits = done.indexes.map((i) => {
      const [start, end] = span(i);
      const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, start).line]))[0];
      return { range: { start: positionAt(starts, start), end: positionAt(starts, end) }, newText: jsonSafe(JSON.stringify(list[i], null, 2)).replace(/\n/g, `\n${indent}`) };
    });
    return [{ title, kind: KIND, edit: { changes: { [uri]: edits } } }];
  });
}
