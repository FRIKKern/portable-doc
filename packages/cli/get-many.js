// SPDX-License-Identifier: Apache-2.0
// `portable-doc get` output: one block as it always printed, several joined into one output.

import { toMarkdown, toPlainText } from '@portable-doc/text';
import { chartCsv } from './chart-csv.js';
import { tableCsv } from './csv-import.js';
import { pieceText } from './formats.js';
import { jsonText, renderHtml } from './shared.js';

const ended = (text) => (text.endsWith('\n') ? text : `${text}\n`);

/** One found block ({ block, path }) as `format` prints it, or only its path: { text } or { missing } when html cannot render. */
async function blockText({ block, path }, format, asPath) {
  if (asPath) return { text: `${path}\n` };
  if (format === 'html') {
    const r = await renderHtml([block]);
    return r.missing ? { missing: r.missing } : { text: r.html };
  }
  if (format === 'json') return { text: jsonText(block) };
  if (format === 'csv') return { text: block.type === 'chart' ? chartCsv(block) : tableCsv(block) };
  if (format === 'markdown' || format === 'text') return { text: ended(format === 'markdown' ? toMarkdown([block]) : toPlainText([block])) };
  // Any other text format: the block alone as a doc of its own, as render --format writes that doc.
  return { text: pieceText(format, { blocks: [block] }) };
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
