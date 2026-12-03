// SPDX-License-Identifier: Apache-2.0
// `portable-doc get` output: one block as it always printed, several joined into one output.

import { toMarkdown, toPlainText } from '@portable-doc/text';
import { tableCsv } from './csv-import.js';
import { printAs } from './print-format.js';
import { jsonText } from './shared.js';

const ended = (text) => (text.endsWith('\n') ? text : `${text}\n`);

/** One found block ({ block, path }) as `format` prints it, or only its path: { text } or { missing } when html or slides cannot render. */
async function blockText({ block, path }, format, asPath) {
  if (asPath) return { text: `${path}\n` };
  if (format === 'json') return { text: jsonText(block) };
  if (format === 'csv') return { text: tableCsv(block) };
  if (format === 'markdown' || format === 'text') return { text: ended(format === 'markdown' ? toMarkdown([block]) : toPlainText([block])) };
  // html and every other text format of the table: the block as a doc of its own, as render writes it.
  return printAs([block], format);
}

/**
 * The output for the found blocks, in key order. One key prints its block as it always did; several
 * print a JSON list of the blocks, one path per line, or each block's output apart by a blank line.
 */
export async function getText(found, { format, asPath, several }) {
  if (several && !asPath && format === 'json') return { text: jsonText(found.map((f) => f.block)) };
  const parts = [];
  for (const f of found) {
    const r = await blockText(f, format, asPath);
    if (r.missing) return r;
    parts.push(several ? ended(r.text) : r.text);
  }
  return { text: parts.join(asPath ? '' : '\n') };
}
