// Each file ending the playground opens, with the importer `portable-doc import` reads it by, as one
// table built from import's (packages/cli/import-formats.js): Open file's accept list and the file way in
// (ways-in.js) both come from it. An ending whose importer needs Node is in the table as `cli`, and
// the playground names the command for it.
// Plain functions, so the tests run them without a browser.
import { readHtml, readMdx } from '@portable-doc/text';
import { csvDoc } from '../../packages/cli/csv-read.js';
import { INPUT_FORMATS } from '../../packages/cli/import-formats.js';
import { docFromMarkdown, docFromNotebook } from './outputs.js';
import { tidyJson } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/**
 * An import's { doc, notices } as the editor takes it: { text, blocks, notices }, or { error } when
 * the doc's JSON passes `limit`, saying it of `from` (such as 'the Org file').
 */
export function docOfImport({ doc, notices }, from, limit = MAX_DOC_BYTES) {
  const compact = JSON.stringify(doc);
  const what = from[0].toUpperCase() + from.slice(1);
  if (overCap(compact, limit)) return { error: `${what} makes a doc too big for the editor (over ${limit / 1_000_000} MB)` };
  return { text: tidyJson(compact, limit), blocks: doc.blocks.length, notices };
}

// The name without its last ending, as the command line titles a CSV doc.
const stem = (name) => name.replace(/(.)\.[^.]*$/, '$1');
// What the status says each format's doc was made from, by import-formats.js's id (else `the <its name>`),
// and the readers the playground has of its own; any other browser row reads with the table's `read`.
const SAID = { markdown: 'the Markdown', mdx: 'the MDX', html: 'the page', notebook: 'the notebook', org: 'the Org file', latex: 'the LaTeX', asciidoc: 'the AsciiDoc', rst: 'the reStructuredText', wikitext: 'the wikitext', csv: 'the table', tsv: 'the table', confluence: 'the Confluence page', text: 'the text', opml: 'the outline', docbook: 'the DocBook' };
const OWN = {
  markdown: (text) => docFromMarkdown(text),
  mdx: (text) => docFromMarkdown(text, MAX_DOC_BYTES, readMdx),
  html: (text) => {
    const { blocks, notices, title } = readHtml(text);
    return docOfImport({ doc: { ...(title ? { title } : {}), blocks }, notices }, 'the page');
  },
  notebook: (text) => docFromNotebook(text),
  csv: (text, name) => docOfImport(csvDoc(text, stem(name), false), 'the table'),
  tsv: (text, name) => docOfImport(csvDoc(text, stem(name), true), 'the table'),
};
const said = (row) => SAID[row.id] ?? `the ${row.name}`;
// A row's reader; a { failure } (a .dbk file that is not DocBook) is its message as the error.
const readerOf = (row) => OWN[row.id] ?? ((text) => { const out = row.read(text); return out.failure ? { error: out.failure.message } : docOfImport(out, said(row)); });
// The rows with a file of their own (a folder export has none); an ending several share is one entry
// that reads the text as the first browser row whose sniff takes it, else as Markdown, as on the command line.
const ROWS = INPUT_FORMATS.filter((row) => !row.folder);
const shared = (end) => ROWS.filter((row) => row.ends.includes(end)).length > 1;
const ZIPS = ['epub', 'docx', 'xlsx', 'textbundle'];
function entry(row) {
  const ends = row.ends.filter((end) => !shared(end));
  if (!row.browser) return { ends, cli: ZIPS.includes(row.id) ? 'it is a zip, which only the command line opens' : 'only the command line reads it' };
  return { ends, from: said(row), read: readerOf(row) };
}
function sniffed(end) {
  const rows = ROWS.filter((row) => row.browser && row.ends.includes(end));
  const read = (text, name) => {
    const row = rows.find((r) => r.sniff?.(text));
    return row ? { from: said(row), ...readerOf(row)(text, name) } : { ...docFromMarkdown(text), from: 'the Markdown' };
  };
  return { ends: [end], from: said(rows[0]), read };
}

/**
 * The table, from import-formats.js: each entry's `ends` (lowercase, no dot), `from` (what the status
 * says the doc was made from) and `read(text, name)`, which gives { text, blocks, notices } or { error }
 * as docFromMarkdown does; `from` on its result, when there, names what it was read as instead. JSON has
 * no `read`: it goes in as it is. An entry with `cli` has no browser importer (its reason why) and is not offered by Open file.
 */
export const FILE_TYPES = Object.freeze([
  { ends: ['json'], from: 'JSON' },
  ...ROWS.flatMap((row) => [entry(row), ...row.ends.filter((end) => shared(end) && ROWS.find((r) => r.ends.includes(end)) === row).map(sniffed)]).filter((type) => type.ends.length),
]);

/** The table's entry for a file `name` by its ending, in any case, or undefined when it has none. */
export function fileTypeOf(name) {
  const end = /\.([^.]+)$/.exec(String(name))?.[1].toLowerCase();
  return end === undefined ? undefined : FILE_TYPES.find((type) => type.ends.includes(end));
}

const opened = FILE_TYPES.filter((type) => !type.cli).flatMap((type) => type.ends.map((end) => `.${end}`));

/** Open file's accept list: every ending with a browser importer, then the JSON and Markdown media types. */
export const ACCEPT = [...opened, 'application/json', 'text/markdown'].join(',');

/** Open file's label: the endings it takes, in plain words. */
export const OPEN_LABEL = `Open a ${opened.slice(0, -1).join(', ')} or ${opened.at(-1)} file`;

// A file name as a shell argument: as it is when plain, else in double quotes.
const arg = (name) => (/^[\w.@+-]+$/.test(name) ? name : `"${name.replace(/(["\\$`])/g, '\\$1')}"`);

/** What the playground says of a file `name` it has no importer for (`why`, the table's `cli`): the command that imports it. */
export const useCli = (name, why) => `${name}: the playground cannot open it, as ${why}; import it with portable-doc import ${arg(name)} -o ${arg(`${stem(name)}.json`)}`;
