// SPDX-License-Identifier: Apache-2.0
// Semantic tokens in `portable-doc lsp`: a doc's JSON coloured by meaning, for the whole document. A block's or
// inline node's "type" value is a type token, deprecated when that node holds an old name the upgrade table
// lists (alias-table.js); a block's "id" value is a variable; an address (href, src, poster, url, a
// wikilink's target) is a string with the link modifier, plus resolved when it is a #anchor naming a heading
// or block id in the doc (as the dead-link check reads it); a text-bearing field (value, text, title, alt) is a
// string with the text modifier. Editors' selectors read these as string.link and string.text. Everything
// else is left to the editor's JSON colouring. Places come from check-sarif.js's pointerOffsets, the
// diagnostics' own; a doc over MAX_DOC_BYTES, bad JSON or a file that is not a doc gets no tokens.

import { aliasTable } from '@portable-doc/text';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { ownFound } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { anchorsOf } from './doc-anchors.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

const TYPES = ['type', 'variable', 'string'];
const MODIFIERS = ['deprecated', 'link', 'text', 'resolved'];
/** The legend the server announces in semanticTokensProvider. */
export const legend = { tokenTypes: TYPES, tokenModifiers: MODIFIERS };
const [TYPE, VARIABLE, STRING] = [0, 1, 2];
const [DEPRECATED, LINK, TEXT, RESOLVED] = [1, 2, 4, 8];

// The fields that hold an address, as link-list.js reads them, and those that hold words.
const ADDRESS = new Set(['href', 'src', 'poster', 'url']);
const WORDS = new Set(['value', 'text', 'title', 'alt']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const escapeKey = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');

/** The semantic tokens of a doc's text, LSP's relative encoding: { data: [deltaLine, deltaStart, length, type, modifiers, ...] }. */
export function semanticTokens(text) {
  const none = { data: [] };
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return none;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return none;
  const { body, shift, doc } = parsed;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const at = pointerOffsets(body);
  const starts = lineStarts(text);
  const blockAt = new Set();
  eachBlock(blocks, (b, path) => blockAt.add(docPointer(doc, path)));
  const aliases = aliasTable().aliases;
  // A node holds an old name when one of its own keys is listed for its owner: its block type, or inline:<type>.
  const old = (node, block) => Object.keys(node).some((k) => Object.hasOwn(aliases, `${block ? '' : 'inline:'}${node.type}.${k}`));
  let names;
  const resolves = (href) => href.startsWith('#') && ownFound((names ??= anchorsOf(doc)), href);

  const tokens = [];
  const walk = (v, pointer, depth) => {
    if (depth > MAX_VALUE_DEPTH) return;
    if (Array.isArray(v)) return v.forEach((x, n) => walk(x, `${pointer}/${n}`, depth + 1));
    if (!isMap(v)) return;
    const block = blockAt.has(pointer);
    for (const [key, x] of Object.entries(v)) {
      const p = `${pointer}/${escapeKey(key)}`;
      if (typeof x !== 'string') {
        walk(x, p, depth + 1);
        continue;
      }
      const start = at.get(p);
      if (start === undefined || body[start] !== '"') continue;
      let kind;
      if (key === 'type') kind = [TYPE, old(v, block) ? DEPRECATED : 0];
      else if (key === 'id' && block) kind = [VARIABLE, 0];
      else if (ADDRESS.has(key)) kind = [STRING, LINK | (resolves(x) ? RESOLVED : 0)];
      else if (key === 'target' && v.type === 'wikilink') kind = [STRING, LINK];
      else if (WORDS.has(key)) kind = [STRING, TEXT];
      if (kind) tokens.push([start + shift, valueEnd(body, start) + shift, ...kind]);
    }
  };
  walk(blocks, Array.isArray(doc) ? '' : '/blocks', 0);

  tokens.sort((a, b) => a[0] - b[0]);
  const data = [];
  let line = 0;
  let character = 0;
  for (const [from, to, type, modifiers] of tokens) {
    const start = positionAt(starts, from);
    const end = positionAt(starts, to);
    // A JSON string never spans lines; a token that would (a raw line break in bad text) is left out.
    if (end.line !== start.line) continue;
    data.push(start.line - line, start.line === line ? start.character - character : start.character, to - from, type, modifiers);
    line = start.line;
    character = start.character;
  }
  return { data };
}
