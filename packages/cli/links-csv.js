// SPDX-License-Identifier: Apache-2.0
// `links --csv`: links as RFC 4180 rows for a spreadsheet link audit, each cell safe from formula injection.

import { csvField } from './csv.js';

/** One cell: a text starting with =, +, -, @, a tab or a carriage return gets a leading ' so a spreadsheet shows it, not runs it. */
export const cell = (value) => {
  const text = String(value);
  return csvField(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);
};

const row = (values) => `${values.map(cell).join(',')}\r\n`;

/** A header row, then one row per link in every doc that was read: file, href, text, path. */
export const csvRows = (docs) => row(['file', 'href', 'text', 'path']) + docs.filter((d) => !d.error).flatMap((d) => d.links.map((l) => row([d.file, l.href, l.text, l.path]))).join('');

/** A header row, then one row per distinct address (as byAddress groups them): href, count, files. */
export const csvByAddress = (groups) => row(['href', 'count', 'files']) + groups.map((g) => row([g.href, g.count, Array.from(new Set(g.places.map((p) => p.file))).join(', ')])).join('');
