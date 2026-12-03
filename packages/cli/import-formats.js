// SPDX-License-Identifier: Apache-2.0
// Every format portable-doc reads, as one table: import (importText and the docs site's Formats page),
// convert's --from, MCP import's formats and the playground's file types all come from it, so a row
// added here is reachable from each of them with no other edit. No node: import, so the playground
// bundles it.

import { fromAsciiDoc, fromConfluence, fromDocBook, fromLatex, fromOpml, fromOrg, fromPlainText, fromRst, fromWikitext } from '@portable-doc/text';

// What may come before an XML file's root element: a BOM, <?xml?>, comments and a DOCTYPE.
const PROLOG = String.raw`^﻿?\s*(?:(?:<\?[^<>]*\?>|<!--(?:(?!-->)[^])*-->|<!DOCTYPE[^<>[]*(?:\[[^\]]*\])?\s*>)\s*)*`;
/** A feed's root: <rss> or <feed>. */
export const FEED_ROOT = new RegExp(`${PROLOG}<(rss|feed)[\\s/>]`, 'i');
const DOCBOOK_ROOT = new RegExp(`${PROLOG}<(?:[\\w.-]+:)?(?:article|book|chapter|section)[\\s/>]`, 'i');
const CONFLUENCE = /<(?:ac|ri):[a-z]/i;

/**
 * One row per format: `id` (convert's --from name, MCP import's format unless `mcp` names them, as
 * { name: ending }), `name`, `ends` (no dot), `kind` ('text': one doc from the file's text; 'file':
 * a file only the command line reads; 'folder': an export folder, import only), `importer` (the
 * functions that read it), `text` when import tells it by the name alone in a folder, `browser` when
 * the playground opens it, `read(text)` ({ doc, notices } or { failure }) when the table holds
 * its reader (else import and the playground each have their own, by id), `from` (the playground's
 * words for it), `cli` (why the playground cannot open it) and `root` ({ ends, test }: on those
 * endings the row is the file's only when test(text) holds, so .xml goes to Confluence, DocBook or a feed).
 */
