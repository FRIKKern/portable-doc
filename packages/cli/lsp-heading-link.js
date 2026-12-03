// SPDX-License-Identifier: Apache-2.0
// Heading links for `portable-doc lsp`, on the heading under the cursor. Copy link to this heading runs the
// command portable-doc.copyLink, whose answer is ./<path from the workspace folder>#<anchor>, the anchor
// render --heading-ids writes, for the client to put on the clipboard. Give this heading an id, on a heading
// with none, sets the slug ids writes, unique in the doc, so later word changes do not break its links.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { anchors, slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { outline } from './doc-anchors.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

export const COPY_LINK = 'portable-doc.copyLink';
const COPY_TITLE = 'Copy link to this heading';
// A quickfix kind of its own, so a client asking for quickfixes gets it and one asking for the lint fixes alone does not.
const ID_KIND = 'quickfix.id';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const hasId = (b) => typeof b.id === 'string' && b.id.trim() !== '';

/** A doc's headings: { doc, body, shift, heads, ids, blocks } with each heading's anchor in ids and its block by path in blocks; null when not a doc. */
function headingsOf(text) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const heads = outline(blocksOf(parsed.doc));
  const blocks = new Map();
  eachBlock(blocksOf(parsed.doc), (b, at) => blocks.set(at, b));
  return { ...parsed, heads, ids: anchors(heads), blocks };
}

/** The link to the heading at block `pointer` of the doc `uri`: ./<path from its workspace folder>#<anchor>, or { refused } with why. */
export function copyLink(text, uri, pointer, roots) {
  const found = text === undefined ? null : headingsOf(text);
  if (!found) return { refused: 'the doc is not open, or is not a doc' };
  const i = found.heads.findIndex((h) => docPointer(found.doc, h.path) === pointer);
  if (i < 0) return { refused: `no heading at ${pointer}` };
  let file;
  try {
    file = fileURLToPath(uri);
  } catch {
    return { refused: 'the doc is not a file' };
  }
  // The deepest workspace folder holding the doc; a doc outside them all is named by its own file name.
  const root = roots
    .filter((r) => {
      const rel = path.relative(r, file);
      return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
    })
    .sort((a, b) => b.length - a.length)[0];
  const rel = root ? path.relative(root, file) : path.basename(file);
  return `./${rel.split(path.sep).join('/')}#${found.ids[i]}`;
}

/** The id Give this heading an id sets on heading `i`: its text's slug, with -2, -3 when a block id or another heading's anchor has it; '' for a heading with no words. */
function freeId(found, i) {
  const base = slug(found.heads[i].text);
  if (base === '') return '';
  const taken = new Set(found.ids.filter((_, j) => j !== i));
  for (const b of found.blocks.values()) if (hasId(b)) taken.add(b.id);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** The heading actions for `params` (an LSP codeAction request's) over `text`, for the heading under params.range.start; [] elsewhere. */
export function headingLinkActions(text, params) {
  const found = headingsOf(text);
  if (!found || !found.heads.length) return [];
  const { doc, body, shift } = found;
  const uri = params.textDocument.uri;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const cursor = offsetAt(text, starts, params.range?.start ?? { line: 0, character: 0 }) - shift;
  // The last heading whose block spans the cursor: the innermost, as nested blocks come after their parent.
  let i = -1;
  found.heads.forEach((h, j) => {
    const from = offsets.get(docPointer(doc, h.path));
    if (from !== undefined && from <= cursor && cursor <= valueEnd(body, from)) i = j;
  });
  if (i < 0) return [];
  const pointer = docPointer(doc, found.heads[i].path);
  const wanted = (kind) => !params.context?.only || params.context.only.some((k) => kind === k || kind.startsWith(`${k}.`));
  const actions = [];
  if (wanted('source')) actions.push({ title: COPY_TITLE, kind: 'source', command: { title: COPY_TITLE, command: COPY_LINK, arguments: [uri, pointer] } });
  const block = found.blocks.get(found.heads[i].path);
  const id = hasId(block) || lossyAt(body) ? '' : freeId(found, i);
  if (id !== '' && wanted(ID_KIND)) {
    // A blank "id" gets its value replaced; else the id goes right after the type, as ids writes it.
    const value = jsonSafe(JSON.stringify(id));
    const blank = offsets.get(`${pointer}/id`);
    const after = valueEnd(body, offsets.get(`${pointer}/type`));
    const [from, to, newText] = blank !== undefined ? [blank, valueEnd(body, blank), value] : [after, after, `, "id": ${value}`];
    const range = { start: positionAt(starts, from + shift), end: positionAt(starts, to + shift) };
    actions.push({ title: `Give this heading an id: ${id}`, kind: ID_KIND, isPreferred: false, edit: { changes: { [uri]: [{ range, newText }] } } });
  }
  return actions;
}
