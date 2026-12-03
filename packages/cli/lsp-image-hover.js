// SPDX-License-Identifier: Apache-2.0
// Images in `portable-doc lsp`: hover on an image's, figure's or field-image's src shows the file's width and
// height, the alt text and its problems as the MCP images tool names them (image-problems.js); an image
// that sets no width or height gets the quick fix "Fill width and height", set from the file. The rows are
// images' own (commands/images.js). Work limit: only a relative src under the doc's folder is read, only a file
// under MAX_IMAGE_BYTES, and only its header (fileImageSize); a web address is shown as is and never fetched.

import fs from 'node:fs';
import path from 'node:path';
import { pointerOffsets } from './check-sarif.js';
import { images } from './commands/images.js';
import { isRelative, target } from './commands/links.js';
import { fileImageSize } from './image-file.js';
import { lossyAt } from './json.js';
import { imageProblems } from './image-problems.js';
import { MAX_ALT } from './lint-core.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

/** The largest image file whose header is read. */
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const md = (s) => s.replace(/[\\`*_{}[\]()#+!|<>]/g, '\\$&');
const isWeb = (src) => /^https?:/i.test(src);

/** The file a relative `src` names under the folder of `file`, when it is there and small enough; else null. */
function localFile(file, src) {
  if (!file || !isRelative(src)) return null;
  try {
    const dir = fs.realpathSync(path.dirname(file));
    const there = fs.realpathSync(path.resolve(path.dirname(file), target(src)));
    const rel = path.relative(dir, there);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
    const stat = fs.statSync(there);
    return stat.isFile() && stat.size < MAX_IMAGE_BYTES ? there : null;
  } catch {
    return null;
  }
}

/** The width and height of a local src's file, { width, height }, or null when it is not read. */
function fileSize(file, src) {
  const there = localFile(file, src);
  if (!there) return null;
  try {
    const s = fileImageSize(there);
    return s && { width: s.width, height: s.height };
  } catch {
    return null;
  }
}

// What each problem means, as the hover says it.
const SAYS = {
  'no-alt': 'no alt text; say what the image shows',
  'alt-filename': 'the alt text is a file name; say what the image shows',
  'alt-long': `the alt text has more than ${MAX_ALT} characters; put the rest in a caption`,
  'no-size': 'no width and height, so the page jumps as it loads',
  'unsafe-src': 'a reader will not show this src',
};

/** The doc of `text` with each image row and the offsets of its src value and block; null when it is not a doc. */
function imageRows(text) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const offsets = pointerOffsets(body);
  const rows = [];
  for (const row of images(Array.isArray(doc) ? doc : doc.blocks)) {
    const block = docPointer(doc, row.path);
    const value = row.type !== 'field-image' ? `${block}/src` : isMap(row.block.value) ? `${block}/value/${typeof row.block.value.url === 'string' ? 'url' : 'src'}` : `${block}/value`;
    if (!offsets.has(value) || !offsets.has(block)) continue;
    const from = offsets.get(value);
    rows.push({ row, start: from + shift, end: valueEnd(body, from) + shift, blockStart: offsets.get(block) + shift, blockEnd: valueEnd(body, offsets.get(block)) + shift });
  }
  return { body, rows };
}

/** The hover for an image src at `position` in `text` (the doc at `file`, null when unsaved), else null. */
export function imageHover(text, position, file) {
  const found = imageRows(text);
  if (!found) return null;
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position);
  const hit = found.rows.find((r) => offset >= r.start && offset <= r.end);
  if (!hit) return null;
  const { row } = hit;
  const size = fileSize(file, row.src);
  const set = row.width === null && row.height === null ? 'none set' : `${row.width ?? '?'} x ${row.height ?? '?'} set`;
  const where = isWeb(row.src) ? 'a web address, not fetched' : size ? `${size.width} x ${size.height}` : isRelative(row.src) ? 'not read (not a PNG, JPEG, GIF or WebP file under the doc\'s folder and under 50 MB)' : 'not read';
  const problems = imageProblems(row);
  const lines = [
    `**${row.type}** \`${md(row.src)}\``,
    `Size: ${where}; on the block: ${set}`,
    `Alt: ${row.alt.trim() === '' ? '(none)' : md(row.alt)}`,
    problems.length ? `Problems:\n${problems.map((p) => `- ${p}: ${SAYS[p]}`).join('\n')}` : 'Problems: none',
  ];
  return { contents: { kind: 'markdown', value: lines.join('\n\n') }, range: { start: positionAt(starts, hit.start), end: positionAt(starts, hit.end) } };
}

/**
 * The quick fix "Fill width and height" for each image block on the lines of params.range that sets
 * neither, whose src is a local file whose size is read; its edit puts both after the src.
 */
export function imageSizeFixes(text, params, file) {
  if (params.context?.only && !params.context.only.some((k) => k === 'quickfix' || 'quickfix'.startsWith(`${k}.`))) return [];
  const found = imageRows(text);
  if (!found || lossyAt(found.body)) return [];
  const starts = lineStarts(text);
  const lineOf = (offset) => positionAt(starts, offset).line;
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  const uri = params.textDocument.uri;
  const actions = [];
  for (const { row, end, blockStart, blockEnd } of found.rows) {
    if (row.type !== 'image' || row.width !== null || row.height !== null) continue;
    if ('width' in row.block || 'height' in row.block) continue;
    if (lineOf(blockEnd) < first || lineOf(blockStart) > last) continue;
    const size = fileSize(file, row.src);
    if (!size) continue;
    const at = positionAt(starts, end);
    const diagnostics = (params.context?.diagnostics ?? []).filter((d) => ['no-size', 'image-size'].includes(d.code) && d.range?.start?.line >= lineOf(blockStart) && d.range?.start?.line <= lineOf(blockEnd));
    actions.push({ title: 'Fill width and height', kind: 'quickfix', diagnostics, isPreferred: true, edit: { changes: { [uri]: [{ range: { start: at, end: at }, newText: `, "width": ${size.width}, "height": ${size.height}` }] } } });
  }
  return actions;
}
