// SPDX-License-Identifier: Apache-2.0
// Semantic tokens in `portable-doc lsp`: a doc coloured by meaning, not only as JSON. A block's or inline
// node's "type" value is a `type` token (`deprecated` when the node holds a field under an old name the
// upgrade table lists), a block's "id" a `variable`, an href, src or wikilink target a `string` with `link`
// (and `resolved` when it is a #anchor that names a heading or block id in the doc, as the dead-link check
// reads it), and a value, text, title or alt string a `string` with `text`; so a theme's `string.link` and
// `string.text` rules colour them. Everything else is left to the editor's JSON colouring. Places come from
// the pointer offsets the diagnostics use; a doc over MAX_DOC_BYTES, bad JSON or a file that is not a doc
// gets no tokens.

import { aliasTable } from '@portable-doc/text';
import { slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { fragment, ownFound } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { anchorsOf } from './doc-anchors.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

/** The token types and modifiers the server announces; a token's numbers index into them. */
export const legend = { tokenTypes: ['type', 'variable', 'string'], tokenModifiers: ['deprecated', 'link', 'text', 'resolved'] };

const [TYPE, VARIABLE, STRING] = [0, 1, 2];
const [DEPRECATED, LINK, TEXT, RESOLVED] = [1, 2, 4, 8];
const ADDRESS = new Set(['href', 'src']);
const WORDS = new Set(['value', 'text', 'title', 'alt']);
// The arrays inline nodes and marks sit in: a typed object there is an inline node, not a block.
const INLINE = /\/(?:content|children|marks)\/\d+$/;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const unescape = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');

/** The value at a JSON Pointer in `doc`, else undefined. */
function valueAt(doc, pointer) {
  let v = doc;
  for (const s of pointer.split('/').slice(1)) {
    const k = Array.isArray(v) ? Number(s) : unescape(s);
    if (typeof v !== 'object' || v === null || !Object.hasOwn(v, k)) return undefined;
    v = v[k];
  }
  return v;
}

/** Whether node `n` holds a field under an old name: `owner` is its type, `inline:` first for an inline node. */
const oldNamed = (n, owner) => Object.keys(n).some((k) => Object.hasOwn(aliasTable().aliases, `${owner}.${k}`));

/** The semantic tokens of a doc's text as LSP encodes them: { data } of five numbers per token; none for bad JSON, a file that is not a doc or one too big. */
export function semanticTokens(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return { data: [] };
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return { data: [] };
  const { body, shift, doc } = parsed;
  const at = pointerOffsets(body);
  const blocks = new Set();
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b, path) => blocks.add(docPointer(doc, path)));
  let names;
  const found = (href) => ownFound((names ??= anchorsOf(doc)), href);
  const under = Array.isArray(doc) ? '/' : '/blocks/';

  const tokens = [];
  for (const [pointer, start] of at) {
    if (body[start] !== '"' || !(pointer.startsWith(under) || pointer === '/title')) continue;
    const cut = pointer.lastIndexOf('/');
    const key = unescape(pointer.slice(cut + 1));
    const owner = pointer.slice(0, cut);
    const parent = valueAt(doc, owner);
    const v = isMap(parent) ? parent[key] : undefined;
    if (typeof v !== 'string') continue;
    const block = blocks.has(owner);
    let kind;
    let bits = 0;
    if (key === 'type' && (block || INLINE.test(owner))) {
      kind = TYPE;
      if (oldNamed(parent, block ? v : `inline:${v}`)) bits |= DEPRECATED;
    } else if (key === 'id' && block) kind = VARIABLE;
    else if (ADDRESS.has(key) || (key === 'target' && parent.type === 'wikilink')) {
      kind = STRING;
      bits |= LINK;
      // A wikilink names a heading by its text too, so its slug is tried as well.
      const wiki = key === 'target';
      if (v.startsWith('#') && fragment(v) !== '' && (found(v) || (wiki && found(`#${slug(fragment(v))}`)))) bits |= RESOLVED;
    } else if (WORDS.has(key)) {
      kind = STRING;
      bits |= TEXT;
    } else continue;
    tokens.push([start + shift, valueEnd(body, start) + shift, kind, bits]);
  }

  // Each token as LSP wants it: its line and start relative to the token before, its length, type and modifiers.
  tokens.sort((a, b) => a[0] - b[0]);
  const starts = lineStarts(text);
  const data = [];
  let line = 0;
  let character = 0;
  for (const [from, to, kind, bits] of tokens) {
    const p = positionAt(starts, from);
    data.push(p.line - line, p.line === line ? p.character - character : p.character, to - from, kind, bits);
    [line, character] = [p.line, p.character];
  }
  return { data };
}
