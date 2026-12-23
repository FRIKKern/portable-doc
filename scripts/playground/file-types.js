// Each file ending the playground opens, with the importer `portable-doc import` reads it by, as one
// table: Open file's accept list and the file way in (ways-in.js) both come from it. Past the endings
// it words its own way, every ending of import's table (packages/cli/import-formats.js) is in it, so an
// importer added there opens here too. An ending whose importer needs Node is in the table as `cli`,
// and the playground names the command for it.
// Plain functions, so the tests run them without a browser.
import { fromAsciiDoc, fromConfluence, fromLatex, fromOrg, fromRst, fromWikitext, readHtml, readMdx } from '@portable-doc/text';
import { csvDoc } from '../../packages/cli/csv-read.js';
import { mayBe, plainName, readName } from '../../packages/cli/file-names.js';
import { INPUT_FORMATS, askedRow, formatOf, namedRow, whyNotRead } from '../../packages/cli/import-formats.js';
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

// A file's own name, without its folder: a folder tells the format (nginx/default.conf), and never goes in a title.
const baseName = (name) => String(name).replace(/^.*[/\\]/, '');
// The name without its last ending, as the command line titles a CSV doc.
const stem = (name) => baseName(name).replace(/(.)\.[^.]*$/, '$1');

// The endings the playground words its own way. A .json file is read only when a row's root rule takes it (a
// Slack export's day); else its read gives undefined and it goes in as it is.
const OWN = [
  { ends: ['json'], from: 'JSON', read: (text, name) => (formatOf(name, text) ? readRow(text, name, INPUT_FORMATS) : undefined) },
  { ends: ['md', 'markdown'], from: 'the Markdown', read: (text) => docFromMarkdown(text) },
  { ends: ['mdx'], from: 'the MDX', read: (text) => docFromMarkdown(text, MAX_DOC_BYTES, readMdx) },
  {
    ends: ['html', 'htm'],
    from: 'the page',
    read: (text) => {
      const { blocks, notices, title } = readHtml(text);
      return docOfImport({ doc: { ...(title ? { title } : {}), blocks }, notices }, 'the page');
    },
  },
  { ends: ['ipynb'], from: 'the notebook', read: (text) => docFromNotebook(text) },
  { ends: ['org'], from: 'the Org file', read: (text) => docOfImport(fromOrg(text), 'the Org file') },
  { ends: ['tex'], from: 'the LaTeX', read: (text) => docOfImport(fromLatex(text), 'the LaTeX') },
  { ends: ['adoc', 'asciidoc'], from: 'the AsciiDoc', read: (text) => docOfImport(fromAsciiDoc(text), 'the AsciiDoc') },
  { ends: ['rst'], from: 'the reStructuredText', read: (text) => docOfImport(fromRst(text), 'the reStructuredText') },
  { ends: ['wiki', 'mediawiki'], from: 'the wikitext', read: (text) => docOfImport(fromWikitext(text), 'the wikitext') },
  { ends: ['csv', 'tsv'], from: 'the table', read: (text, name) => docOfImport(csvDoc(text, stem(name), /\.tsv$/i.test(name)), 'the table') },
  { ends: ['confluence'], from: 'the Confluence page', read: (text) => docOfImport(fromConfluence(text), 'the Confluence page') },
  { ends: ['epub', 'docx'], cli: 'it is a zip, which only the command line opens' },
];

const CLI_ONLY = 'only the command line reads it';
// What the status says a doc was made from for a row: the words of the entry for its own ending, else its name.
const said = (row) => OWN.find((type) => type.ends.includes(row.ends[0]))?.from ?? `the ${row.name}`;

/** A file by its row of `rows` (formatOf: its ending, and for .xml its root), as an entry's read gives it, with `from`; no row: Markdown. */
function readRow(text, name, rows) {
  const row = formatOf(name, text, rows);
  if (!row) return { ...docFromMarkdown(text), from: 'the Markdown' };
  if (!row.browser) return { error: cliWords(baseName(name), CLI_ONLY) };
  const out = row.read(text, { name: readName(baseName(name)) });
  return out.failure ? { error: out.failure.message } : { ...docOfImport(out, said(row)), from: said(row) };
}

