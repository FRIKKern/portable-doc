// SPDX-License-Identifier: Apache-2.0
// The output formats: one row each, read by `portable-doc render --format` (its check, usage and
// completion) and by the MCP render tool (its enum, check and description), so a writer added
// is in both with no other edit. Each row is one file: packages/text/writers/<name>.js when
// @portable-doc/text writes it (text-formats.js holds those the playground has as tabs), else
// packages/cli/render-formats/<name>.js; adding a format is adding its file, and nothing here lists
// them (writer-files.js finds them, writer-rows.js orders them). formats-table.test.mjs holds every
// registered writer to a row.
import { WRITER_FILES } from '#writer-files';
import { formatTable } from './writer-rows.js';

/**
 * Each row, its file's `writer.format`, in the file's `writer.order`: `name` (the --format and MCP format
 * value, and the file's name), `writer` (the package and export it runs), `about` (what it is, for both
 * helps), `key` (the MCP reply's key for it), `ending` (its file ending; a text row's is its `file`),
 * `binary` (a file: the CLI needs -o, MCP gives it as base64 with its bytes), `mcp` (it may run in the
 * MCP server: it reads no file and fetches nothing), `options` (the MCP render arguments it takes besides
 * doc, format and section), `flags` (the render flags it takes besides --format, --section, -o and
 * --force), `write(doc, o)` (the value under `key`; docx gives { data, notes }; o holds name, manSection,
 * language, maxWords, bbcodeFlavor and base from the CLI) and `print` (that value as the CLI prints it,
 * when it is not the value itself); a playground tab's `label` and `file` (text-formats.js); `readme`, its
 * paragraph in render's README section. html, markdown and text are written where their many options
 * are read: commands/render.js and mcp/local.js; slides by commands/render.js through slides.js.
 */
export const FORMATS = formatTable(WRITER_FILES);

/** The row named `name`, or undefined. */
export const formatRow = (name) => FORMATS.find((row) => row.name === name);

/** The names, in the table's order; with mcp, only those the MCP server may run. */
export const formatNames = ({ mcp = false } = {}) => FORMATS.filter((row) => !mcp || row.mcp).map((row) => row.name);

/** words as "a, b or c". */
export const orList = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`);

/**
 * The formats get and section print a block or section in: html and each row that writes text with its own writer, in the
 * table's order. A binary row (docx, odt, pptx) and slides make a file of a whole doc, so render alone writes them.
 */
export const pieceNames = () => FORMATS.filter((row) => !row.binary && (row.write !== null || row.name === 'html')).map((row) => row.name);

/** The usage error for --format `name` when it is a row render alone writes, naming render; else null. */
export function renderOnly(name) {
  const row = formatRow(name);
  if (row === undefined || pieceNames().includes(name)) return null;
  return `--format ${name} makes a file of a whole doc, so render writes it: render <file> --format ${name} --section <name>${row.binary ? ` -o out.${row.ending}` : ''}`;
}

/** `doc` (a block or section as a doc of its own) as row `name` writes it, printed as render prints it; `o` as render gives a row's write. */
export function pieceText(name, doc, o = {}) {
  const row = formatRow(name);
  const value = row.write(doc, o);
  return row.print ? row.print(value) : value;
}

/** words as "a, b or c", wrapped to lines of at most 100 cells, each `indent` spaces in, for a usage's help. */
export function wrapList(words, indent) {
  const lines = [];
  let line = '';
  for (const word of orList(words).split(' ')) {
    if (line && indent + line.length + 1 + word.length > 100) lines.push(line), (line = '');
    line = line ? `${line} ${word}` : word;
  }
  return [...lines, line].map((l) => `${' '.repeat(indent)}${l}`).join('\n');
}
