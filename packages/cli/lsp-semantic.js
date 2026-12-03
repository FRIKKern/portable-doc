// SPDX-License-Identifier: Apache-2.0
// Semantic tokens in `portable-doc lsp`, so an editor colours a doc's JSON by meaning: each block's or inline
// node's "type" value is a type (deprecated when that node holds a field under an old name the upgrade table
// lists), each block id a variable, each href, src or wikilink target a string with the link modifier (and
// resolved when it is an #anchor naming a block in the doc, as the dead-link check reads it), and each text
// field (value, text, title, alt) a string with the text modifier. Everything else is left to the editor's
// JSON colouring. Places come from the pointer offsets the diagnostics use; a doc over MAX_DOC_BYTES, bad JSON
// or a file that is not a doc gets no tokens.

import { aliasTable } from '@portable-doc/text';
import { eachBlock } from './block-walk.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { model, resolve } from './lsp-navigate.js';
import { docPointer, positionAt, valueEnd } from './lsp-text.js';

/** The legend the server advertises; tokens index into it. */
export const legend = { tokenTypes: ['type', 'variable', 'string'], tokenModifiers: ['deprecated', 'link', 'text', 'resolved'] };
const TYPE = 0;
const VARIABLE = 1;
const STRING = 2;
const DEPRECATED = 1;
const LINK = 2;
const TEXT = 4;
const RESOLVED = 8;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const unescape = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const TEXT_KEYS = new Set(['value', 'text', 'title', 'alt']);
const LINK_KEYS = new Set(['href', 'src']);

let OLD; // "owner.old" keys of the alias table whose owner is a block or inline node type
const oldNames = () => (OLD ??= new Set(Object.keys(aliasTable().aliases).filter((k) => !k.slice(0, k.lastIndexOf('.')).includes('['))));

/** The value at a JSON Pointer in `doc`, else undefined. */
function valueAt(doc, pointer) {
  let v = doc;
  for (const s of pointer.split('/').slice(1)) {
    const k = Array.isArray(v) ? Number(s) : unescape(s);
    if (!isMap(v) && !Array.isArray(v)) return undefined;
    if (!Object.hasOwn(v, k)) return undefined;
    v = v[k];
  }
  return v;
}

/** A doc's semantic tokens as LSP's full-document result: { data } in the relative five-number encoding. */
export function semanticTokens(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return { data: [] };
  const m = model(text);
  if (!m) return { data: [] };
  const { doc, at, body, shift } = m;
  const blocks = new Set();
  eachBlock(m.blocks, (b, path) => blocks.add(docPointer(doc, path)));
  const resolved = new Set(m.links.filter((l) => l.file === null && resolve(m, l.anchor, l.wiki) !== undefined).map((l) => l.start));
  const ids = new Set(m.ids.map((i) => i.start));
  const old = oldNames();

  const tokens = [];
  const add = (start, type, modifiers) => tokens.push({ start: start + shift, end: valueEnd(body, start) + shift, type, modifiers });
  const under = Array.isArray(doc) ? '/' : '/blocks/';
  for (const [pointer, start] of at) {
    if (!pointer.startsWith(under) || body[start] !== '"') continue;
    const cut = pointer.lastIndexOf('/');
    const key = unescape(pointer.slice(cut + 1));
    const owner = pointer.slice(0, cut);
    const parent = valueAt(doc, owner);
    if (!isMap(parent) || typeof parent[key] !== 'string') continue;
    if (key === 'type') {
      const prefix = blocks.has(owner) ? parent.type : `inline:${parent.type}`;
      const deprecated = Object.keys(parent).some((k) => old.has(`${prefix}.${k}`));
      add(start, TYPE, deprecated ? DEPRECATED : 0);
    } else if (key === 'id' && ids.has(start + shift)) add(start, VARIABLE, 0);
    else if (LINK_KEYS.has(key) || (key === 'target' && parent.type === 'wikilink')) add(start, STRING, LINK | (resolved.has(start + shift) ? RESOLVED : 0));
    else if (TEXT_KEYS.has(key)) add(start, STRING, TEXT);
  }

  tokens.sort((a, b) => a.start - b.start);
  const data = [];
  let line = 0;
  let character = 0;
  for (const t of tokens) {
    const p = positionAt(m.starts, t.start);
    data.push(p.line - line, p.line === line ? p.character - character : p.character, t.end - t.start, t.type, t.modifiers);
    line = p.line;
    character = p.character;
  }
  return { data };
}
