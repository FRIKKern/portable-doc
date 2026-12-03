// SPDX-License-Identifier: Apache-2.0
// Images in `portable-doc lsp`: hover on an image, figure or field-image src shows the file's width and
// height, the alt text and the problems portable-doc images lists for it (the images tool's rows); an image
// that sets neither width nor height gets a Fill width and height quick fix from its file. Only a relative
// path to a file under the doc's folder, under MAX_FILE_BYTES, is read, and only its header; a web address
// is shown as it is and never fetched.

import fs from 'node:fs';
import path from 'node:path';
import { imageRows } from '../mcp/images.js';
import { pointerOffsets } from './check-sarif.js';
import { isRelative, target } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { fileImageSize } from './image-file.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
const md = (s) => s.replace(/[\\`*_{}[\]()#+!|<>]/g, '\\$&');

/** The size of the local image `src` names from the doc at `file`: { width, height, type }, else { why }. Nothing outside the doc's folder is read. */
export function localSize(src, file) {
  if (/^data:/i.test(src)) return { why: 'a data: image, not read here' };
  if (/^[a-z][a-z0-9+.-]*:|^[/\\]{2}/i.test(src)) return { why: 'a web address, not fetched' };
  if (!isRelative(src)) return { why: 'not a relative path, not read' };
  if (!file) return { why: 'the doc is not saved, so its folder is not known' };
  try {
    const dir = fs.realpathSync(path.dirname(file));
    const there = fs.realpathSync(path.resolve(path.dirname(file), target(src)));
    const rel = path.relative(dir, there);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return { why: 'outside the doc’s folder, not read' };
    const stat = fs.statSync(there);
    if (!stat.isFile()) return { why: 'not a file' };
    if (stat.size >= MAX_FILE_BYTES) return { why: 'over 50 MB, not read' };
    return fileImageSize(there) ?? { why: 'not a PNG, JPEG, GIF or WebP header' };
  } catch {
    return { why: 'no such file' };
  }
}

/** Each image row of `text` with the place of its src value, { list: [{ row, pointer, from, to }], offsets, shift, starts }; null for bad JSON or not a doc. */
function located(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const offsets = pointerOffsets(body);
  const list = [];
  for (const row of imageRows(Array.isArray(doc) ? doc : doc.blocks)) {
    const pointer = docPointer(doc, row.path);
    const at = [`${pointer}/src`, `${pointer}/value/url`, `${pointer}/value/src`, `${pointer}/value`].find((p) => offsets.has(p) && (row.type === 'field-image') === p.includes('/value'));
    if (at === undefined || body[offsets.get(at)] !== '"') continue;
    list.push({ row, pointer, from: offsets.get(at) + shift, to: valueEnd(body, offsets.get(at)) + shift });
  }
  return { list, offsets, shift, starts: lineStarts(text) };
}

/** The hover for an image src at `position` in `text` (the doc at `file`, null when unsaved), else null. */
export function imageHover(text, position, file) {
  const found = located(text);
  if (!found) return null;
  const offset = offsetAt(text, found.starts, position);
  const hit = found.list.find((l) => offset >= l.from && offset <= l.to);
  if (!hit) return null;
  const { row } = hit;
  const size = localSize(row.src, file);
  const lines = [
    `**${row.type}** ${row.src === '' ? '(no src)' : md(row.src)}`,
    size.why === undefined ? `file: ${size.width} x ${size.height} (${size.type})` : `file: ${size.why}`,
    `alt: ${row.alt.trim() === '' ? '(no alt)' : md(row.alt)}`,
    `problems: ${row.problems.length ? row.problems.join(', ') : 'none'}`,
  ];
  return { contents: { kind: 'markdown', value: lines.join('\n\n') }, range: { start: positionAt(found.starts, hit.from), end: positionAt(found.starts, hit.to) } };
}

/** The Fill width and height quick fixes for `params` (an LSP codeAction request's) over `text`: one per image on its lines that sets neither and whose local file is read. */
export function imageActions(text, params, file) {
  const wanted = !params.context?.only || params.context.only.some((k) => k === 'quickfix');
  const found = wanted && file ? located(text) : null;
  if (!found) return [];
  const uri = params.textDocument.uri;
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  const actions = [];
  for (const { row, pointer, to } of found.list) {
    if (row.type !== 'image' || found.offsets.has(`${pointer}/width`) || found.offsets.has(`${pointer}/height`)) continue;
    const start = found.offsets.get(pointer) + found.shift;
    const [top, bottom] = [positionAt(found.starts, start).line, positionAt(found.starts, valueEnd(text, start)).line];
    if (bottom < first || top > last) continue;
    const size = localSize(row.src, file);
    if (size.why !== undefined) continue;
    const at = positionAt(found.starts, to);
    const diagnostics = (params.context?.diagnostics ?? []).filter((d) => d.code === 'no-size' && d.range?.start?.line >= top && d.range?.start?.line <= bottom);
    actions.push({ title: 'Fill width and height', kind: 'quickfix', diagnostics, isPreferred: true, edit: { changes: { [uri]: [{ range: { start: at, end: at }, newText: `, "width": ${size.width}, "height": ${size.height}` }] } } });
  }
  return actions;
}
