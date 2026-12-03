// SPDX-License-Identifier: Apache-2.0
// Images in `portable-doc lsp`: hover on an image's, figure's or field-image's src shows the file's width and
// height, the alt text and the problems portable-doc images lists for it (image-rows.js); an image with no
// width or height and a local file gets the quick fix "Fill width and height", which sets both from the file.
// Work limit: only a relative path under the doc's folder is read, only a file under 50 MB, only its header
// (image-file.js stops after it), and at most MAX_READS files a request. A web address is shown as is, never fetched.

import fs from 'node:fs';
import path from 'node:path';
import { pointerOffsets } from './check-sarif.js';
import { isRelative, target } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { fileImageSize } from './image-file.js';
import { imageRows } from './image-rows.js';
import { md } from './lsp-link-hover.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { isRenderable } from './shared.js';

export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_READS = 20;
const DISK = { stat: (file) => fs.statSync(file), size: fileImageSize };
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The file a relative `src` names under the folder of the doc at `file`; null for a web address, a /path, data: or one outside that folder. */
export function localFile(src, file) {
  if (!file || !isRelative(src)) return null;
  try {
    const dir = path.dirname(path.resolve(file));
    const there = path.resolve(dir, target(src));
    const under = (from, to) => {
      const up = path.relative(from, to);
      return !(up === '' || up === '..' || up.startsWith(`..${path.sep}`) || path.isAbsolute(up));
    };
    if (!under(dir, there)) return null;
    // A symlink beside the doc that leads out of its folder is not followed.
    const real = (p) => {
      try {
        return fs.realpathSync(p);
      } catch {
        return null;
      }
    };
    const [realDir, realThere] = [real(dir), real(there)];
    return realDir === null || realThere === null || under(realDir, realThere) ? there : null;
  } catch {
    return null;
  }
}

/** The size of the image file at `there`: { width, height }, or { why } when it is not read. */
function fileSize(there, io) {
  let stat;
  try {
    stat = io.stat(there);
  } catch {
    return { why: 'no such file beside the doc' };
  }
  if (!stat.isFile()) return { why: 'not a file' };
  if (stat.size >= MAX_IMAGE_BYTES) return { why: 'over 50 MB, so not read' };
  try {
    const s = io.size(there);
    return s ? { width: s.width, height: s.height } : { why: 'not a PNG, JPEG, GIF or WebP header' };
  } catch {
    return { why: 'cannot be read' };
  }
}

/** Each image row of `text` with where its block and its src sit in the text; null for bad JSON, a doc too big or not a doc. */
function placed(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const offsets = pointerOffsets(body);
  const starts = lineStarts(text);
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  return {
    starts,
    rows: imageRows(blocks).flatMap((row) => {
      const at = docPointer(doc, row.path);
      const block = at.split('/').slice(1).reduce((node, step) => node?.[step], doc);
      const value = block?.value;
      const where = row.type !== 'field-image' ? `${at}/src` : !isMap(value) ? `${at}/value` : `${at}/value/${typeof value.url === 'string' ? 'url' : 'src'}`;
      if (!offsets.has(where) || !offsets.has(at)) return [];
      const start = offsets.get(where) + shift;
      const blockStart = offsets.get(at) + shift;
      return [{ row, at, block, start, end: valueEnd(body, start - shift) + shift, blockStart, blockEnd: valueEnd(body, blockStart - shift) + shift, offsets, shift }];
    }),
  };
}

/** The hover for an image src at `position` in `text` (the doc at `file`, null when unsaved), else null. `io` { stat, size } reads a file's header. */
export function imageHover(text, position, file, io = DISK) {
  const p = placed(text);
  if (!p) return null;
  const offset = offsetAt(text, p.starts, position);
  const hit = p.rows.find((r) => offset >= r.start && offset <= r.end);
  if (!hit) return null;
  const { row } = hit;
  const there = localFile(row.src, file);
  let size;
  if (there) {
    const s = fileSize(there, io);
    size = s.why ? `file not read: ${s.why}` : `${s.width} x ${s.height} (from the file)`;
  } else if (/^https?:/i.test(row.src.trim())) size = 'a web address: shown as is, not fetched';
  else if (isRelative(row.src)) size = file ? "not read: outside the doc's folder" : 'not read: the doc is not saved';
  else size = 'not read: not a relative path beside the doc';
  const lines = [
    `**${row.type}** \`${row.src.replace(/`/g, "'")}\``,
    `size: ${size}`,
    `alt: ${row.alt.trim() === '' ? '(none)' : md(row.alt)}`,
    `problems: ${row.problems.length ? row.problems.map((x) => `\`${x}\``).join(', ') : 'none'}`,
  ];
  return { contents: { kind: 'markdown', value: lines.join('\n\n') }, range: { start: positionAt(p.starts, hit.start), end: positionAt(p.starts, hit.end) } };
}

/**
 * The "Fill width and height" quick fixes for `params` (an LSP codeAction request's) over `text`: one for each
 * image block on the lines of params.range with no width or no height and a local file whose size is read.
 */
export function imageActions(text, params, file, io = DISK) {
  if (params.context?.only && !params.context.only.some((k) => k === 'quickfix')) return [];
  const p = placed(text);
  if (!p || !file) return [];
  const uri = params.textDocument.uri;
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  const lineOf = (offset) => positionAt(p.starts, offset).line;
  const range = (from, to) => ({ start: positionAt(p.starts, from), end: positionAt(p.starts, to) });
  const actions = [];
  let reads = 0;
  for (const h of p.rows) {
    if (h.row.type !== 'image' || !h.row.problems.includes('no-size') || text[h.blockStart] !== '{') continue;
    if (lineOf(h.blockStart) > last || lineOf(h.blockEnd) < first) continue;
    const there = localFile(h.row.src, file);
    if (!there || reads++ >= MAX_READS) continue;
    const s = fileSize(there, io);
    if (s.why) continue;
    // A width or height the block holds (null, '') has its value replaced; a missing one is added after the brace.
    const edits = [];
    const added = [];
    for (const key of ['width', 'height']) {
      const at = `${h.at}/${key}`;
      if (!Object.hasOwn(h.block, key) || !h.offsets.has(at)) added.push(`"${key}": ${s[key]}`);
      else {
        const from = h.offsets.get(at) + h.shift;
        edits.push({ range: range(from, valueEnd(text, from)), newText: String(s[key]) });
      }
    }
    if (added.length) edits.unshift({ range: range(h.blockStart + 1, h.blockStart + 1), newText: ` ${added.join(', ')},` });
    const said = (params.context?.diagnostics ?? []).filter((d) => d.code === 'no-size' && d.range?.start?.line >= lineOf(h.blockStart) && d.range?.start?.line <= lineOf(h.blockEnd));
    actions.push({ title: 'Fill width and height', kind: 'quickfix', diagnostics: said, isPreferred: true, edit: { changes: { [uri]: edits } } });
  }
  return actions;
}
