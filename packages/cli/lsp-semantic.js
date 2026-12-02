// SPDX-License-Identifier: Apache-2.0
// Semantic tokens for `portable-doc lsp`: a doc's JSON coloured by meaning. The "type" value of each
// object in a list (a block, an inline node, a mark) is a type, deprecated when its object holds a
// field under an old name upgrade moves; a block's "id" is a variable; an href, src or wikilink target
// is a string with the link modifier, and resolved too when it is a #anchor this doc has; a value,
// text, title or alt is a string with the text modifier. Everything else is left to the editor's JSON
// colouring. Places come from the pointer offsets the diagnostics use; bad JSON, a file that is not a
// doc or one over MAX_DOC_BYTES gets none.

import { currentNames } from '@portable-doc/text';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { anchorsOf } from './doc-anchors.js';
import { ownFound } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { changes } from './commands/upgrade.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

export const legend = { tokenTypes: ['type', 'variable', 'string'], tokenModifiers: ['deprecated', 'link', 'text', 'resolved'] };
const [TYPE, VARIABLE, STRING] = [0, 1, 2];
const [DEPRECATED, LINK, TEXT, RESOLVED] = [1, 2, 4, 8];
const ADDRESS = new Set(['href', 'src']);
const WORDS = new Set(['value', 'text', 'title', 'alt']);

const unescape = (key) => key.replace(/~1/g, '/').replace(/~0/g, '~');
// The value at a JSON pointer in `doc`.
const get = (doc, pointer) => pointer.split('/').slice(1).reduce((v, k) => (v == null ? undefined : v[unescape(k)]), doc);

/** The semantic tokens of a doc's text as LSP's { data }: five numbers per token, each place relative to the one before. */
export function semanticTokens(text) {
  const empty = { data: [] };
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return empty;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return empty;
  const { body, shift, doc } = parsed;
  const at = pointerOffsets(body);
  const starts = lineStarts(text);
  const blocks = new Set();
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b, p) => blocks.add(docPointer(doc, p)));
  // Each object the upgrade would rename a field of: its "type" is an old name's.
  const old = new Set(changes(doc, currentNames(doc)).map((c) => c.path));
  let names;
  const under = Array.isArray(doc) ? '/' : '/blocks/';
  const tokens = [];
  for (const [pointer, start] of at) {
    if (!pointer.startsWith(under) || body[start] !== '"') continue;
    const cut = pointer.lastIndexOf('/');
    const [parent, key] = [pointer.slice(0, cut), unescape(pointer.slice(cut + 1))];
    let kind;
    if (key === 'type' && Array.isArray(get(doc, parent.slice(0, parent.lastIndexOf('/'))))) kind = [TYPE, old.has(parent) ? DEPRECATED : 0];
    else if (key === 'id' && blocks.has(parent)) kind = [VARIABLE, 0];
    else if (ADDRESS.has(key) || (key === 'target' && get(doc, parent)?.type === 'wikilink')) {
      const href = get(doc, pointer);
      kind = [STRING, LINK | (typeof href === 'string' && href.startsWith('#') && ownFound((names ??= anchorsOf(doc)), href) ? RESOLVED : 0)];
    } else if (WORDS.has(key)) kind = [STRING, TEXT];
    if (kind) tokens.push({ start: start + shift, length: valueEnd(body, start) - start, kind });
  }
  const data = [];
  let [line, character] = [0, 0];
  for (const t of tokens.sort((a, b) => a.start - b.start)) {
    const p = positionAt(starts, t.start);
    data.push(p.line - line, p.line === line ? p.character - character : p.character, t.length, t.kind[0], t.kind[1]);
    [line, character] = [p.line, p.character];
  }
  return { data };
}
