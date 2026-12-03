// SPDX-License-Identifier: Apache-2.0
// What a reader would miss in one of images' rows (commands/images.js): the problems the MCP images tool lists
// and portable-doc lsp's image hover shows.

import { MAX_ALT, isFileName } from './lint-core.js';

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

/** What a reader would miss in one image row, as PROBLEMS names. Only an image block sets width and height. */
export function imageProblems(row) {
  const alt = row.alt.trim();
  const out = [];
  if (alt === '') out.push('no-alt');
  else if (isFileName(alt)) out.push('alt-filename');
  if ([...alt].length > MAX_ALT) out.push('alt-long');
  if (row.type === 'image' && (row.width === null || row.height === null)) out.push('no-size');
  if (!isSafeSrc(row.src)) out.push('unsafe-src');
  return out;
}
