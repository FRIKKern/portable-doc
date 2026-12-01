// SPDX-License-Identifier: Apache-2.0
// `links --csv`: links as RFC 4180 rows for a spreadsheet link audit, each cell safe from formula injection (csv.js).

import { csvRow } from './csv.js';

/** A header row, then one row per link in every doc that was read: file, href, text, path. */
export const csvRows = (docs) => csvRow(['file', 'href', 'text', 'path']) + docs.filter((d) => !d.error).flatMap((d) => d.links.map((l) => csvRow([d.file, l.href, l.text, l.path]))).join('');

/** A header row, then one row per distinct address (as byAddress groups them): href, count, files. */
export const csvByAddress = (groups) => csvRow(['href', 'count', 'files']) + groups.map((g) => csvRow([g.href, g.count, Array.from(new Set(g.places.map((p) => p.file))).join(', ')])).join('');
