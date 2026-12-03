// SPDX-License-Identifier: Apache-2.0
// Images in `portable-doc lsp`: hover on an image's, figure's or field-image's src shows the file's width and
// height, the alt text and the problems portable-doc images lists for it; "Fill width and height" sets both on an
// image block that sets neither, from its file. Only a relative path under the doc's folder is read, only a file
// under 50 MB and only its header (image-file.js); a web address is shown as is and never fetched.

import fs from 'node:fs';
import path from 'node:path';
import { imageRows } from '../mcp/images.js';
import { pointerOffsets } from './check-sarif.js';
import { isRelative, target } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { fileImageSize } from './image-file.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

export const FILL = 'Fill width and height';
const MAX_FILE = 50 * 1024 * 1024;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const md = (s) => s.replace(/[\\`*_{}[\]()#+!|<>]/g, '\\$&');
const inside = (dir, there) => {
  const rel = path.relative(dir, there);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** The size of the file a relative `src` names from the doc at `file`: { width, height, type }, or { why } it was not read. */
export function localSize(file, src) {
  if (!file) return { why: 'the doc is not saved' };
  try {
    const dir = path.dirname(path.resolve(file));
    const there = path.resolve(dir, target(src));
    // Under the doc's folder, also once links are followed.
    if (!inside(dir, there) || !inside(fs.realpathSync(dir), fs.realpathSync(there))) return { why: "outside the doc's folder" };
    const stat = fs.statSync(there);
    if (!stat.isFile()) return { why: 'not a file' };
    if (stat.size > MAX_FILE) return { why: 'over 50 MB' };
    return fileImageSize(there) ?? { why: 'not a PNG, JPEG, GIF or WebP header' };
  } catch (error) {
    return { why: error?.code === 'ENOENT' ? 'no such file' : 'cannot be read' };
  }
}

/** Each image row of `text` with where its src value sits: { row, pointer, start, end, blockStart }; [] for bad JSON or not a doc. */
function located(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return { list: [] };
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return { list: [] };
  const { body, shift, doc } = parsed;
  const offsets = pointerOffsets(body);
  const list = [];
  for (const row of imageRows(Array.isArray(doc) ? doc : doc.blocks)) {
    const block = docPointer(doc, row.path);
    let pointer = `${block}/${row.type === 'field-image' ? 'value' : 'src'}`;
    const value = row.type === 'field-image' ? valueOf(doc, pointer) : undefined;
    if (isMap(value)) pointer += typeof value.url === 'string' ? '/url' : '/src';
    if (!offsets.has(pointer) || !offsets.has(block)) continue;
    const start = offsets.get(pointer) + shift;
    list.push({ row, block: valueOf(doc, block), start, end: valueEnd(body, offsets.get(pointer)) + shift, blockStart: offsets.get(block) + shift, blockEnd: valueEnd(body, offsets.get(block)) + shift });
  }
  return { list, starts: lineStarts(text) };
}

function valueOf(doc, pointer) {
  let node = doc;
  for (const step of pointer.split('/').slice(1)) node = isMap(node) || Array.isArray(node) ? node[step.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined;
  return node;
}

/** What hover says of the file a src names. */
function fileWords(file, src) {
  if (/^https?:/i.test(src.trim())) return 'a web address, shown as is and not fetched';
  if (/^data:/i.test(src.trim())) return 'inline data, not read';
  if (!isRelative(src)) return 'not a path under the doc, not read';
  const s = localSize(file, src);
  return s.why ? `not read: ${s.why}` : `${s.width} x ${s.height} ${s.type.toUpperCase()}`;
}

/** The hover for an image src at `position` in `text` (the doc at `file`, null when unsaved), else null. */
export function imageHover(text, position, file) {
  const { list, starts } = located(text);
  if (!list.length) return null;
  const offset = offsetAt(text, starts, position);
  const hit = list.find((l) => offset >= l.start && offset <= l.end);
  if (!hit) return null;
  const { row } = hit;
  const set = row.width === null && row.height === null ? 'none' : `${row.width ?? '?'} x ${row.height ?? '?'}`;
  const value = [
    `**${row.type}** ${md(row.src)}`,
    `File: ${md(fileWords(file, row.src))}`,
    ...(row.type === 'image' ? [`Width and height set: ${set}`] : []),
    `Alt: ${row.alt.trim() === '' ? '(none)' : md(row.alt)}`,
    `Problems: ${row.problems.length ? row.problems.join(', ') : 'none'}`,
  ].join('\n\n');
  return { contents: { kind: 'markdown', value }, range: { start: positionAt(starts, hit.start), end: positionAt(starts, hit.end) } };
}

/**
 * "Fill width and height" for each image block on the lines of params.range (an LSP codeAction request's) that sets
 * neither and whose src is a local file read as `localSize` reads it; the two keys go in after the block's brace.
 */
export function imageSizeActions(text, params, file) {
  if (params.context?.only && !params.context.only.some((k) => k === 'quickfix')) return [];
  const { list, starts } = located(text);
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  const uri = params.textDocument.uri;
  const out = [];
  for (const l of list) {
    const lines = [positionAt(starts, l.blockStart).line, positionAt(starts, l.blockEnd).line];
    if (l.row.type !== 'image' || lines[1] < first || lines[0] > last || text[l.blockStart] !== '{') continue;
    if (Object.hasOwn(l.block, 'width') || Object.hasOwn(l.block, 'height') || !isRelative(l.row.src)) continue;
    const s = localSize(file, l.row.src);
    if (s.why) continue;
    const at = positionAt(starts, l.blockStart + 1);
    out.push({ title: FILL, kind: 'quickfix', edit: { changes: { [uri]: [{ range: { start: at, end: at }, newText: ` "width": ${s.width}, "height": ${s.height},` }] } } });
  }
  return out;
}
