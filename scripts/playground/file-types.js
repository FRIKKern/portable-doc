// Each file ending the playground opens, with the importer `portable-doc import` reads it by, as one
// table: Open file's accept list and the file way in (ways-in.js) both come from it. An ending whose
// importer needs Node is in the table as `cli`, and the playground names the command for it.
// Plain functions, so the tests run them without a browser.
import { fromAsciiDoc, fromConfluence, fromLatex, fromOrg, fromRst, fromWikitext, readHtml, readMdx } from '@portable-doc/text';
import { csvDoc } from '../../packages/cli/csv-read.js';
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
// Confluence storage format holds ac: or ri: elements; a .xml file without them is Markdown, as on the command line.
const CONFLUENCE = /<(?:ac|ri):[a-z]/i;

/**
 * The table: each entry's `ends` (lowercase, no dot), `from` (what the status says the doc was made
 * from) and `read(text, name)`, which gives { text, blocks, notices } or { error } as docFromMarkdown
 * does; `from` on its result, when there, names what it was read as instead. JSON has no `read`: it
 * goes in as it is. An entry with `cli` has no browser importer (its reason why) and is not offered by Open file.
 */
export const FILE_TYPES = Object.freeze([
  { ends: ['json'], from: 'JSON' },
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
  {
    ends: ['xml', 'confluence'],
    from: 'the Confluence page',
    read: (text) => (CONFLUENCE.test(text) ? docOfImport(fromConfluence(text), 'the Confluence page') : { ...docFromMarkdown(text), from: 'the Markdown' }),
  },
  { ends: ['epub', 'docx'], cli: 'it is a zip, which only the command line opens' },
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
