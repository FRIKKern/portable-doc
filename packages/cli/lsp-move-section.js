// SPDX-License-Identifier: Apache-2.0
// "Move section to new doc" for `portable-doc lsp`: a refactor code action on a top-level heading whose
// WorkspaceEdit makes <anchor>.json beside the doc (<anchor>-2.json, -3 when that name is taken), titled by
// the heading, with the section in it; leaves a paragraph linking the new doc in the section's place; and
// rewrites each #link to a moved block, in the doc and in every doc under the workspace folder. The move is
// moveSection's (commands/move-section.js), the one portable-doc move-section makes. Only an editor that
// applies an edit making a file gets it. At most MAX_RENAME_DOCS docs are read, each at most MAX_DOC_BYTES;
// past that, or when a doc would not validate after the move, the action is offered disabled, saying why.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { slug } from './anchors.js';
import { isHeading } from './block-walk.js';
import { jsonFiles } from './check.js';
import { pointerOffsets } from './check-sarif.js';
import { readConfig } from './config.js';
import { moveSection } from './commands/move-section.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { headingAnchors } from './merge-links.js';
import { MAX_RENAME_DOCS, readDocs, textEdits, under } from './lsp-rename-file.js';
import { lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';
import { isRenderable, jsonSafe, jsonText } from './shared.js';

const KIND = 'refactor.move';
const TITLE = 'Move section to new doc';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** The first of <name>.json, <name>-2.json, <name>-3.json ... not in `folder` yet. */
function freeFile(folder, name) {
  for (let n = 1; ; n++) {
    const file = path.join(folder, `${name}${n === 1 ? '' : `-${n}`}.json`);
    if (!fs.existsSync(file)) return file;
  }
}

/**
 * The move-section action for `params` (an LSP codeAction request's) over `text`, the doc at `file`: one
 * action when params.range starts on a top-level heading and params.context.only asks for refactor.move, else
 * none. `roots` are the workspace folders, `openText(uri)` an open doc's text, `canCreate` whether the editor
 * applies an edit that makes a file.
 */
export function moveSectionActions(text, params, file, { roots = [], openText = () => undefined, canCreate = false } = {}) {
  if (!canCreate || (params.context?.only && !params.context.only.some((k) => KIND === k || KIND.startsWith(`${k}.`)))) return [];
  const parsed = file ? parseText(text) : null;
  if (!parsed || !isRenderable(parsed.doc) || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const { body, shift, doc } = parsed;
  const blocks = blocksOf(doc);
  const base = Array.isArray(doc) ? '' : '/blocks';
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const startOf = (i) => offsets.get(`${base}/${i}`) + shift;
  const endOf = (i) => valueEnd(body, offsets.get(`${base}/${i}`)) + shift;
  const lineOf = (offset) => positionAt(starts, offset).line;
  const line = params.range?.start?.line ?? 0;
  const index = blocks.findIndex((b, i) => isMap(b) && typeof b.type === 'string' && isHeading(b) && offsets.has(`${base}/${i}`) && lineOf(startOf(i)) <= line && line <= lineOf(endOf(i) - 1));
  if (index === -1) return [];
  const disabled = (reason) => [{ title: TITLE, kind: KIND, disabled: { reason } }];

  const heading = blocks[index];
  const toAbs = freeFile(path.dirname(file), slug(headingAnchors(blocks).find(([, b]) => b === heading)?.[0] ?? '') || 'section');
  const root = roots.find((r) => under(r, file));
  let list = [];
  try {
    if (root) list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f));
  } catch {
    list = []; // a workspace that cannot be read gives the open doc's own links only
  }
  if (list.length > MAX_RENAME_DOCS) return disabled(`${list.length} .json files under the workspace, more than ${MAX_RENAME_DOCS}`);
  const others = readDocs(list.filter((f) => f !== file), openText);
  // moveSection works in place, so it gets copies; each keeps the doc it was read from.
  const work = [{ file, doc: structuredClone(doc) }, ...others.map((d) => ({ file: d.file, doc: structuredClone(d.doc), source: d }))];
  const moved = moveSection(work, { from: path.basename(file), key: `/blocks/${index}`, to: path.basename(toAbs), fromAbs: file, toAbs, fresh: true });
  if (moved.refused) return [];

  // The doc as it was with only its links outside the section rewritten, so each such edit is one string;
  // the section itself is then replaced, as one edit, by a paragraph that links the new doc.
  const count = moved.cut.length;
  const left = blocksOf(work[0].doc);
  const kept = [...left.slice(0, index), ...blocks.slice(index, index + count), ...left.slice(index)];
  const relinked = Array.isArray(doc) ? kept : { ...work[0].doc, blocks: kept };
  const words = toPlainText([heading]).trim() || path.basename(toAbs);
  const link = { type: 'paragraph', content: [{ type: 'text', value: words, marks: [{ type: 'link', href: `./${path.basename(toAbs)}` }] }] };
  left.splice(index, 0, link);
  for (const d of work.filter((w) => w.changed)) {
    const result = validate(d.doc);
    if (!result.ok) return disabled(`${path.basename(d.file)} would not validate after the move: ${result.errors[0].message}`);
  }

  const range = (from, to) => ({ start: positionAt(starts, from), end: positionAt(starts, to) });
  const indent = /^[ \t]*/.exec(text.slice(starts[lineOf(startOf(index))]))[0];
  const laidOut = jsonSafe(JSON.stringify(link, null, 2)).replace(/\n/g, `\n${indent}`);
  const newUri = pathToFileURL(toAbs).href;
  const textEdit = (uri, edits) => ({ textDocument: { uri, version: null }, edits });
  const documentChanges = [
    { kind: 'create', uri: newUri, options: { overwrite: false, ignoreIfExists: false } },
    textEdit(newUri, [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, newText: jsonText(work[1].doc) }]),
    textEdit(params.textDocument.uri, [...textEdits(text, relinked), { range: range(startOf(index), endOf(index + count - 1)), newText: laidOut }]),
  ];
  for (const w of work.slice(2)) {
    const edits = w.changed ? textEdits(w.source.text, w.doc) : [];
    if (edits.length) documentChanges.push(textEdit(w.source.uri, edits));
  }
  return [{ title: TITLE, kind: KIND, edit: { documentChanges } }];
}
