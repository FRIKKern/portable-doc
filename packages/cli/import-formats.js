// SPDX-License-Identifier: Apache-2.0
// Every format portable-doc import reads, one row each, and the one place that gives them: import tells
// a file by this table, convert's --from names come from it, the MCP import tool offers each row it can
// read from text, and the playground opens each browser-safe row. A row here is in all four.
// Each row is one file: packages/text/formats/<id>.js when @portable-doc/text reads it, else
// packages/cli/import-formats/<id>.js. Adding a format is adding its file; nothing here lists them
// (import-format-files.js finds them, import-format-rows.js orders them). Nothing here imports a node:
// module, so the playground bundles it; a row whose importer needs Node names its module and functions
// instead, and import loads them only when a file needs them.
import { FORMAT_ROWS } from '#import-format-files';

export { FEED_ROOT, dokuPage, htmlDoc, markdownDoc } from './import-kit.js';

/**
 * The table, in each file's `order` (then by id). Each row, its file's `format`: `order`, `id` (the MCP
 * import tool's format name, and convert's --from name unless `from` says another), `name`, `ends`
 * (lowercase, no dot; the first is the row's own, shared only with a row that has a root rule),
 * `text` when import tells it by the name alone (TEXT_ENDINGS), and one of:
 * - `read(text, { name, wholePage, allCells, outliner, images, limits, beside })`, giving { doc, notices } (a
 *   notebook's with `images`) or { failure }; `browser` says it needs no Node, so the playground opens it;
 * - `module`, `is` and `run`: the file in packages/cli and its two functions, for a file Node must read
 *   (a zip, a feed it streams) or, with `folder`, a folder of notes; `owns`, the flags only it takes.
 * `root(text, end)`, when there, must hold for a file to be this row: how a shared ending (.xml for a
 * feed, Confluence or DocBook, .txt for a Zim page) is told apart; a row whose root rule takes the text wins
 * its ending over one with none. `names`, when there, lists exact lowercase file names (such as `.eslintrc.js`)
 * that always dispatch to this row regardless of ending. A file no row takes imports as Markdown. `help`, when there, is its
 * paragraph in import --help; `sample`, a short text of it, which the MCP import tool's test imports.
 */
export const INPUT_FORMATS = FORMAT_ROWS;

/** The rows read from text alone: what MCP import offers and import's importText reads. */
export const TEXT_READS = INPUT_FORMATS.filter((row) => row.read);

/** A path's file name, lowercase ('' for none); a folder's trailing slash is passed over. */
function baseOf(name) {
  let s = String(name ?? '');
  if (s.endsWith('/') || s.endsWith('\\')) s = s.slice(0, -1);
  const slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return (slash === -1 ? s : s.slice(slash + 1)).toLowerCase();
}

/** A file name's last ending, lowercase with no dot ('' for none); a folder's trailing slash is passed over. */
export function endingOf(name) {
  const base = baseOf(name);
  const dot = base.lastIndexOf('.');
  return dot === -1 || dot === base.length - 1 ? '' : base.slice(dot + 1);
}

/** The first file row of `rows` that claims `name` by its exact lowercase file name (`names`); undefined when none. */
export function namedRow(name, rows = INPUT_FORMATS) {
  const base = baseOf(name);
  return base ? rows.find((row) => !row.folder && row.names?.includes(base)) : undefined;
}

/** The first row of `rows` (no folder row) that claims `name` by its exact file name (`names`), else has `name`'s ending and a root rule that takes `text`, else the first with that ending and no root rule; undefined when none. */
export function formatOf(name, text = '', rows = INPUT_FORMATS) {
  const named = namedRow(name, rows);
  if (named) return named;
  const end = endingOf(name);
  const fits = rows.filter((row) => !row.folder && row.ends.includes(end));
  return fits.find((row) => row.root && row.root(text, end)) ?? fits.find((row) => !row.root);
}

/** The file row --from `name` names, by its id or convert's other name for it (`from`); undefined for none. import and convert both parse --from by it. */
export const fileRow = (name) => INPUT_FORMATS.find((row) => !row.folder && (row.id === name || row.from === name));
