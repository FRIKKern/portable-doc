// SPDX-License-Identifier: Apache-2.0
// "Move section to new doc" for `portable-doc lsp`: on a top-level heading, a refactor.move code action whose
// WorkspaceEdit creates <anchor>.json beside the doc (titled by the heading; <anchor>-2.json and on when that
// name is taken), moves the heading's section there with moveBlocks (commands/move-section.js), leaves a link
// paragraph to the new doc in its place, and rewrites every #link to a moved block, in the doc and in each doc
// under the workspace folder. At most MAX_MOVE_DOCS docs are read for links, each at most MAX_DOC_BYTES. The open
// doc is laid out as format writes it; every other doc gets one edit per link string, the rest left as it is.
// An action that cannot be made (too many docs, a doc that would not validate) comes back disabled, with its
// reason; an editor that cannot apply a create-file operation gets none.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { slug } from './anchors.js';
import { jsonFiles } from './check.js';
import { pointerOffsets } from './check-sarif.js';
import { readConfig } from './config.js';
import { lossyAt } from './json.js';
import { headingAnchors } from './merge-links.js';
import { moveBlocks } from './commands/move-section.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { locate } from './commands/section.js';
import { isRenderable, jsonText } from './shared.js';
import { textEdits } from './lsp-rename-file.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

export const MAX_MOVE_DOCS = 5000;
const KIND = 'refactor.move';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const inside = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** Every other doc under `root` as [{ file, uri, text, doc }], open text read in place of the file's; null when there are more than MAX_MOVE_DOCS. */
function workspaceDocs(root, skip, openText) {
  let list;
  try {
    list = root ? jsonFiles(root, readConfig(root)).map((f) => path.resolve(f)) : [];
  } catch {
    list = [];
  }
  if (list.length > MAX_MOVE_DOCS) return null;
  const out = [];
  for (const file of list) {
    if (file === skip) continue;
    const uri = pathToFileURL(file).href;
    let text = openText(uri);
    try {
      if (text === undefined && fs.statSync(file).size <= MAX_DOC_BYTES) text = fs.readFileSync(file, 'utf8');
    } catch {
      text = undefined;
    }
    if (text === undefined || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) continue;
    const parsed = parseText(text);
    // A .json file that is not a doc (package.json, a bad one) holds no link.
    if (parsed && isRenderable(parsed.doc)) out.push({ file, uri, text, doc: structuredClone(parsed.doc) });
  }
  return out;
}

/** The first of <base>.json, <base>-2.json, … in `folder` that is not a file and not one of `taken`. */
function freeName(folder, base, taken) {
  for (let n = 1; ; n++) {
    const file = path.join(folder, `${base}${n === 1 ? '' : `-${n}`}.json`);
    if (!taken.has(file) && !fs.existsSync(file)) return file;
  }
}

/**
 * The Move section action for `params` (an LSP codeAction request's) over `text`, the doc at `file`: one action
 * when params.range starts on a top-level heading and params.context.only asks for refactor.move, else none.
 * `roots` are the workspace folders, `openText(uri)` an open doc's text, `canCreate` whether the editor applies a
 * create-file operation.
 */
export function moveSectionActions(text, params, file, { roots = [], openText = () => undefined, canCreate = false } = {}) {
  if (params.context?.only && !params.context.only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  // An editor that cannot create a file from an edit is offered nothing.
  const parsed = file && canCreate ? parseText(text) : null;
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body) || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const blocks = blocksOf(parsed.doc);
  const offsets = pointerOffsets(parsed.body);
  const base = Array.isArray(parsed.doc) ? '' : '/blocks';
  const at = offsetAt(text, lineStarts(text), params.range?.start) - parsed.shift;
  const index = blocks.findIndex((_, i) => {
    const start = offsets.get(`${base}/${i}`);
    return start !== undefined && at >= start && at <= valueEnd(parsed.body, start);
  });
  if (index === -1) return [];
  const found = locate(blocks, `/blocks/${index}`);
  if (found.from === undefined) return [];
  const heading = blocks[index];
  const anchor = headingAnchors(blocks).find(([, b]) => b === heading)?.[0] ?? 'section';
  const words = toPlainText([heading]).trim();
  const title = 'Move section to new doc';
  const disabled = (reason) => [{ title, kind: KIND, disabled: { reason } }];

  const root = roots.find((r) => inside(r, file));
  const others = workspaceDocs(root, file, openText);
  if (others === null) return disabled(`more than ${MAX_MOVE_DOCS} .json files under the workspace`);
  const dest = freeName(path.dirname(file), slug(anchor) || 'section', new Set(others.map((d) => d.file)));
  const name = path.basename(dest);
  const src = { file, doc: structuredClone(parsed.doc) };
  const tgt = { file: dest, doc: { ...(words ? { title: words } : {}), blocks: [] } };
  moveBlocks([src, tgt, ...others], src, tgt, found, 0, name);
  // The section's place keeps a way there: a paragraph linking the new doc.
  blocksOf(src.doc).splice(found.from, 0, { type: 'paragraph', content: [{ type: 'text', value: words || name, marks: [{ type: 'link', href: `./${encodeURI(name)}` }] }] });
  for (const d of [src, tgt, ...others.filter((o) => o.changed)]) {
    const result = validate(d.doc);
    if (!result.ok) return disabled(`${path.basename(d.file)} would not validate after the move: ${result.errors[0].message}`);
  }

  const uriOf = (f) => pathToFileURL(f).href;
  const whole = (t) => ({ start: { line: 0, character: 0 }, end: positionAt(lineStarts(t), t.length) });
  const documentChanges = [
    { kind: 'create', uri: uriOf(dest) },
    { textDocument: { uri: uriOf(dest), version: null }, edits: [{ range: whole(''), newText: jsonText(tgt.doc) }] },
    { textDocument: { uri: params.textDocument.uri, version: null }, edits: [{ range: whole(text), newText: jsonText(src.doc) }] },
  ];
  for (const d of others.filter((o) => o.changed)) {
    const edits = textEdits(d.text, d.doc);
    if (edits.length) documentChanges.push({ textDocument: { uri: d.uri, version: null }, edits });
  }
  return [{ title: `${title} ${name}`, kind: KIND, edit: { documentChanges } }];
}
