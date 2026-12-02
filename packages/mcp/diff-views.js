// SPDX-License-Identifier: Apache-2.0
// The view the diff tool and apply_ops' diff give: rows (diff-ids.js), or the text, Markdown or
// HTML page portable-doc diff --text, --markdown or --html prints for the same two docs.

import { asDoc, diffDocs, withoutIds } from '../cli/diff-core.js';
import { MAX_LINES, lineDiff, unified } from '../cli/diff-text.js';
import { htmlPage, markdownText, plainLines } from '../cli/commands/diff.js';
import { diffReply } from './diff-ids.js';

export const VIEWS = ['rows', 'text', 'markdown', 'html'];

/**
 * One view of the change from a to b, the sides named as the CLI names its two files.
 * rows: diffReply's { same, summary, changes }. text: { same, text }, same when the plain text is.
 * markdown: { same, markdown }, '' for same docs. html: { same, html }, the whole page.
 * ignoreIds leaves every block id out first, as --ignore-ids does (the text view has no ids).
 * { error } when a side's plain text is longer than MAX_LINES lines.
 */
export function diffView(a, b, { view = 'rows', ignoreIds = false, names = ['a', 'b'] } = {}) {
  if (view === 'rows') return diffReply(a, b, ignoreIds);
  const sides = [asDoc(a), asDoc(b)];
  if (view === 'text') {
    const texts = sides.map(plainLines);
    const long = texts.findIndex((t) => t.length > MAX_LINES);
    if (long !== -1) return { error: `${names[long]}: ${texts[long].length} lines of text, more than view text compares (${MAX_LINES.toLocaleString('en')})` };
    const lines = unified(lineDiff(texts[0], texts[1]), names[0], names[1]);
    return { same: lines.length === 0, text: lines.length ? `${lines.join('\n')}\n` : '' };
  }
  const [from, to] = ignoreIds ? sides.map(withoutIds) : sides;
  const result = diffDocs(from, to);
  if (view === 'markdown') return { same: result.equal, markdown: result.equal ? '' : markdownText(result, names) };
  return { same: result.equal, html: htmlPage(result, from, to, names) };
}
