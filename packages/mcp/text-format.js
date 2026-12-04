// SPDX-License-Identifier: Apache-2.0
// get's and section's format: the block, or the section as section cuts it, written as a doc of its
// own by the writer MCP render uses for that format, so an agent reads one piece as LaTeX or AsciiDoc.
// Not in tools/, since every file there is loaded as a tool.

import { validate } from '@portable-doc/validate';
import { formatRow, orList, pieceNames } from '../cli/formats.js';
import { FORMATS as LOCAL, renderLocal } from './local.js';
import { bad } from './tool-kit.js';

/** The formats get and section write as text: each one CLI get and section --format print that MCP render runs too. */
export const TEXT_NAMES = pieceNames().filter((name) => formatRow(name).mcp);

/** The format argument's schema, and the sentence the tool's description gives it. */
export const FORMAT = { type: 'string', enum: TEXT_NAMES, description: `${orList(TEXT_NAMES)}: adds text, the piece as render writes it in that format` };
export const FORMAT_ABOUT = `format, any text format render takes (${orList(TEXT_NAMES)}), adds text: the piece written as a doc of its own, as render with that format writes it; a format that makes a file of a whole doc, such as docx, is InvalidParams naming render.`;

/** args.format checked, or undefined when it is not given. */
export function formatOf(args) {
  if (!Object.hasOwn(args, 'format')) return undefined;
  const { format } = args;
  if (typeof format === 'string' && formatRow(format) && !TEXT_NAMES.includes(format)) throw bad(`format ${format} makes a file of a whole doc, not text; the render tool writes it, with section for one section`);
  if (!TEXT_NAMES.includes(format)) throw bad(`format must be one of ${TEXT_NAMES.join(', ')}`, 'unknown_format');
  return format;
}

/** `blocks` as a doc of their own, keeping the rest of `doc` (its title, its meta) as render's section does. */
export const docWith = (doc, blocks) => (Array.isArray(doc) ? blocks : { ...doc, blocks });

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** `doc` written in `format` as MCP render writes it: { ok: true, text }, or { ok: false, value }, the tool error render gives. */
export async function written(doc, format) {
  const row = formatRow(format);
  let value;
  if (LOCAL.includes(format)) {
    const local = await renderLocal(doc, format);
    if (!local.ok) return local;
    value = local.value[row.key];
  } else {
    const checked = validate(doc);
    if (!checked.ok) {
      const n = checked.errors.length + (checked.more ?? 0);
      const more = checked.more ? { more: checked.more } : {};
      return { ok: false, value: { error: `the doc does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...more } };
    }
    value = row.write(doc, {});
  }
  return { ok: true, text: typeof value === 'string' ? value : (row.print ?? json)(value) };
}
