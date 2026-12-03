// SPDX-License-Identifier: Apache-2.0
// Move section to new doc, for `portable-doc lsp`: on a top-level heading, a refactor.move code action whose
// WorkspaceEdit makes <anchor>.json beside the doc with the heading's section (titled by the heading), leaves a
// paragraph linking the new doc in its place and rewrites every #link to a moved block, in the doc and in each doc
// under the workspace folder, with moveSection (commands/move-section.js), the move portable-doc move-section makes.
// A name already on disk or open gets -2, -3. It is offered to a client that can create files, when asked (an
// automatic request, on each cursor move, gets none). At most MAX_MOVE_DOCS docs are read, each at most MAX_DOC_BYTES.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { jsonFiles } from './check.js';
import { pointerOffsets } from './check-sarif.js';
import { readConfig } from './config.js';
import { lossyAt } from './json.js';
import { headingAnchors } from './merge-links.js';
import { moveSection } from './commands/move-section.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { locate } from './commands/section.js';
import { isRenderable, jsonText } from './shared.js';
import { textEdits } from './lsp-rename-file.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

export const MAX_MOVE_DOCS = 5000;
const KIND = 'refactor.move';
const TITLE = 'Move section to new doc';
const AUTOMATIC = 2;
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const fileOf = (uri) => {
  try {
    return typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** Whether a client's capabilities let it apply an edit that creates a file. */
export const canCreate = (capabilities) => {
  const w = capabilities?.workspace?.workspaceEdit;
  return w?.documentChanges === true && Array.isArray(w.resourceOperations) && w.resourceOperations.includes('create');
};

/** The index of the top-level block whose value holds `offset` in `body`, else -1. */
function blockAt(body, doc, offset) {
  const at = pointerOffsets(body);
  const base = Array.isArray(doc) ? '' : '/blocks';
  let hit = -1;
  for (let i = 0; i < blocksOf(doc).length; i++) {
    const start = at.get(`${base}/${i}`);
    if (start === undefined || start > offset) break;
    hit = i;
  }
  return hit >= 0 && offset < valueEnd(body, at.get(`${base}/${hit}`)) ? hit : -1;
}

/** Every other doc under the workspace folder that holds `file` (else its folder): [{ uri, text, file, doc }], or { refused }. */
function otherDocs(file, skip, roots, openText) {
  const root = roots.find((r) => under(r, file)) ?? path.dirname(file);
  let list;
  try {
    list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f));
  } catch {
    list = [];
  }
  if (list.length > MAX_MOVE_DOCS) return { refused: `${list.length} .json files under the workspace, more than ${MAX_MOVE_DOCS}` };
  const docs = [];
  for (const f of list) {
    if (f === file || f === skip) continue;
    const uri = pathToFileURL(f).href;
    let text = openText(uri);
    try {
      if (text === undefined && fs.statSync(f).size <= MAX_DOC_BYTES) text = fs.readFileSync(f, 'utf8');
    } catch {
      text = undefined;
    }
    if (text === undefined || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) continue;
    const parsed = parseText(text);
    // A .json file that is not a doc (package.json, a bad one) holds no link to rewrite.
    if (parsed && isRenderable(parsed.doc)) docs.push({ uri, text, file: f, doc: parsed.doc });
  }
  return { docs };
}

/**
 * The Move section to new doc action for the top-level heading at params.range.start, or none. `roots` are the
 * workspace folders, `openText(uri)` an open doc's text (read in place of its file), `create` whether the client can
 * create files. A move a doc would not validate after, or a workspace over the limit, gets the action disabled with why.
 */
export function moveSectionActions(text, params, { roots = [], openText = () => undefined, create = false } = {}) {
  const only = params.context?.only;
  if (!create || params.context?.triggerKind === AUTOMATIC || (only && !only.some((k) => k === KIND || KIND.startsWith(`${k}.`)))) return [];
  const uri = params.textDocument?.uri;
  const file = fileOf(uri);
  if (!file || !/\.json$/i.test(file) || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const blocks = blocksOf(doc);
  const i = blockAt(body, doc, offsetAt(text, starts, params.range?.start) - shift);
  if (i < 0 || locate(blocks, `/blocks/${i}`).from !== i) return [];

  // The new doc's name: the heading's anchor, kept to what a file name and a relative link carry, with -2, -3 when taken.
  const anchor = headingAnchors(blocks).find(([, b]) => b === blocks[i])?.[0] ?? '';
  const name = anchor.replace(/[\\/:*?"<>|#%\s\x00-\x1f]/g, '-').replace(/^\.+$/, '') || 'section';
  const taken = (f) => f === file || fs.existsSync(f) || openText(pathToFileURL(f).href) !== undefined;
  let toFile = path.join(path.dirname(file), `${name}.json`);
  for (let n = 2; taken(toFile); n++) toFile = path.join(path.dirname(file), `${name}-${n}.json`);

  const disabled = (reason) => [{ title: TITLE, kind: KIND, disabled: { reason } }];
  const others = otherDocs(file, toFile, roots, openText);
  if (others.refused) return disabled(`${others.refused}; the section was not moved`);
  // moveSection works in place, so it gets copies; the texts stay as they are for the edits.
  const work = [{ file, doc: structuredClone(doc), existed: true }, ...others.docs.map((d) => ({ file: d.file, doc: structuredClone(d.doc), existed: true, source: d }))];
  const moved = moveSection(work, `/blocks/${i}`, toFile);
  if (moved.missing) return [];
  const words = toPlainText([blocks[i]]).trim() || path.basename(toFile, '.json');
  blocksOf(moved.src.doc).splice(moved.found.from, 0, { type: 'paragraph', content: [{ type: 'text', value: words, marks: [{ type: 'link', href: `./${path.basename(toFile)}` }] }] });
  for (const d of work.filter((w) => w.changed)) {
    const result = validate(d.doc);
    if (!result.ok) return disabled(`after the move ${path.basename(d.file)} would not validate: ${result.errors[0].code} at ${result.errors[0].path}`);
  }

  const newUri = pathToFileURL(toFile).href;
  const start = { line: 0, character: 0 };
  const documentChanges = [
    { kind: 'create', uri: newUri },
    { textDocument: { uri: newUri, version: null }, edits: [{ range: { start, end: start }, newText: jsonText(moved.tgt.doc) }] },
    { textDocument: { uri, version: null }, edits: [{ range: { start: positionAt(starts, shift), end: positionAt(starts, text.length) }, newText: jsonText(moved.src.doc) }] },
  ];
  for (const w of work) {
    const edits = w.source && w.changed ? textEdits(w.source.text, w.doc) : [];
    if (edits.length) documentChanges.push({ textDocument: { uri: w.source.uri, version: null }, edits });
  }
  return [{ title: TITLE, kind: KIND, edit: { documentChanges } }];
}
