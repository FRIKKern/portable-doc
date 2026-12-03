// SPDX-License-Identifier: Apache-2.0
// Semantic tokens in `portable-doc lsp`, for the whole doc: a block's or inline node's "type" value is a
// `type` (`deprecated` when the node holds a field under an old name the upgrade table moves), a block's
// "id" a `variable`, an href, src or wikilink target a `string` with `link` (and `resolved` when it is a
// #anchor naming a block id or heading in the doc, as the dead-link check reads it), and a value, text,
// title or alt a `string` with `text`. Everything else is left to the editor's JSON colouring. The places
// come from the pointer offsets the diagnostics use; bad JSON, a file that is not a doc, or a doc over
// MAX_DOC_BYTES gets no tokens.

import { aliasTable } from '@portable-doc/text';
import { anchors, slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isRenderable } from './shared.js';
import { lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

const TYPES = ['type', 'variable', 'string'];
const MODIFIERS = ['deprecated', 'link', 'text', 'resolved'];
/** The legend initialize advertises: token types and modifiers, by their index in `data`. */
export const legend = { tokenTypes: TYPES, tokenModifiers: MODIFIERS };

const TYPE = TYPES.indexOf('type');
const VARIABLE = TYPES.indexOf('variable');
const STRING = TYPES.indexOf('string');
const bit = (name) => 1 << MODIFIERS.indexOf(name);
const ADDRESS = new Set(['href', 'src']);
const TEXT = new Set(['value', 'text', 'title', 'alt']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const unescape = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// Each owner's old field names, from the upgrade table: "callout" → {text}, "inline:text" → {...}.
let oldNames;
const oldNamesOf = (owner) => {
  if (!oldNames) {
    oldNames = new Map();
    for (const key of Object.keys(aliasTable().aliases)) {
      const cut = key.lastIndexOf('.');
      const o = key.slice(0, cut);
      if (!oldNames.has(o)) oldNames.set(o, new Set());
      oldNames.get(o).add(key.slice(cut + 1));
    }
  }
  return oldNames.get(owner);
};
const hasOldName = (node, type) => [oldNamesOf(type), oldNamesOf(`inline:${type}`)].some((names) => names && Object.keys(node).some((k) => names.has(k)));

/** The anchor a link value names in this doc: '#x' → x, a wikilink '[[#Heading]]' target → Heading; else null. */
function ownAnchor(key, v) {
  if (ADDRESS.has(key)) return v.startsWith('#') && v !== '#' ? decode(v.slice(1)) : null;
  const at = v.indexOf('#');
  return at >= 0 && v.slice(0, at).trim() === '' ? v.slice(at + 1).trim() : null;
}

/** The semantic tokens of a doc's text, as LSP's SemanticTokens: { data } in relative five-number groups. */
export function semanticTokens(text) {
  const none = { data: [] };
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return none;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return none;
  const { body, shift, doc } = parsed;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const ids = new Set();
  eachBlock(blocks, (b) => typeof b.id === 'string' && ids.add(b.id));
  const heads = new Set(anchors(outline(blocks)));
  const resolves = (a, wiki) => a !== '' && (ids.has(a) || heads.has(a) || (wiki && heads.has(slug(a))));

  const starts = lineStarts(text);
  const data = [];
  let last = { line: 0, character: 0 };
  const token = (start, type, modifiers = 0) => {
    const from = positionAt(starts, start + shift);
    const length = valueEnd(body, start) - start;
    data.push(from.line - last.line, from.line === last.line ? from.character - last.character : from.character, length, type, modifiers);
    last = from;
  };
  // Containers by pointer: the offsets come in text order, so a value's parent is always seen first.
  const containers = new Map([['', doc]]);
  for (const [pointer, start] of pointerOffsets(body)) {
    if (pointer === '') continue;
    const cut = pointer.lastIndexOf('/');
    const parent = containers.get(pointer.slice(0, cut));
    if (parent === undefined) continue;
    const key = unescape(pointer.slice(cut + 1));
    const v = Array.isArray(parent) ? parent[Number(key)] : isMap(parent) && Object.hasOwn(parent, key) ? parent[key] : undefined;
    if (typeof v === 'object' && v !== null) containers.set(pointer, v);
    if (typeof v !== 'string' || !isMap(parent) || body[start] !== '"') continue;
    if (key === 'type') token(start, TYPE, hasOldName(parent, v) ? bit('deprecated') : 0);
    else if (key === 'id') token(start, VARIABLE);
    else if (ADDRESS.has(key) || (key === 'target' && parent.type === 'wikilink')) {
      const a = ownAnchor(key, v);
      token(start, STRING, bit('link') | (a !== null && resolves(a, key === 'target') ? bit('resolved') : 0));
    } else if (TEXT.has(key)) token(start, STRING, bit('text'));
  }
  return { data };
}
