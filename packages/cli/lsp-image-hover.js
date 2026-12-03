// SPDX-License-Identifier: Apache-2.0
// Images in `portable-doc lsp`. Hover on an image's, figure's or field-image's src shows the file's width and
// height, the alt text and the problems portable-doc images names for it (image-rows.js, the MCP tool's rows).
// On an image block that sets no width and no height, Fill width and height is a quick fix that sets both from
// the file. Only a relative path under the doc's folder is read, a file under MAX_IMAGE_BYTES, and only its
// header (image-file.js); a web address is shown as it is and never fetched.

import fs from 'node:fs';
import path from 'node:path';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isRelative, target } from './commands/links.js';
import { fileImageSize } from './image-file.js';
import { imageRows } from './image-rows.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const FILL = 'Fill width and height';
const md = (s) => s.replace(/[\\`*_{}[\]()#+!|<>]/g, '\\$&');
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const inside = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** The size of the file `src` names from the doc at `file`: { width, height, type }, else { why } it was not read. */
export function srcSize(file, src) {
  if (/^data:/i.test(src)) return { why: 'a data: address, not read' };
  if (/^[a-z][a-z0-9+.-]*:|^[/\\]{2}/i.test(src)) return { why: 'a web address, not fetched' };
  if (!isRelative(src)) return { why: 'not a relative path, not read' };
  if (!file) return { why: 'the doc is not saved, so the file is not read' };
  const folder = path.dirname(file);
  const there = path.resolve(folder, target(src));
  try {
    // A link out of the folder is followed, so its real place is checked too.
    if (!inside(folder, there) || !inside(fs.realpathSync(folder), fs.realpathSync(there))) return { why: "outside the doc's folder, not read" };
    const stat = fs.statSync(there);
    if (!stat.isFile()) return { why: 'not a file' };
    if (stat.size >= MAX_IMAGE_BYTES) return { why: 'over 50 MB, not read' };
    return fileImageSize(there) ?? { why: 'not a PNG, JPEG, GIF or WebP file' };
  } catch {
    return { why: 'no such file' };
  }
}

/** Each image in `text` with the places of its src and block: { row, pointer, src: [start, end], block: [start, end], offsets, starts }. */
function located(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const offsets = pointerOffsets(body);
  const span = (pointer) => {
    const at = offsets.get(pointer);
    return at === undefined ? null : [at + shift, valueEnd(body, at) + shift];
  };
  const out = [];
  for (const row of imageRows(blocksOf(doc))) {
    const pointer = docPointer(doc, row.path);
    const keys = row.type === 'field-image' ? ['/value/url', '/value/src', '/value'] : ['/src'];
    const src = keys.map((k) => span(pointer + k)).find(Boolean);
    const block = span(pointer);
    if (src && block) out.push({ row, pointer, src, block, offsets });
  }
  return out;
}

/** The hover for an image src at `position` in `text` (the doc at `file`, null when unsaved), else null. */
export function imageHover(text, position, file) {
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position);
  const hit = located(text).find((l) => offset >= l.src[0] && offset <= l.src[1]);
  if (!hit) return null;
  const { row } = hit;
  const size = srcSize(file, row.src);
  const set = row.type !== 'image' ? null : row.width === null && row.height === null ? '(none)' : `${row.width ?? '?'} x ${row.height ?? '?'}`;
  const value = [
    `**${row.type}** ${md(row.src)}`,
    '',
    `- file: ${size.why ? md(size.why) : `${size.width} x ${size.height} (${size.type})`}`,
    ...(set === null ? [] : [`- block sets: ${md(set)}`]),
    `- alt: ${row.alt.trim() === '' ? '(none)' : md(row.alt)}`,
    `- problems: ${row.problems.length ? row.problems.map((p) => `\`${p}\``).join(', ') : 'none'}`,
  ].join('\n');
  return { contents: { kind: 'markdown', value }, range: { start: positionAt(starts, hit.src[0]), end: positionAt(starts, hit.src[1]) } };
}

/** Fill width and height for `params` (an LSP codeAction request's) over `text` of `file`: on an image block that sets neither, with a local file read. */
export function imageSizeActions(text, params, file) {
  const only = params.context?.only;
  if (only && !only.some((k) => k === 'quickfix' || 'quickfix'.startsWith(`${k}.`))) return [];
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, params.range?.start);
  // The innermost image block under the cursor: a figure's image sits inside the figure.
  const hit = located(text)
    .filter((l) => offset >= l.block[0] && offset <= l.block[1])
    .at(-1);
  if (!hit || hit.row.type !== 'image' || !hit.row.problems.includes('no-size')) return [];
  if (hit.offsets.has(`${hit.pointer}/width`) || hit.offsets.has(`${hit.pointer}/height`)) return [];
  const size = srcSize(file, hit.row.src);
  if (size.why) return [];
  const at = positionAt(starts, hit.src[1]);
  const edit = { changes: { [params.textDocument.uri]: [{ range: { start: at, end: at }, newText: `, "width": ${size.width}, "height": ${size.height}` }] } };
  return [{ title: FILL, kind: 'quickfix', edit }];
}
