// SPDX-License-Identifier: Apache-2.0
// Images in `portable-doc lsp`: hover on an image's, figure's or field-image's src shows the file's width and
// height, the alt text and the problems `portable-doc images` lists for it (its rows, imageRows); the
// quickfix "Fill width and height" sets both on an image block from its local file. Work limit: a relative
// src is read only when its file is under the doc's folder and under MAX_IMAGE_BYTES, and only its header
// (fileImageSize); a web address is shown as it is and never fetched; no image work on a doc over MAX_DOC_BYTES.

import fs from 'node:fs';
import path from 'node:path';
import { pointerOffsets } from './check-sarif.js';
import { isRelative, target } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { fileImageSize } from './image-file.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { imageRows } from '../mcp/images.js';

export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

const md = (s) => s.replace(/[\\`*_{}[\]()#+!|<>]/g, '\\$&');
const code = (s) => `\`${s.replace(/`/g, "'")}\``;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The size of a local src's file from the doc at `file`: { width, height }, else { why } saying why it was not read. */
export function srcSize(file, src) {
  if (/^https?:/i.test(src)) return { why: 'a web address, not fetched' };
  if (!isRelative(src)) return { why: 'not a relative path, not read' };
  if (!file) return { why: 'the doc has no file, so the path is not read' };
  try {
    const folder = fs.realpathSync(path.dirname(file));
    const there = fs.realpathSync(path.resolve(path.dirname(file), target(src)));
    const rel = path.relative(folder, there);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return { why: "outside the doc's folder, not read" };
    const stat = fs.statSync(there);
    if (!stat.isFile()) return { why: 'not a file' };
    if (stat.size >= MAX_IMAGE_BYTES) return { why: 'the file is 50 MB or more, not read' };
    const s = fileImageSize(there);
    return s ? { width: s.width, height: s.height, type: s.type } : { why: 'not a PNG, JPEG, GIF or WebP header' };
  } catch {
    return { why: 'no such file' };
  }
}

/** Each image row of `text` with where its src string sits: { row, from, to, block }, offsets in text; [] for bad JSON or a big doc. */
function placed(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  const blocks = Array.isArray(parsed?.doc) ? parsed.doc : isMap(parsed?.doc) && Array.isArray(parsed.doc.blocks) ? parsed.doc.blocks : null;
  if (!blocks) return [];
  const at = pointerOffsets(parsed.body);
  const out = [];
  for (const row of imageRows(blocks)) {
    const p = docPointer(parsed.doc, row.path);
    // The string the row's src came from: a block's src, else a field-image's value (its url or src, or the text itself).
    const key = [`${p}/src`, `${p}/value/url`, `${p}/value/src`, `${p}/value`].find((k) => parsed.body[at.get(k)] === '"');
    if (key === undefined) continue;
    const from = at.get(key);
    out.push({ row, p, at, shift: parsed.shift, body: parsed.body, from: from + parsed.shift, to: valueEnd(parsed.body, from) + parsed.shift });
  }
  return out;
}

/** The hover for an image src at `position` in `text` (the doc at `file`, null when unsaved), else null. */
export function imageHover(text, position, file) {
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position);
  const hit = placed(text).find((x) => offset >= x.from && offset <= x.to);
  if (!hit) return null;
  const { row } = hit;
  const s = srcSize(file, row.src);
  const src = row.src.startsWith('data:') ? `${row.src.slice(0, 40)}…` : row.src;
  const lines = [
    `**${row.type}** ${code(src)}`,
    s.why ? `size: ${s.why}` : `size: ${s.width} x ${s.height} (${s.type}, from the file)`,
    `alt: ${row.alt === '' ? '(none)' : md(row.alt)}`,
    `problems: ${row.problems.length ? row.problems.map(code).join(', ') : 'none'}`,
  ];
  return { contents: { kind: 'markdown', value: lines.join('\n\n') }, range: { start: positionAt(starts, hit.from), end: positionAt(starts, hit.to) } };
}

/**
 * The "Fill width and height" quickfix for each image block on the lines of params.range (an LSP codeAction
 * request's) that lacks width or height and whose src is a local file read as srcSize reads it.
 */
export function imageSizeFixes(text, params, file) {
  if (params.context?.only && !params.context.only.some((k) => k === 'quickfix')) return [];
  const uri = params.textDocument.uri;
  const starts = lineStarts(text);
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  const actions = [];
  for (const x of placed(text)) {
    if (!x.row.problems.includes('no-size')) continue;
    const blockAt = x.at.get(x.p);
    const lines = [positionAt(starts, blockAt + x.shift).line, positionAt(starts, valueEnd(x.body, blockAt) + x.shift).line];
    if (lines[1] < first || lines[0] > last) continue;
    const s = srcSize(file, x.row.src);
    if (s.why) continue;
    const edits = [];
    let added = '';
    for (const [key, value] of [['width', s.width], ['height', s.height]]) {
      const at = x.at.get(`${x.p}/${key}`);
      if (at === undefined) added += `, "${key}": ${value}`;
      else edits.push({ range: { start: positionAt(starts, at + x.shift), end: positionAt(starts, valueEnd(x.body, at) + x.shift) }, newText: String(value) });
    }
    if (added) edits.push({ range: { start: positionAt(starts, x.to), end: positionAt(starts, x.to) }, newText: added });
    // An image-size warning on the block, when the editor sends one, is the one this fixes.
    const diagnostics = (params.context?.diagnostics ?? []).filter((d) => (d.code === 'image-size' || d.code === 'no-size') && d.range?.start?.line >= lines[0] && d.range?.start?.line <= lines[1]);
    actions.push({ title: 'Fill width and height', kind: 'quickfix', diagnostics, edit: { changes: { [uri]: edits } } });
  }
  return actions;
}