export const INPUT_FORMATS = Object.freeze([
  { id: 'markdown', name: 'Markdown (GFM)', ends: ['md', 'markdown'], kind: 'text', text: true, browser: true, importer: ['fromMarkdown', 'readMarkdown', 'fromOutliner'] },
  { id: 'html', name: 'HTML page', ends: ['html', 'htm'], kind: 'text', text: true, browser: true, importer: ['fromHtml', 'readHtml'] },
  { id: 'ipynb', name: 'Jupyter notebook', ends: ['ipynb'], kind: 'text', text: true, browser: true, importer: ['readNotebook'], mcp: { notebook: 'ipynb' } },
  { id: 'asciidoc', name: 'AsciiDoc', ends: ['adoc', 'asciidoc'], kind: 'text', text: true, browser: true, importer: ['fromAsciiDoc'], read: fromAsciiDoc, from: 'the AsciiDoc' },
  { id: 'rst', name: 'reStructuredText', ends: ['rst'], kind: 'text', text: true, browser: true, importer: ['fromRst'], read: fromRst, from: 'the reStructuredText' },
  { id: 'mdx', name: 'MDX', ends: ['mdx'], kind: 'text', text: true, browser: true, importer: ['readMdx'] },
  { id: 'csv', name: 'CSV or TSV table', ends: ['csv', 'tsv'], kind: 'text', text: true, browser: true, importer: ['readCsv'], mcp: { csv: 'csv', tsv: 'tsv' } },
  { id: 'org', name: 'Emacs Org', ends: ['org'], kind: 'text', text: true, browser: true, importer: ['fromOrg'], read: fromOrg, from: 'the Org file' },
  { id: 'latex', name: 'LaTeX article', ends: ['tex'], kind: 'text', text: true, browser: true, importer: ['fromLatex'], read: fromLatex, from: 'the LaTeX' },
  { id: 'confluence', name: 'Confluence storage format', ends: ['confluence', 'xml'], kind: 'text', browser: true, importer: ['fromConfluence'], read: fromConfluence, from: 'the Confluence page', root: { ends: ['confluence', 'xml'], test: (text) => CONFLUENCE.test(text) } },
  { id: 'wikitext', name: 'MediaWiki page', ends: ['wiki', 'mediawiki'], kind: 'text', text: true, browser: true, importer: ['fromWikitext'], read: fromWikitext, from: 'the wikitext' },
  { id: 'opml', name: 'OPML outline', ends: ['opml'], kind: 'text', text: true, browser: true, importer: ['fromOpml'], read: fromOpml, from: 'the OPML outline' },
  { id: 'docbook', name: 'DocBook 5', ends: ['dbk', 'xml'], kind: 'text', browser: true, importer: ['fromDocBook'], read: fromDocBook, from: 'the DocBook', root: { ends: ['xml'], test: (text) => DOCBOOK_ROOT.test(text) } },
  { id: 'text', name: 'Plain text note', ends: ['txt'], kind: 'text', browser: true, importer: ['fromPlainText'], read: fromPlainText, from: 'the plain text' },
  { id: 'epub', name: 'EPUB book', ends: ['epub'], kind: 'file', importer: ['runEpub'], cli: 'it is a zip, which only the command line opens' },
  { id: 'docx', name: 'Word file', ends: ['docx'], kind: 'file', importer: ['runDocx'], cli: 'it is a zip, which only the command line opens' },
  { id: 'enex', name: 'Evernote export', ends: ['enex'], kind: 'file', importer: ['runEnex'], cli: 'it holds many notes, a doc each, which only the command line writes' },
  { id: 'textbundle', name: 'TextBundle or TextPack', ends: ['textbundle', 'textpack'], kind: 'file', importer: ['runTextBundle'], cli: 'it is a folder or zip, which only the command line opens' },
  { id: 'mhtml', name: 'MHTML web archive', ends: ['mhtml', 'mht'], kind: 'file', importer: ['runMhtml'], cli: 'it is a web archive, which only the command line opens' },
  { id: 'feed', name: 'RSS or Atom feed', ends: ['rss', 'atom', 'xml'], kind: 'file', importer: ['runFeed'], cli: 'it holds many entries, a doc each, which only the command line writes', root: { ends: ['xml'], test: (text) => FEED_ROOT.test(text) } },
  { id: 'notion', name: 'Notion export folder', ends: [], kind: 'folder', importer: ['notionDoc'] },
  { id: 'joplin', name: 'Joplin RAW export folder', ends: [], kind: 'folder', importer: ['runJoplin'] },
  { id: 'keep', name: 'Google Keep export folder', ends: [], kind: 'folder', importer: ['runKeep'] },
  { id: 'medium', name: 'Medium export folder', ends: [], kind: 'folder', importer: ['runMedium'] },
]);

/** The lowercase ending of a file name, without its dot, or undefined. */
export const endingOf = (name) => /\.([^./\\]+)$/.exec(String(name ?? ''))?.[1].toLowerCase();

/** The row a file `name` with `text` is read as: the first row with its ending whose root, if it has one there, holds; else undefined (Markdown). */
export function inputFormatOf(name, text, rows = INPUT_FORMATS) {
  const end = endingOf(name);
  if (end === undefined) return undefined;
  return rows.find((row) => row.ends.includes(end) && (!row.root?.ends.includes(end) || (typeof text === 'string' && row.root.test(text))));
}

/** MCP import's formats: each text row's names (`mcp`, else its id) with the ending importText reads it by. */
export const mcpFormats = (rows = INPUT_FORMATS) => Object.fromEntries(rows.filter((row) => row.kind === 'text').flatMap((row) => Object.entries(row.mcp ?? { [row.id]: row.ends[0] }).map(([name, ext]) => [name, { ext }])));

/** Convert's --from formats: each text or file row's id with its endings (dotted), then json (a doc, not imported). */
export const convertFormats = (rows = INPUT_FORMATS) => ({ ...Object.fromEntries(rows.filter((row) => row.kind !== 'folder').map((row) => [row.id, row.ends.map((end) => `.${end}`)])), json: ['.json'] });
