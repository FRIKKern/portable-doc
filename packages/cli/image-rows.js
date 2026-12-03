// SPDX-License-Identifier: Apache-2.0
// Each image a doc holds, as portable-doc images --json lists it, with what a reader would miss: the rows the
// MCP images tool gives and portable-doc lsp's image hover (lsp-image-hover.js) shows.

import { images } from './commands/images.js';
import { MAX_ALT, isFileName } from './lint-core.js';

export { MAX_ALT };

/** Every problem a row can name, in the order a row lists them. */
export const PROBLEMS = ['no-alt', 'alt-filename', 'alt-long', 'no-size', 'unsafe-src'];

// As the renderer cleans an address: the tab, LF and CR a URL parser deletes anywhere, then leading controls and spaces.
const cleaned = (src) => src.replace(/[\t\n\r]/g, '').replace(/^[\x00-\x20]+/, '');

/** Is `src` an address a reader's browser shows: http, https, data:image or a relative path, not //host. */
export function isSafeSrc(src) {
  const s = cleaned(src);
  if (s === '') return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return /^(?:https?:|data:image\/)/i.test(s);
  return !/^[/\\]{2}/.test(s);
}

// What a reader would miss in one image row. Only an image block sets width and height.
function problemsOf(row) {
  const alt = row.alt.trim();
  const out = [];
  if (alt === '') out.push('no-alt');
  else if (isFileName(alt)) out.push('alt-filename');
  if ([...alt].length > MAX_ALT) out.push('alt-long');
  if (row.type === 'image' && (row.width === null || row.height === null)) out.push('no-size');
  if (!isSafeSrc(row.src)) out.push('unsafe-src');
  return out;
}

/** Every image under `blocks`, nested ones too, in document order: { path, type, src, alt, width, height, problems }. */
export const imageRows = (blocks) => images(blocks).map(({ block, ...row }) => ({ ...row, problems: problemsOf(row) }));
