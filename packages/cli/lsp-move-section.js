// SPDX-License-Identifier: Apache-2.0
// Move section to new doc, a refactor.move code action of `portable-doc lsp` on a top-level heading: one
// WorkspaceEdit makes <anchor>.json beside the doc (anchor-2.json, -3 when that name is taken), titled with the
// heading, holding the heading and its section as move-section cuts it; puts a link paragraph to the new doc in
// the section's place; and rewrites each #link to a moved block, in the doc and in every doc under the
// workspace folder, with move-section's own moveBlocks. Other docs get one edit per JSON string that changed.
// Offered only to a client that takes file creation in a WorkspaceEdit, and only when every doc it changes
// still validates. At most MAX_RENAME_DOCS docs are read, each at most MAX_DOC_BYTES.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { slug } from './anchors.js';
import { jsonFiles } from './check.js';
import { pointerOffsets } from './check-sarif.js';
import { existsInside, insideFolder, readInside } from './inside-folder.js';
import { readConfig } from './config.js';
import { moveBlocks } from './commands/move-section.js';
import { MAX_DOC_BYTES, hrefTo } from './commands/rename.js';
import { locate } from './commands/section.js';
import { lossyAt } from './json.js';
import { headingAnchors } from './merge-links.js';
import { isRenderable, jsonSafe, jsonText } from './shared.js';
import { MAX_RENAME_DOCS, changedStrings } from './lsp-rename-file.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

const KIND = 'refactor.move';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** Whether a client's capabilities take documentChanges with a file creation in a WorkspaceEdit. */
export const createsFiles = (capabilities) => {
  const we = capabilities?.workspace?.workspaceEdit;
  return we?.documentChanges === true && Array.isArray(we.resourceOperations) && we.resourceOperations.includes('create');
};

/** Text edits turning `text` into `after`, one per changed JSON string; `place(pointer)` maps a pointer in `after` to its place in `text`. */
function stringEdits(text, before, after, place = (p) => p) {
  const parsed = parseText(text);
  const at = pointerOffsets(parsed.body);
  const starts = lineStarts(text);
  return changedStrings(before, after).flatMap(([pointer, value]) => {
    const start = at.get(place(pointer));
    if (start === undefined) return [];
    const end = valueEnd(parsed.body, start);
    return [{ range: { start: positionAt(starts, start + parsed.shift), end: positionAt(starts, end + parsed.shift) }, newText: jsonSafe(JSON.stringify(value)) }];
  });
}

/**
 * The Move section action for `params` (an LSP codeAction request's) over `text`: [] unless the cursor is on a
 * top-level heading. `roots` are the workspace folders, `openText(uri)` an open doc's text (read in place of
 * the file's) and `canCreate` whether the client takes file creation.
 */
export function moveSectionActions(text, params, roots, openText, canCreate) {
  const only = params.context?.only;
  if (!canCreate || (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`)))) return [];
  const uri = params.textDocument.uri;
  let file = null;
  try {
    file = uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return [];
  }
  if (!file || !/\.json$/i.test(file) || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const blocks = blocksOf(doc);
  const starts = lineStarts(text);
  let offset = offsetAt(text, starts, params.range?.start);
  while (offset < text.length && (text[offset] === ' ' || text[offset] === '\t')) offset++;
  const offsets = pointerOffsets(body);
  const span = (i) => {
    const start = offsets.get(docPointer(doc, `/blocks/${i}`));
    return start === undefined ? null : [start + shift, valueEnd(body, start) + shift];
  };
  const at = blocks.findIndex((_, i) => span(i) && span(i)[0] <= offset && offset <= span(i)[1]);
  const found = at === -1 ? {} : locate(blocks, `/blocks/${at}`);
  if (found.from === undefined) return [];

  // The new doc's name: the heading's anchor, made safe for a file name, -2, -3 when taken.
  const dir = path.dirname(file);
  const base = slug(headingAnchors([blocks[at]])[0]?.[0] ?? '') || 'section';
  let name = `${base}.json`;
  // A name is taken when a file is there, one is open, or it is not a new file inside the folder (a dangling symlink).
  const taken = (n) => insideFolder(dir, n) === null || existsInside(dir, n) || openText(pathToFileURL(path.join(dir, n)).href) !== undefined;
  for (let n = 2; taken(name); n++) name = `${base}-${n}.json`;
  const toAbs = path.join(dir, name);

  const root = roots.find((r) => under(r, file)) ?? dir;
  let list;
  try {
    list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f)).filter((f) => f !== file);
  } catch {
    list = [];
  }
  if (list.length + 1 > MAX_RENAME_DOCS) return [];
  const others = [];
  for (const f of list) {
    const u = pathToFileURL(f).href;
    let t = openText(u);
    try {
      // Only a doc inside the root by real path (a symlink out is not read), at most MAX_DOC_BYTES.
      if (t === undefined) t = readInside(root, f, { encoding: 'utf8', max: MAX_DOC_BYTES });
    } catch {
      t = undefined;
    }
    const p = t === undefined || Buffer.byteLength(t, 'utf8') > MAX_DOC_BYTES ? null : parseText(t);
    // A .json file that is not a doc (package.json, a bad one) holds no link to rewrite.
    if (p && isRenderable(p.doc)) others.push({ file: f, uri: u, text: t, before: p.doc, doc: structuredClone(p.doc) });
  }

  const src = { file, doc: structuredClone(doc) };
  const tgt = { file: toAbs };
  moveBlocks([src, tgt, ...others], found, undefined, name);
  const title = toPlainText([blocks[at]]).trim() || name;
  const link = { type: 'paragraph', content: [{ type: 'link', href: hrefTo(dir, toAbs, './'), children: [{ type: 'text', value: title }] }] };
  blocksOf(src.doc).splice(found.from, 0, link);
  const changed = others.filter((d) => d.changed);
  if (![src, tgt, ...changed].every((d) => validate(d.doc).ok)) return [];
  if (changed.some((d) => lossyAt(d.text.replace(/^\uFEFF/, '')))) return [];

  // The doc keeps its layout: the section's text gives way to the link paragraph, laid out as format writes it,
  // and each link after it that changed is one string edit; a block after the section was `cut - 1` places further on.
  const lead = Array.isArray(doc) ? '' : '/blocks';
  const shape = structuredClone(doc);
  blocksOf(shape).splice(found.from, found.to - found.from, link);
  const gone = found.to - found.from - 1;
  const place = (p) => p.replace(new RegExp(`^${lead}/(\\d+)`), (whole, k) => (Number(k) > found.from ? `${lead}/${Number(k) + gone}` : whole));
  const [from, to] = [span(found.from), span(found.to - 1)];
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, from[0]).line]))[0];
  const cutEdit = { range: { start: positionAt(starts, from[0]), end: positionAt(starts, to[1]) }, newText: jsonSafe(JSON.stringify(link, null, 2)).replace(/\n/g, `\n${indent}`) };
  const newUri = pathToFileURL(toAbs).href;
  const documentChanges = [
    { kind: 'create', uri: newUri, options: { overwrite: false, ignoreIfExists: false } },
    { textDocument: { uri: newUri, version: null }, edits: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, newText: jsonText(tgt.doc) }] },
    { textDocument: { uri, version: null }, edits: [cutEdit, ...stringEdits(text, shape, src.doc, place)] },
    ...changed.map((d) => ({ textDocument: { uri: d.uri, version: null }, edits: stringEdits(d.text, d.before, d.doc) })),
  ];
  return [{ title: `Move section to new doc ${name}`, kind: KIND, edit: { documentChanges } }];
}
