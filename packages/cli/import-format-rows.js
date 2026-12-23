// SPDX-License-Identifier: Apache-2.0
// Import's table from its format files: each file's `format`, checked, in `order` (then by id). The
// files are found by import-format-files.js under Node and by the playground's build in the browser;
// both hand them here, so the two tables are the same. Nothing here imports a node: module.

import { lastCheck } from '@portable-doc/text/url-mask';

// What keeps people's own words, or a schema's examples, as written. Every other format, a new one too, goes through the
// last check: no password of an address and nothing with the shape of a key is in its doc, whatever its importer does.
// A read marked `ownRules` (hides-keys.js) has rules of its own, and is taken as it is.
const AS_WRITTEN = new Set(
  (
    'asciidoc asyncapi avro bbcode bear bibtex bundle canvas chat-export confluence confluence-html creole csv ' +
    'dita djot docbook docx enex epub feed fountain gemtext github-wiki graphql haddock html jats jira joplin ' +
    'jsonschema keep latex man markdown markua marp mdx medium mhtml moinmoin muse norg notebook notion odt ' +
    'openapi openrpc opml org pandoc-json pmwiki pod pptx proto quarto rdoc rst rtf scrivener sidebar-site slack ' +
    'sql srt tei text textbundle textile tsv twiki txt2tags typst vimwiki vtt wikitext xlsx xwiki zettel zim'
  ).split(' '),
);

// A format's read with the last check after it, marked as one that hides secrets (hides-keys.js): one for each read, so
// the table is the same however often it is made.
const checked = new WeakMap();
function withLastCheck(read) {
  if (!checked.has(read)) checked.set(read, Object.assign((text, options) => lastCheck(read(text, options)), { hides: true }));
  return checked.get(read);
}

const ID = /^[a-z0-9][a-z0-9-]*$/;
const KEYS = new Set(['order', 'id', 'from', 'name', 'ends', 'names', 'text', 'browser', 'root', 'read', 'module', 'is', 'run', 'owns', 'folder', 'help', 'sample']);

/**
 * The rows of `files`, [file name, module] pairs, as import's table: each module's `format`, frozen, in
 * `order` and then by id. A file that is not one format named for its id, with an order, a name, its
 * endings and (but a folder format) a way to read, throws naming the file.
 */
export function formatRows(files) {
  const rows = files.map(([file, module]) => {
    const row = module?.format;
    const fail = (why) => {
      throw new Error(`${file}: ${why}`);
    };
    if (!row || typeof row !== 'object') fail('exports no format');
    const extra = Object.keys(module).filter((key) => key !== 'format');
    if (extra.length) fail(`exports ${extra.join(', ')} besides its format; keep helpers in a module of their own`);
    if (!ID.test(row.id ?? '')) fail('format.id is lowercase letters, digits and hyphens');
    if (file.replace(/^.*[/\\]/, '') !== `${row.id}.js`) fail(`a format file is named for its id: ${row.id}.js`);
    if (!Number.isFinite(row.order)) fail('format.order is a number: where it sits in the table, which picks among formats sharing an ending');
    if (typeof row.name !== 'string' || !row.name) fail('format.name says what the format is, in words');
    if (!Array.isArray(row.ends) || row.ends.some((end) => typeof end !== 'string' || end !== end.toLowerCase() || end.startsWith('.'))) fail('format.ends lists its endings, lowercase with no dot');
    if (row.folder ? row.ends.length : !row.ends.length) fail(row.folder ? 'a folder format has no endings' : 'format.ends names at least one ending');
    if (row.names !== undefined && (row.folder || !Array.isArray(row.names) || row.names.some((n) => typeof n !== 'string' || !n || n !== n.toLowerCase() || /[/\\]/.test(n)))) {
      fail(row.folder ? 'a folder format has no file names' : 'format.names lists exact file names, lowercase with no path');
    }
    if (!row.folder && typeof row.read !== 'function' && !(row.module && row.is && row.run)) fail('format reads a file: `read`, or `module`, `is` and `run` for one Node reads');
    const unknown = Object.keys(row).filter((key) => !KEYS.has(key));
    if (unknown.length) fail(`format has keys import's table does not know: ${unknown.join(', ')}`);
    if (typeof row.read !== 'function' || AS_WRITTEN.has(row.id) || row.read.ownRules) return Object.freeze(row);
    return Object.freeze({ ...row, read: withLastCheck(row.read) });
  });
  rows.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.id)) throw new Error(`two format files give the id ${row.id}`);
    seen.add(row.id);
  }
  return Object.freeze(rows);
}
