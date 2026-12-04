// SPDX-License-Identifier: Apache-2.0
// Compare with next code block, a code action of `portable-doc lsp` on a code block followed (in the same
// list) by another: inserts after that second block the diff block `diff --as-block doc.json#a doc.json#b`
// gives (diff-block.js), laid out as format writes it. Offered only when the doc it gives validates; a doc
// over MAX_DOC_BYTES, one a rewrite would change a value of, or sides past MAX_LINES get none.

import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { codeOf, diffBlock, holderOf } from './diff-block.js';
import { MAX_LINES, linesOf } from './diff-text.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

// Its own sub-kind, so the block refactors' list stays as it is.
const KIND = 'refactor.rewrite.diff';
export const TITLE = 'Compare with next code block';

/** The file name a uri ends in, as the sides of the diff are named. */
const fileName = (uri) => {
  const last = String(uri).split(/[/\\]/).at(-1);
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

/** Compare with next code block for `params` (an LSP codeAction request's) over `text`, on the innermost code block under the cursor. */
export function diffBlockActions(text, params) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  let offset = offsetAt(text, starts, params.range?.start);
  while (offset < text.length && (text[offset] === ' ' || text[offset] === '\t')) offset++;
  // A code block nests in another block, never in a code block: the last one holding the cursor is the one.
  let under = null;
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b, path) => {
    if (b.type !== 'code') return;
    const start = offsets.get(docPointer(doc, path));
    if (start !== undefined && start + shift <= offset && offset <= valueEnd(body, start) + shift) under = { block: b, path };
  });
  const at = under && holderOf(doc, under.path);
  if (!at) return [];
  const next = at.holder.findIndex((b, i) => i > at.index && b?.type === 'code');
  if (next === -1) return [];
  const second = at.holder[next];
  const sides = [under.block, second];
  if (sides.some((b) => linesOf(codeOf(b)).length > MAX_LINES)) return [];
  const holderPath = under.path.split('/').slice(0, -1).join('/');
  const name = (b, i) => `${fileName(params.textDocument.uri)}#${typeof b.id === 'string' && b.id !== '' ? b.id : `${holderPath}/${i}`}`;
  const lang = [under.block.lang, second.lang].find((l) => typeof l === 'string' && l !== '') ?? '';
  const { block } = diffBlock({ name: name(under.block, at.index), text: codeOf(under.block) }, { name: name(second, next), text: codeOf(second) }, lang);
  const copy = JSON.parse(body);
  holderOf(copy, under.path).holder.splice(next + 1, 0, block);
  if (!validate(copy).ok) return [];
  const from = offsets.get(docPointer(doc, `${holderPath}/${next}`));
  if (from === undefined) return [];
  const end = positionAt(starts, valueEnd(body, from) + shift);
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, from + shift).line]))[0];
  const newText = `,\n${indent}${laidWith(block, '  ').trimEnd().replace(/\n/g, `\n${indent}`)}`;
  return [{ title: TITLE, kind: KIND, edit: { changes: { [params.textDocument.uri]: [{ range: { start: end, end }, newText }] } } }];
}
