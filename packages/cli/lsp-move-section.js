// SPDX-License-Identifier: Apache-2.0
// "Move section to new doc" for `portable-doc lsp`: a refactor code action on a top-level heading whose WorkspaceEdit
// makes <anchor>.json beside the doc (the next free name, -2, -3, when that is taken), titled by the heading, holding
// the section; leaves a paragraph linking the new doc where the section was; and rewrites every #link to a moved block,
// in the doc and in the docs under the workspace folder, with moveSection (commands/move-section.js), the move
// portable-doc move-section makes. At most MAX_MOVE_DOCS docs are read, each at most MAX_DOC_BYTES. With a client that
// resolves code actions, the edit is made only when the action is picked.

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

/** What the client can take: { create } a WorkspaceEdit that makes a file, { resolve } an action's edit filled in later. */
export const moveCapabilities = (caps) => ({
  create: caps?.workspace?.workspaceEdit?.documentChanges === true && (caps.workspace.workspaceEdit.resourceOperations ?? []).includes('create'),
  resolve: (caps?.textDocument?.codeAction?.resolveSupport?.properties ?? []).includes('edit'),
});

/** The top-level heading at `position` in `text`: { parsed, blocks, found } (its section's blocks from..to-1), else null. */
function headingAt(text, position) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return null;
  const blocks = blocksOf(parsed.doc);
  const at = pointerOffsets(parsed.body);
  const offset = offsetAt(text, lineStarts(text), position) - parsed.shift;
  const base = Array.isArray(parsed.doc) ? '' : '/blocks';
  const i = blocks.findIndex((_, k) => at.has(`${base}/${k}`) && offset >= at.get(`${base}/${k}`) && offset <= valueEnd(parsed.body, at.get(`${base}/${k}`)));
  if (i === -1) return null;
  const found = locate(blocks, `/blocks/${i}`);
  return found.from === i ? { parsed, blocks, found } : null;
}

/** The action for params (a codeAction request's) on a heading, else none; its edit is filled in now unless caps.resolve. */
export function moveSectionActions(text, params, caps, roots, openText) {
  if (!caps.create || (params.context?.only && !params.context.only.some((k) => KIND === k || KIND.startsWith(`${k}.`)))) return [];
  if (!fileOf(params.textDocument?.uri) || !headingAt(text, params.range?.start)) return [];
  const action = { title: TITLE, kind: KIND, data: { moveSection: { uri: params.textDocument.uri, position: params.range.start } } };
  return [caps.resolve ? action : resolveMoveSection(action, roots, openText)];
}

/** A Move section action with its edit, or with `disabled` naming why there is none; any other action as it is. */
export function resolveMoveSection(action, roots, openText) {
  const { uri, position } = action?.data?.moveSection ?? {};
  const file = fileOf(uri);
  const text = file && openText(uri);
  const spot = typeof text === 'string' ? headingAt(text, position) : null;
  if (!spot) return action;
  const no = (reason) => ({ ...action, disabled: { reason } });
  const { parsed, blocks, found } = spot;
  const heading = blocks[found.from];
  const anchor = (headingAnchors(blocks).find(([, b]) => b === heading)?.[0] ?? '').replace(/[\\/:*?"<>|]/g, '-') || 'section';
  const root = roots.find((r) => under(r, file));
  let list = [];
  try {
    if (root) list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f)).filter((f) => f !== file);
  } catch {
    list = [];
  }
  if (list.length + 1 > MAX_MOVE_DOCS) return no(`${list.length + 1} .json files under the workspace, more than ${MAX_MOVE_DOCS}`);
  // The next free name beside the doc: on disk, open in the editor, or under the workspace.
  const taken = (f) => fs.existsSync(f) || list.includes(f) || openText(pathToFileURL(f).href) !== undefined;
  let name = `${anchor}.json`;
  for (let n = 2; taken(path.join(path.dirname(file), name)); n++) name = `${anchor}-${n}.json`;
  const newFile = path.join(path.dirname(file), name);

  const others = [];
  for (const f of list) {
    const u = pathToFileURL(f).href;
    let t = openText(u);
    try {
      if (t === undefined && fs.statSync(f).size <= MAX_DOC_BYTES) t = fs.readFileSync(f, 'utf8');
    } catch {
      t = undefined;
    }
    if (t === undefined || Buffer.byteLength(t, 'utf8') > MAX_DOC_BYTES) continue;
    const p = parseText(t);
    // A .json file that is not a doc (package.json, a bad one) holds no link to rewrite.
    if (p && isRenderable(p.doc)) others.push({ file: f, uri: u, text: t, doc: structuredClone(p.doc) });
  }
  const title = toPlainText([heading]).trim();
  const src = { file, doc: structuredClone(parsed.doc) };
  const tgt = { file: newFile, doc: { ...(title ? { title } : {}), blocks: [] } };
  moveSection([src, tgt, ...others], src, tgt, found, 0, name);
  blocksOf(src.doc).splice(found.from, 0, { type: 'paragraph', content: [{ type: 'text', value: title || name, marks: [{ type: 'link', href: `./${name}` }] }] });
  for (const d of [src, tgt]) if (!validate(d.doc).ok) return no(`after the move ${path.basename(d.file)} would not validate`);

  const newUri = pathToFileURL(newFile).href;
  const whole = { start: positionAt(lineStarts(text), parsed.shift), end: positionAt(lineStarts(text), text.length) };
  const changes = [
    { kind: 'create', uri: newUri, options: { overwrite: false, ignoreIfExists: false } },
    { textDocument: { uri: newUri, version: null }, edits: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, newText: jsonText(tgt.doc) }] },
    { textDocument: { uri, version: null }, edits: [{ range: whole, newText: jsonText(src.doc) }] },
  ];
  for (const d of others) {
    const edits = d.changed ? textEdits(d.text, d.doc) : [];
    if (edits.length) changes.push({ textDocument: { uri: d.uri, version: null }, edits });
  }
  return { ...action, edit: { documentChanges: changes } };
}
