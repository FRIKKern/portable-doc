// SPDX-License-Identifier: Apache-2.0
// The Markdown output of `portable-doc explain --markdown`: a folder's errors as one report to post on a pull request.

import { summaryLines } from './check-summary.js';
import { explainAll } from './explain-text.js';
import { explainError, shown } from './words.js';

// Inline text: one line, every character Markdown could read as markup escaped; an _ inside a word,
// as in an error code, cannot start emphasis and is left as it is.
export const md = (text) =>
  String(text)
    .replace(/\s+/g, ' ')
    .replace(/[\\`*{}[\]()<>#+!|~]/g, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_');
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * `results` as check() builds them ({ file, ok, errors, more, doc } or { file, ok: false, failure }):
 * a `## file` section per invalid or unreadable doc, its errors explained as a numbered list,
 * then a line counting the valid and invalid docs. Valid docs get no section.
 * With `sum` (check-summary.js's summary) the report ends with its lines as a bulleted list.
 */
export function markdownReport(results, sum) {
  const tail = sum ? `\n${summaryLines(sum).map((l) => `- ${md(l)}\n`).join('')}` : '';
  const bad = results.filter((r) => !r.ok);
  if (!bad.length) return `Every doc is valid.\n${tail}`;
  const sections = bad.map((r) => {
    if (r.failure) return `## ${md(shown(r.file))}\n\n${md(r.failure.message)}\n`;
    const told = explainAll(r.errors, r.doc);
    const list = r.errors.map((e, i) => `${i + 1}. ${explainError(e, r.doc, shown, told[i]).map(md).join('  \n   ')}`).join('\n');
    return `## ${md(shown(r.file))}\n\n${list}\n${r.more ? `\n${count(r.more, 'more error', 'more errors')}, not listed.\n` : ''}`;
  });
  const valid = results.length - bad.length;
  return `${sections.join('\n')}\n${count(valid, 'valid doc', 'valid docs')}, ${count(bad.length, 'invalid doc', 'invalid docs')}.\n${tail}`;
}
