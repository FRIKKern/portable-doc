// SPDX-License-Identifier: Apache-2.0
// Contents actions in `portable-doc lsp`: "Insert contents" on a doc with headings and no toc block, which
// puts one after its first top-level heading as `portable-doc toc` does, and "Refresh contents" on a doc whose
// toc block is out of date by toc --check's rule, which sets its items again. Each edit is the whole doc as
// `toc --write` writes it, laid out as format writes it; a doc the change would leave invalid, one a rewrite
// would change a value in (lossy) and one over MAX_DOC_BYTES get neither.

import { validate } from '@portable-doc/validate';
import { findToc, writeToc } from './commands/toc.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonText } from './shared.js';
import { lineStarts, parseText, positionAt } from './lsp-text.js';

const KIND = 'source';

/** The contents actions for `params` (an LSP codeAction request's) over `text`: at most one, kept only when params.context.only asks for its kind. */
export function tocActions(text, params) {
  if (params.context?.only && !params.context.only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const doc = parsed.doc;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  if (!outline(blocks).length) return [];
  const had = findToc(blocks) !== null;
  const { changed } = writeToc(blocks);
  if (!changed || !validate(doc).ok) return [];
  const newText = jsonText(doc);
  const end = positionAt(lineStarts(text), text.length);
  const edit = { changes: { [params.textDocument.uri]: [{ range: { start: { line: 0, character: 0 }, end }, newText }] } };
  return [{ title: had ? 'Refresh contents' : 'Insert contents', kind: KIND, edit }];
}
