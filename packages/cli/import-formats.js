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
import { FILE_NAMES, MAYBE_NAMES, idByName, maybes, plainName, whyEncoded, whyUnread, whyUnreadDocument, withoutNumber } from './file-names.js';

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
 * that always dispatch to this row regardless of ending; the usual names of settings files, with their variants, are in
 * file-names.js, which also says which files are read as Markdown when no row takes them, and which are not read (whyNotRead). `help`, when there, is its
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

// The endings of the formats that have no usual names in file-names.js: such an ending wins over a name that begins as a
// settings file's. A row with a root rule claims its endings only for a text it takes (endsFor).
const NAMELESS = INPUT_FORMATS.filter((row) => !row.folder && !Object.hasOwn(FILE_NAMES, row.id) && !MAYBE_NAMES.some((one) => one.id === row.id));
const READ_ENDS = new Set(NAMELESS.filter((row) => !row.root).flatMap((row) => row.ends));
const endsFor = (name, text) => {
  const end = endingOf(plainName(name));
  return !READ_ENDS.has(end) && NAMELESS.some((row) => row.root && row.ends.includes(end) && row.root(text, end)) ? new Set([...READ_ENDS, end]) : READ_ENDS;
};

function byName(name, rows, ends) {
  const base = baseOf(plainName(name));
  const id = idByName(name, ends);
  return base ? rows.find((row) => !row.folder && row.names?.includes(base)) ?? rows.find((row) => !row.folder && row.id === id) : undefined;
}

/** The first file row of `rows` that claims `name` by its file name alone (`names`, else file-names.js); undefined when none. */
export const namedRow = (name, rows = INPUT_FORMATS) => byName(name, rows, READ_ENDS);

// A name for the lists: less the number of a copy, unless a manual page's reader takes the text (nginx.conf.5).
const told = (name, text) => {
  const end = endingOf(plainName(name));
  return /^\d[\d-]*$|[_-]\d+$/.test(end) && !INPUT_FORMATS.some((row) => row.root && row.ends.includes(end) && row.root(text, end)) ? withoutNumber(name) : name;
};

/** The row that takes `name` by one of MAYBE_NAMES and its `text`. */
export function askedRow(name, text, rows = INPUT_FORMATS, ends = endsFor(name, text)) {
  for (const one of maybes(name, ends)) {
    const row = rows.find((r) => !r.folder && r.id === one.id);
    if (row && (one.takes ?? row.root)(text, row.ends[0])) return row;
  }
  return undefined;
}

/**
 * The first row of `rows` (no folder row) that claims `name` by its file name (namedRow, or with its `text`: MAYBE_NAMES),
 * else has `name`'s ending and a root rule that takes `text`, else the first with that ending and no root rule; undefined
 * when none.
 */
export function formatOf(given, text = '', rows = INPUT_FORMATS) {
  const name = told(given, text);
  const ends = endsFor(name, text);
  const named = byName(name, rows, ends);
  if (named) return named;
  const asked = askedRow(name, text, rows, ends);
  if (asked) return asked;
  const end = endingOf(plainName(name));
  const fits = rows.filter((row) => !row.folder && row.ends.includes(end));
  return fits.find((row) => row.root && row.root(text, end)) ?? fits.find((row) => !row.root);
}

/**
 * Why a file `name` with this `text` is not read: { why, ordinary } as whyUnread gives it, or undefined when it is. A file is
 * read when a format takes it, and as Markdown when it has no ending and its text doesn't look like settings. `rows`: the
 * formats read here. A file that ends in .md or .markdown is Markdown. --from passes this by.
 */
export function whyNotRead(given, text = '', rows = INPUT_FORMATS) {
  const name = told(given, text);
  if (['md', 'markdown'].includes(endingOf(plainName(name)))) return undefined;
  const row = formatOf(name, text);
  if (!row || row.id === 'text') return whyUnread(name, text, Boolean(row));
  const not = row === namedRow(name) || row === askedRow(name, text) ? undefined : whyUnreadDocument(name, text);
  if (not) return not;
  // Markdown itself, where its own reader is left out (append, a web address).
  if (row.id === 'mdx' && !rows.includes(row)) return whyEncoded(text);
  if (!rows.includes(row)) return { why: `it is a file of another kind (${row.name}), which is not read here` };
  return row.read ? whyEncoded(text) : undefined;
}

/** The file row --from `name` names, by its id or convert's other name for it (`from`); undefined for none. import and convert both parse --from by it. */
export const fileRow = (name) => INPUT_FORMATS.find((row) => !row.folder && (row.id === name || row.from === name));
