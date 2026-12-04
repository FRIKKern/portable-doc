// The Import notices panel's rows: what an import into the playground noticed (an element kept as text,
// a budget cut, a fence kept as code), each with its code, what the code means from the CLI's one table
// (packages/text/notice-codes.js), the message `portable-doc import` prints after the file's name and
// line, and the line in the source; grouped by code past GROUP_PAST. And the window of source lines the
// panel's read-only source view shows around a notice's line. Plain functions, tested without a browser.
import { noticeCode } from '../../packages/text/notice-codes.js';

/** Past this many notices the panel groups them by code, with a count each. */
export const GROUP_PAST = 20;
/** How many source lines the source view shows on each side of the marked one. */
export const AROUND = 40;

/** What `portable-doc import` prints for a notice after `file:line: ` (noticeLine in packages/cli/commands/import.js). */
export const noticeMessage = (n) => `${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}`;

/** The block a notice's path names (`/blocks/3/content/0` gives `/blocks/3`), else null. */
export const blockPath = (path) => /^\/blocks\/\d+/.exec(path ?? '')?.[0] ?? null;

/** A notice as the panel lists it: { key, code, meaning, message, line, block }; line and block are null when it has none. */
const rowOf = (n, index) => ({
  key: index,
  code: n.code,
  meaning: noticeCode(n.code)?.meaning ?? '',
  message: noticeMessage(n),
  line: Number.isInteger(n.line) && n.line > 0 ? n.line : null,
  block: blockPath(n.path),
});

/**
 * The panel for an import's `notices`: null when there are none (the panel is hidden), else
 * { count, groups: [{ code, meaning, count, rows }] }: one group per code, in first-seen order, when
 * there are more than GROUP_PAST notices; else one group with no code holding every row in order.
 */
export function noticePanel(notices) {
  const rows = (notices ?? []).map(rowOf);
  const [first] = rows;
  if (!first) return null;
  if (rows[GROUP_PAST] === undefined) return { count: rows.length, groups: [{ code: null, meaning: '', count: rows.length, rows }] };
  const byCode = new Map();
  for (const row of rows) {
    if (!byCode.has(row.code)) byCode.set(row.code, { code: row.code, meaning: row.meaning, count: 0, rows: [] });
    const group = byCode.get(row.code);
    group.count += 1;
    group.rows.push(row);
  }
  return { count: rows.length, groups: [...byCode.values()] };
}

/**
 * The source lines the source view shows for `line` (1-based) of `source`: { from, lines, marked },
 * `lines` the text of lines from..from + lines.length - 1, at most AROUND on each side; `marked` is
 * `line`, kept within the file. Text only: the view never renders the file as HTML.
 */
export function sourceWindow(source, line) {
  const all = source.split(/\r\n|\r|\n/);
  const marked = Math.min(Math.max(1, line), all.length);
  const from = Math.max(1, marked - AROUND);
  return { from, lines: all.slice(from - 1, marked + AROUND), marked };
}
