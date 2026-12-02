// SPDX-License-Identifier: Apache-2.0
// Semantic tokens for `portable-doc lsp`, so an editor colours a doc's JSON by meaning: a block's or
// inline node's "type" value (deprecated when the node holds a field under an old name upgrade moves),
// a block's "id", an address (href, src, a wikilink's target; resolved when it is a #anchor this doc
// has) and a text value (value, text, title, alt). The rest is left to the editor's JSON colouring.
// Places come from the pointer offsets the diagnostics use; bad JSON or a doc over MAX_DOC_BYTES gets none.

import { aliasTable } from '@portable-doc/text';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { anchorsOf } from './doc-anchors.js';
import { ownFound } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

/** The legend the server announces; a token's type and modifiers are indexes into it. */
export const legend = { tokenTypes: ['type', 'variable', 'string'], tokenModifiers: ['deprecated', 'link', 'text', 'resolved'] };
const [TYPE, VARIABLE, STRING] = [0, 1, 2];
const [DEPRECATED, LINK, TEXT, RESOLVED] = [1, 2, 4, 8];
const ADDRESS = new Set(['href', 'src']);
const WORDS = new Set(['value', 'text', 'title', 'alt']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const unescape = (step) => step.replace(/~1/g, '/').replace(/~0/g, '~');

let OLD; // "owner.old" for each block or inline node field upgrade moves
const isOld = (owner, node) => {
  OLD ??= new Set(Object.keys(aliasTable().aliases));
  return Object.keys(node).some((k) => OLD.has(`${owner}.${k}`));
};

/** Each token of `text` as { start, length, type, modifiers }, offsets into `text`, in order; none for bad JSON, a file that is not a doc or one too big. */
export function tokensOf(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const blocks = new Set();
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (_, p) => blocks.add(docPointer(doc, p)));
  const under = Array.isArray(doc) ? '/' : '/blocks/';
  let names;
  // The parent of a value, by its pointer's steps; each lookup walks down from the root, as deep as the value.
  const parentOf = (steps) => {
    let v = doc;
    for (const s of steps.slice(0, -1)) v = Array.isArray(v) ? v[Number(s)] : isMap(v) ? v[s] : undefined;
    return v;
  };
  const out = [];
  for (const [pointer, start] of pointerOffsets(body)) {
    if (!pointer.startsWith(under) || body[start] !== '"') continue;
    const steps = pointer.slice(1).split('/').map(unescape);
    const key = steps.at(-1);
    if (key !== 'type' && key !== 'id' && key !== 'target' && !ADDRESS.has(key) && !WORDS.has(key)) continue;
    const node = parentOf(steps);
    if (!isMap(node)) continue;
    const value = node[key];
    const owner = pointer.slice(0, pointer.lastIndexOf('/'));
    const token = (type, modifiers) => out.push({ start: start + shift, length: valueEnd(body, start) - start, type, modifiers });
    if (key === 'type') token(TYPE, isOld(blocks.has(owner) ? value : `inline:${value}`, node) ? DEPRECATED : 0);
    else if (key === 'id' && blocks.has(owner)) token(VARIABLE, 0);
    else if (ADDRESS.has(key) || (key === 'target' && node.type === 'wikilink')) {
      const resolved = value.startsWith('#') && ownFound((names ??= anchorsOf(doc)), value);
      token(STRING, LINK | (resolved ? RESOLVED : 0));
    } else if (WORDS.has(key)) token(STRING, TEXT);
  }
  return out;
}

/** The semantic tokens of `text` for textDocument/semanticTokens/full: { data } in LSP's relative five-number form. */
export function semanticTokens(text) {
  const starts = lineStarts(text);
  const data = [];
  let [line, character] = [0, 0];
  for (const t of tokensOf(text)) {
    const at = positionAt(starts, t.start);
    data.push(at.line - line, at.line === line ? at.character - character : at.character, t.length, t.type, t.modifiers);
    [line, character] = [at.line, at.character];
  }
  return { data };
}
