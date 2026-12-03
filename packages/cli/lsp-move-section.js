// SPDX-License-Identifier: Apache-2.0
// "Move section to new doc" for `portable-doc lsp`: on a top-level heading, a refactor.move code action whose
// WorkspaceEdit makes <anchor>.json beside the doc (<anchor>-2.json, -3 when that is taken), titled by the
// heading and holding its section as `section` cuts it, leaves a paragraph linking the new doc in its place, and
// rewrites every #link to a block that moved, in the doc and in each doc under the workspace folder, with
// move-section's moveBlocks. Offered only to a client whose edits can create files; one that resolves edits gets
// the edit on codeAction/resolve, so the workspace is read only when the action is picked. At most
// MAX_RENAME_DOCS docs are read for links, each at most MAX_DOC_BYTES; the doc itself over that gets no action.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { slug } from './anchors.js';
import { pointerOffsets } from './check-sarif.js';
import { moveBlocks } from './commands/move-section.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { locate } from './commands/section.js';
import { headingAnchors } from './merge-links.js';
import { isRenderable, jsonSafe, jsonText } from './shared.js';
import { textEdits, under, workspaceDocs } from './lsp-rename-file.js';
import { lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

export const KIND = 'refactor.move';
const TITLE = 'Move section to new doc';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const fileOf = (uri) => {
  try {
    return typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};

/** The top-level heading whose block holds `position`'s line: { parsed, base, at, found, anchor, words }, else null. */
function headingAt(text, position) {
  if (typeof position?.line !== 'number' || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const blocks = blocksOf(doc);
  const base = Array.isArray(doc) ? '' : '/blocks';
  const at = pointerOffsets(body);
  const starts = lineStarts(text);
  const lineOf = (offset) => positionAt(starts, offset + shift).line;
  let i = -1;
  for (let k = 0; k < blocks.length; k++) {
    const s = at.get(`${base}/${k}`);
    if (s === undefined || lineOf(s) > position.line) break;
    if (lineOf(valueEnd(body, s)) >= position.line) i = k;
  }
  if (i === -1) return null;
  const found = locate(blocks, `/blocks/${i}`);
  const anchor = headingAnchors(blocks).find(([, b]) => b === blocks[i])?.[0];
  if (found.from === undefined || !anchor) return null;
  return { parsed, base, at, found, anchor, words: toPlainText([blocks[i]]).trim() };
}

/** <anchor>.json in `dir`, or the first of <anchor>-2.json, -3 that is neither on disk nor open. */
function freeFile(dir, anchor, isOpen) {
  const stem = slug(anchor) || 'section';
  for (let n = 1; ; n++) {
    const file = path.join(dir, `${stem}${n === 1 ? '' : `-${n}`}.json`);
    if (!fs.existsSync(file) && !isOpen(pathToFileURL(file).href)) return file;
  }
}

/** The move of the section whose heading holds `position` in `text`, the doc at `uri`: { edit }, { message } when it cannot move, else null. */
export function moveSectionEdit(text, uri, position, roots, openText) {
  const file = fileOf(uri);
  const h = file && headingAt(text, position);
  if (!h) return null;
  const { parsed, base, at, found, anchor, words } = h;
  const toFile = freeFile(path.dirname(file), anchor, (u) => openText(u) !== undefined);
  const root = roots.find((r) => under(r, file));
  const read = root ? workspaceDocs(root, openText) : { docs: [] };
  if (read.message) return { message: `${read.message}; the section was not moved` };

  // moveBlocks works in place, so it gets copies.
  const others = read.docs.filter((d) => d.file !== file && d.file !== toFile).map((d) => ({ file: d.file, doc: structuredClone(d.doc), source: d }));
  const src = { file, doc: structuredClone(parsed.doc) };
  const tgt = { file: toFile, doc: { ...(words ? { title: words } : {}), blocks: [] } };
  moveBlocks([src, tgt, ...others], src, tgt, found, 0, path.basename(toFile));
  const left = blocksOf(src.doc);
  const link = { type: 'paragraph', content: [{ type: 'text', value: words || path.basename(toFile), marks: [{ type: 'link', href: `./${path.basename(toFile)}` }] }] };
  const whole = (blocks) => (Array.isArray(src.doc) ? blocks : { ...src.doc, blocks });
  if (!validate(whole([...left.slice(0, found.from), link, ...left.slice(found.from)])).ok || !validate(tgt.doc).ok) return { message: 'after the move a doc would not validate, so the section was not moved' };

  // The doc's own edits: each rewritten link outside the section, as one string each, then the section's
  // blocks swapped for the link paragraph, at the section's indent.
  const original = blocksOf(parsed.doc);
  const edits = textEdits(text, whole([...left.slice(0, found.from), ...original.slice(found.from, found.to), ...left.slice(found.from)]));
  const { body, shift } = parsed;
  const start = at.get(`${base}/${found.from}`);
  const end = valueEnd(body, at.get(`${base}/${found.to - 1}`));
  const indent = /^[ \t]*/.exec(body.slice(body.lastIndexOf('\n', start - 1) + 1))[0];
  const starts = lineStarts(text);
  edits.push({ range: { start: positionAt(starts, start + shift), end: positionAt(starts, end + shift) }, newText: jsonSafe(JSON.stringify(link, null, 2)).replace(/\n/g, `\n${indent}`) });

  const toUri = pathToFileURL(toFile).href;
  const zero = { line: 0, character: 0 };
  const documentChanges = [
    { kind: 'create', uri: toUri, options: { overwrite: false, ignoreIfExists: false } },
    { textDocument: { uri: toUri, version: null }, edits: [{ range: { start: zero, end: zero }, newText: jsonText(tgt.doc) }] },
    { textDocument: { uri, version: null }, edits },
  ];
  for (const d of others) {
    const changes = d.changed ? textEdits(d.source.text, d.doc) : [];
    if (changes.length) documentChanges.push({ textDocument: { uri: d.source.uri, version: null }, edits: changes });
  }
  return { edit: { documentChanges } };
}

/** codeAction/resolve for the action: its edit, or `disabled` with why it cannot move. Another action comes back as it is. */
export function resolveMoveSection(action, roots, openText) {
  const where = action?.data?.moveSection;
  const text = where && openText(where.uri);
  if (typeof text !== 'string') return action;
  const out = moveSectionEdit(text, where.uri, where.position, roots, openText);
  if (!out) return action;
  return out.edit ? { ...action, edit: out.edit } : { ...action, disabled: { reason: out.message } };
}

/**
 * The action for `params` (an LSP codeAction request's) over `text`, when params.range starts on a top-level
 * heading, the client's edits can create files and params.context.only asks for refactor.move: [] or [action].
 */
export function moveSectionActions(text, params, roots, openText, capabilities) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  const edits = capabilities?.workspace?.workspaceEdit;
  if (edits?.documentChanges !== true || !edits.resourceOperations?.includes?.('create')) return [];
  const uri = params.textDocument.uri;
  const position = params.range?.start;
  if (!fileOf(uri) || !headingAt(text, position)) return [];
  const action = { title: TITLE, kind: KIND, data: { moveSection: { uri, position } } };
  if (capabilities?.textDocument?.codeAction?.resolveSupport?.properties?.includes?.('edit')) return [action];
  const done = resolveMoveSection(action, roots, openText);
  return done.edit || done.disabled ? [done] : [];
}