/**
 * The table for `rows` of import's table: OWN, then each other ending of theirs, read by readRow when a
 * browser-safe row has it, else `cli`. Each entry's `ends` (lowercase, no dot), `from` (what the status
 * says the doc was made from) and `read(text, name)`, which gives { text, blocks, notices } or { error }
 * as docFromMarkdown does; `from` on its result, when there, names what it was read as instead. JSON no
 * row takes has no `read` result: it goes in as it is. An entry with `cli` has no browser importer (its reason why) and is not
 * offered by Open file.
 */
export function fileTypes(rows = INPUT_FORMATS) {
  const files = rows.filter((row) => !row.folder);
  const rest = [...new Set(files.flatMap((row) => row.ends))].filter((end) => !OWN.some((type) => type.ends.includes(end))).map((end) => {
    const browser = files.find((row) => row.browser && row.ends.includes(end));
    return browser ? { ends: [end], from: said(browser), read: (text, name) => readRow(text, name, files) } : { ends: [end], cli: CLI_ONLY };
  });
  return Object.freeze([...OWN, ...rest]);
}

/** The table for import's table as it is. */
export const FILE_TYPES = fileTypes();

const FILE_ROWS = INPUT_FORMATS.filter((row) => !row.folder);

/** Why a file is not opened, as the page says it, or '' when it is. */
export const notOpened = (name, text) => {
  const not = whyNotRead(name, text, FILE_ROWS);
  return not ? `${baseName(name)} is not opened: ${not.why}.${not.ordinary ? ' If it is ordinary text with no passwords or keys in it, give it a name that ends in .md.' : ''}` : '';
};

/** Whether a folder opened in the page reads a file: one of the table, or by a name that may be a settings file's. */
export const inFolder = (path) => { const type = fileTypeOf(path); return type ? !type.cli : mayBe(path); };

/**
 * The table's entry for a file by its text too: a name that may be a settings file's (sites-available/example.org), or one
 * that tells nothing alone; `type` else, its entry by its name.
 */
export const typeByText = (name, text, type) => {
  const row = askedRow(name, text, FILE_ROWS) ?? (type ? undefined : formatOf(name, text, FILE_ROWS));
  if (!row) return type;
  return { ends: [], from: said(row), read: (source, file) => readRow(source, file, FILE_ROWS) };
};

/** The table's entry for a file `name` by its usual name (Dockerfile) or its ending, in any case, or undefined when it has none. */
export function fileTypeOf(name) {
  const named = namedRow(name, FILE_ROWS);
  if (named) return named.browser ? { ends: [], from: said(named), read: (text, file) => readRow(text, file, FILE_ROWS) } : { ends: [], cli: CLI_ONLY };
  const end = /\.([^.]+)$/.exec(plainName(name))?.[1];
  return end === undefined ? undefined : FILE_TYPES.find((type) => type.ends.includes(end));
}

const opened = FILE_TYPES.filter((type) => !type.cli).flatMap((type) => type.ends.map((end) => `.${end}`));

/** Open file's accept list: every ending with a browser importer, then the JSON and Markdown media types. */
export const ACCEPT = [...opened, 'application/json', 'text/markdown'].join(',');

/** Open file's label: the endings it takes, in plain words. */
export const OPEN_LABEL = `Open a ${opened.slice(0, -1).join(', ')} or ${opened.at(-1)} file`;

// A file name as a shell argument: as it is when plain, else in double quotes.
const arg = (name) => (/^[\w.@+-]+$/.test(name) ? name : `"${name.replace(/(["\\$`])/g, '\\$1')}"`);

// The playground's words for a file `name` it has no importer for, past its name: why, and the command that imports it.
const cliWords = (name, why) => `the playground cannot open it, as ${why}; import it with portable-doc import ${arg(name)} -o ${arg(`${stem(name)}.json`)}`;

/** What the playground says of a file `name` it has no importer for (`why`, the table's `cli`): the command that imports it. */
export const useCli = (name, why) => `${name}: ${cliWords(name, why)}`;
