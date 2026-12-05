// SPDX-License-Identifier: Apache-2.0
// Images in `portable-doc lsp`: hover on an image's, figure's or field-image's src shows the file's width and
// height, the alt text and the problems portable-doc images names for it (image-rows.js: no-alt, alt-filename,
// alt-long, no-size, unsafe-src); the quick fix Fill width and height sets both on an image that lacks either,
// from its file. Only a relative src naming a file under the doc's folder, under MAX_IMAGE_BYTES, is read, and
// only its header (image-file.js); a web address is shown as is and never fetched.

import fs from 'node:fs';
import path from 'node:path';
import { pointerOffsets } from './check-sarif.js';
import { isRelative, target } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { fileImageSize } from './image-file.js';
import { imageRows } from './image-rows.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { markdownText as md } from './markdown-text.js';
import { isRenderable } from './shared.js';

export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
export const FILL_SIZE = 'Fill width and height';
const KIND = 'quickfix.size';

/** Each image row of a doc's text with where its block and src value sit: { row, block, src: [from, to] }; [] for bad JSON. */
function placed(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return { rows: [] };
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return { rows: [] };
  const { body, shift, doc } = parsed;
  const at = pointerOffsets(body);
  const offset = (pointer) => at.get(docPointer(doc, pointer));
  const rows = [];
  for (const row of imageRows(Array.isArray(doc) ? doc : doc.blocks)) {
    const block = offset(row.path);
    const src = offset(`${row.path}/${row.type === 'field-image' ? 'value' : 'src'}`);
    if (block === undefined || src === undefined) continue;
    rows.push({ row, block: [block + shift, valueEnd(body, block) + shift], src: [src + shift, valueEnd(body, src) + shift] });
  }
  return { rows, at: (pointer) => offset(pointer), body, shift };
}

const inside = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && rel.split(path.sep)[0] !== '..' && !path.isAbsolute(rel);
};

/** The size of the file a src names from the doc at `file`: { width, height }, or { why } when it is not read. */
export function fileSize(file, src) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) return { why: 'not read: a web address is shown as is' };
  if (!isRelative(src)) return { why: 'not read: only a path relative to the doc is' };
  if (!file) return { why: 'not read: the doc is not saved in a folder' };
  try {
    const folder = fs.realpathSync(path.dirname(file));
    const there = path.resolve(folder, target(src));
    if (!inside(folder, there)) return { why: "not read: it is outside the doc's folder" };
    const real = fs.realpathSync(there);
    if (!inside(folder, real)) return { why: "not read: it is outside the doc's folder" };
    const stat = fs.statSync(real);
    if (!stat.isFile()) return { why: 'not read: not a file' };
    if (stat.size >= MAX_IMAGE_BYTES) return { why: 'not read: the file is 50 MB or more' };
    return fileImageSize(real) ?? { why: 'not read: not a PNG, JPEG, GIF or WebP file' };
  } catch {
    return { why: 'no such file' };
  }
}

/** The hover for `position` on an image's src in `text` (the doc at `file`): its file's size, alt and problems; else null. */
export function imageHover(text, position, file) {
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position);
  const hit = placed(text).rows.find((p) => offset >= p.src[0] && offset <= p.src[1]);
  if (!hit) return null;
  const { row } = hit;
  const size = fileSize(file, row.src);
  const set = row.width === null && row.height === null ? 'none' : `${md(row.width ?? '?')} x ${md(row.height ?? '?')}`;
  const lines = [
    `**${md(row.type)}** ${md(row.src)}`,
    `File size: ${size.why ?? `${size.width} x ${size.height}`}`,
    ...(row.type === 'image' ? [`Block sets: ${set}`] : []),
    `Alt: ${row.alt === '' ? '(none)' : md(row.alt)}`,
    `Problems: ${row.problems.length ? row.problems.join(', ') : 'none'}`,
  ];
  return { contents: { kind: 'markdown', value: lines.join('\n\n') }, range: { start: positionAt(starts, hit.src[0]), end: positionAt(starts, hit.src[1]) } };
}

/** Fill width and height for the image block a codeAction request (`params`) is in, when it lacks either and its local file is read. */
export function imageSizeFixes(text, params, file) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, params.range?.start);
  const { rows, at, body, shift } = placed(text);
  // The innermost image block holding the cursor: nested blocks come after the ones they sit in.
  const hit = rows.filter((p) => offset >= p.block[0] && offset <= p.block[1]).at(-1);
  if (!hit || hit.row.type !== 'image' || !hit.row.problems.includes('no-size')) return [];
  const size = fileSize(file, hit.row.src);
  if (size.why) return [];
  const range = (from, to) => ({ start: positionAt(starts, from), end: positionAt(starts, to) });
  const edits = [];
  let added = '';
  for (const key of ['width', 'height']) {
    const from = at(`${hit.row.path}/${key}`);
    if (from === undefined) added += `, "${key}": ${size[key]}`;
    else edits.push({ range: range(from + shift, valueEnd(body, from) + shift), newText: String(size[key]) });
  }
  if (added) edits.push({ range: range(hit.src[1], hit.src[1]), newText: added });
  return [{ title: FILL_SIZE, kind: KIND, isPreferred: true, edit: { changes: { [params.textDocument.uri]: edits } } }];
}
