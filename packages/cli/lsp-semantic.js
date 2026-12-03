// SPDX-License-Identifier: Apache-2.0
// Semantic tokens in `portable-doc lsp` (full document): a doc's JSON coloured by what it means, not
// by its JSON kind. Each block's or inline node's "type" value is a type (deprecated when the node holds
// a field under an old name upgrade moves), each block's "id" a variable, each href, src or wikilink
// target a string with the link modifier (and resolved when it is a #anchor that names a block in the doc,
// read as go to definition reads it) and each value, text, title or alt string a string with the text
// modifier; a theme's string.link and string.text rules pick those out. Everything else is left to the
// editor's JSON colouring. A doc over MAX_DOC_BYTES, bad JSON or a file that is not a doc gets none.

import { aliasTable } from '@portable-doc/text';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { model, resolve, valueAt } from './lsp-navigate.js';
import { positionAt, valueEnd } from './lsp-text.js';

const TYPES = ['type', 'variable', 'string'];
const MODIFIERS = ['deprecated', 'link', 'text', 'resolved'];
export const legend = { tokenTypes: TYPES, tokenModifiers: MODIFIERS };

const bit = (name) => 1 << MODIFIERS.indexOf(name);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const unescape = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const LINK = new Set(['href', 'src']);
const TEXT = new Set(['value', 'text', 'title', 'alt']);

/** Whether a node of type `type` holds a field under a name the upgrade table lists as old, as a block or an inline node. */
function holdsOldName(node, type) {
  const old = aliasTable().aliases;
  return Object.keys(node).some((k) => k !== 'type' && (Object.hasOwn(old, `${type}.${k}`) || Object.hasOwn(old, `inline:${type}.${k}`)));
}

/** The semantic tokens of a doc's text, as LSP's SemanticTokens: { data } of five numbers per token; empty for a doc that gets none. */
export function semanticTokens(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return { data: [] };
  const m = model(text);
  if (!m) return { data: [] };
  // The pointer offsets the diagnostics place problems by, from the model's one parse.
  const { at, body, shift } = m;
  const tokens = [];
  const add = (start, type, mods = 0) => tokens.push({ start: start + shift, end: valueEnd(body, start) + shift, type: TYPES.indexOf(type), mods });

  const ids = new Set(m.ids.map((i) => i.start));
  const links = new Map(m.links.map((l) => [l.start, l]));
  const under = Array.isArray(m.doc) ? '/' : '/blocks/';
  for (const [pointer, start] of at) {
    if (!pointer.startsWith(under) || body[start] !== '"') continue;
    if (ids.has(start + shift)) {
      add(start, 'variable');
      continue;
    }
    const cut = pointer.lastIndexOf('/');
    const key = unescape(pointer.slice(cut + 1));
    const parent = valueAt(m.doc, pointer.slice(0, cut));
    if (!isMap(parent) || typeof parent[key] !== 'string') continue;
    if (key === 'type') add(start, 'type', holdsOldName(parent, parent.type) ? bit('deprecated') : 0);
    else if (LINK.has(key) || (key === 'target' && parent.type === 'wikilink')) {
      const l = links.get(start + shift);
      const resolved = l && l.file === null && resolve(m, l.anchor, l.wiki) !== undefined;
      add(start, 'string', bit('link') | (resolved ? bit('resolved') : 0));
    } else if (TEXT.has(key)) add(start, 'string', bit('text'));
  }

  // LSP's encoding: each token's line and start relative to the token before it, then its length, type and modifiers.
  const data = [];
  let line = 0;
  let character = 0;
  for (const t of tokens.sort((a, b) => a.start - b.start)) {
    const p = positionAt(m.starts, t.start);
    data.push(p.line - line, p.line === line ? p.character - character : p.character, t.end - t.start, t.type, t.mods);
    line = p.line;
    character = p.character;
  }
  return { data };
}
