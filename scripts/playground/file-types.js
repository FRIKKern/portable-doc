// Each file ending the playground opens, with the importer `portable-doc import` reads it by, as one
// table built from import's own (packages/cli/import-formats.js): Open file's accept list and the file
// way in (ways-in.js) both come from it. An ending whose importer needs Node is in the table as `cli`,
// and the playground names the command for it.
// Plain functions, so the tests run them without a browser.
import { readHtml, readMdx } from '@portable-doc/text';
import { csvDoc } from '../../packages/cli/csv-read.js';
import { INPUT_FORMATS, inputFormatOf } from '../../packages/cli/import-formats.js';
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

// The readers the playground has of its own, by the input table's id; a row with a `read` needs none.
const OWN = {
  markdown: { from: 'the Markdown', read: (text) => docFromMarkdown(text) },
  mdx: { from: 'the MDX', read: (text) => docFromMarkdown(text, MAX_DOC_BYTES, readMdx) },
  html: {
    from: 'the page',
    read: (text) => {
      const { blocks, notices, title } = readHtml(text);
      return docOfImport({ doc: { ...(title ? { title } : {}), blocks }, notices }, 'the page');
    },
  },
  ipynb: { from: 'the notebook', read: (text) => docFromNotebook(text) },
  csv: { from: 'the table', read: (text, name) => docOfImport(csvDoc(text, stem(name), /\.tsv$/i.test(name)), 'the table') },
};

/**
 * The table for the input `rows`: each entry's `ends` (lowercase, no dot; an ending only in the first
 * row that has it), `from` (what the status says the doc was made from) and `read(text, name)`, which
 * gives { text, blocks, notices } or { error } as docFromMarkdown does; `from` on its result, when there,
 * names what it was read as instead (a .xml file by its root: Confluence, DocBook, else Markdown, as on
 * the command line). JSON has no `read`: it goes in as it is. An entry with `cli` has no browser
 * importer (its reason why) and is not offered by Open file. An export folder has no entry.
 */
export function fileTypes(rows = INPUT_FORMATS) {
  const byRoot = (text, name) => {
    const row = inputFormatOf(name, text, rows);
    if (!row?.browser || !row.read) return { ...docFromMarkdown(text), from: 'the Markdown' };
    const out = row.read(text);
    // A reader that cannot read the file (a .dbk whose root is not DocBook's) says why, as the command line does.
    if (out.failure) return { error: out.failure.message.replace(/^./, (c) => c.toUpperCase()) };
    return { ...docOfImport(out, row.from), from: row.from };
  };
  const seen = new Set(['json']);
  const types = [{ ends: ['json'], from: 'JSON' }];
  for (const row of rows) {
    const ends = row.ends.filter((end) => !seen.has(end));
    ends.forEach((end) => seen.add(end));
    if (!ends.length || row.kind === 'folder') continue;
    if (row.browser && OWN[row.id]) types.push({ ends, ...OWN[row.id] });
    else if (row.browser && row.read) types.push({ ends, from: row.from, read: byRoot });
    else types.push({ ends, cli: row.cli ?? 'its importer needs the command line' });
  }
  return Object.freeze(types);
}

/** The playground's table, from import's. */
export const FILE_TYPES = fileTypes();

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
