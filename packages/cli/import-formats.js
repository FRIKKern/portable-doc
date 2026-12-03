// SPDX-License-Identifier: Apache-2.0
// Every format portable-doc import reads, as one table: import, convert, MCP import, the playground
// and the docs site's Formats page all read it, so a format added here is on each of them. It imports
// no Node built-in, so the playground bundles it.
import { fromAsciiDoc, fromConfluence, fromDocBook, fromLatex, fromOpml, fromOrg, fromPlainText, fromQuarto, fromRst, fromWikitext } from '@portable-doc/text';

// A feed's root element, after a byte-order mark, the XML declaration, comments and a doctype.
const FEED_ROOT = /^﻿?\s*(?:(?:<\?[^<>]*\?>|<!--(?:(?!-->)[^])*-->|<!DOCTYPE[^<>[]*(?:\[[^\]]*\])?\s*>)\s*)*<(rss|feed)[\s/>]/i;

/**
 * One row per format: `id` (MCP import's format and convert's --from, or `from` when convert names it
 * otherwise), `name`, its file `ends` (no dot; the first names a file of it alone), `text` when import
 * tells it by the name alone (TEXT_ENDINGS), `sniff(text)` for an ending rows share (.xml: Confluence
 * by its ac: elements, DocBook and a feed by the root), `read(text)` its reader when that is a plain
 * { doc, notices } one, `uses` the importers behind a row without it, `browser` when the playground
 * opens it, `cli` the module that imports it when only Node can (a zip, a folder) and `folder` for a folder.
 */
export const INPUT_FORMATS = [
  { id: 'markdown', name: 'Markdown (GFM)', ends: ['md', 'markdown'], text: true, browser: true, uses: ['readMarkdown', 'fromMarkdown', 'fromOutliner'] },
  { id: 'html', name: 'HTML page', ends: ['html', 'htm'], text: true, browser: true, uses: ['readHtml', 'fromHtml'] },
  { id: 'notebook', from: 'ipynb', name: 'Jupyter notebook', ends: ['ipynb'], text: true, browser: true, uses: ['readNotebook'] },
  { id: 'asciidoc', name: 'AsciiDoc', ends: ['adoc', 'asciidoc'], text: true, browser: true, read: fromAsciiDoc },
  { id: 'rst', name: 'reStructuredText', ends: ['rst'], text: true, browser: true, read: fromRst },
  { id: 'mdx', name: 'MDX', ends: ['mdx'], text: true, browser: true, uses: ['readMdx'] },
  { id: 'csv', name: 'CSV table', ends: ['csv'], text: true, browser: true, uses: ['readCsv'] },
  { id: 'tsv', name: 'TSV table', ends: ['tsv'], text: true, browser: true, uses: ['readCsv'] },
  { id: 'org', name: 'Emacs Org', ends: ['org'], text: true, browser: true, read: fromOrg },
  { id: 'latex', name: 'LaTeX article', ends: ['tex'], text: true, browser: true, read: fromLatex },
  { id: 'confluence', name: 'Confluence storage format', ends: ['confluence', 'xml'], sniff: (text) => /<(?:ac|ri):[a-z]/i.test(text), browser: true, read: fromConfluence },
  { id: 'wikitext', name: 'MediaWiki page', ends: ['wiki', 'mediawiki'], text: true, browser: true, read: fromWikitext },
  { id: 'opml', name: 'OPML outline', ends: ['opml'], text: true, browser: true, read: fromOpml },
  { id: 'quarto', name: 'Quarto document', ends: ['qmd'], text: true, browser: true, read: fromQuarto },
  { id: 'text', name: 'Plain text note', ends: ['txt'], browser: true, read: fromPlainText },
  { id: 'docbook', name: 'DocBook 5', ends: ['dbk', 'xml'], sniff: (text) => !fromDocBook(text).failure, browser: true, read: fromDocBook },
  { id: 'epub', name: 'EPUB book', ends: ['epub'], cli: 'epub-import.js' },
  { id: 'docx', name: 'Word file', ends: ['docx'], cli: 'docx-import.js' },
  { id: 'xlsx', name: 'Excel workbook', ends: ['xlsx'], cli: 'xlsx-import.js' },
  { id: 'mhtml', name: 'MHTML web archive', ends: ['mhtml', 'mht'], cli: 'mhtml-import.js' },
  { id: 'enex', name: 'Evernote export', ends: ['enex'], cli: 'enex-import.js' },
  { id: 'textbundle', name: 'TextBundle or TextPack', ends: ['textbundle', 'textpack'], cli: 'textbundle-import.js' },
  { id: 'feed', name: 'RSS or Atom feed', ends: ['rss', 'atom', 'xml'], sniff: (text) => FEED_ROOT.test(text), cli: 'feed-import.js' },
  { id: 'joplin', name: 'Joplin export', ends: [], folder: true, cli: 'joplin-import.js' },
  { id: 'keep', name: 'Google Keep export', ends: [], folder: true, cli: 'keep-import.js' },
  { id: 'medium', name: 'Medium export', ends: [], folder: true, cli: 'medium-import.js' },
  { id: 'notion', name: 'Notion export', ends: [], folder: true, cli: 'import-notion.js' },
];

/** The rows the docs site's Formats page lists: each with a file ending. */
export const IMPORT_FORMATS = INPUT_FORMATS.filter((row) => row.ends.length);
/** The endings of the text formats importText tells by a file's name (any other file imports as Markdown). */
export const TEXT_ENDINGS = INPUT_FORMATS.filter((row) => row.text).flatMap((row) => row.ends.map((end) => `.${end}`));

/**
 * The row of `rows` (the table, or such as its rows read from text) `file` is in by its ending, in any
 * case: the one row with it, or for an ending several share the first whose sniff takes `text`;
 * undefined when none, which import reads as Markdown.
 */
export function inputFormatOf(file, text, rows = INPUT_FORMATS) {
  const end = /\.([^./\\]+)$/.exec(String(file ?? ''))?.[1].toLowerCase();
  const all = rows.filter((row) => row.ends.includes(end));
  return all.length > 1 ? all.find((row) => row.sniff?.(String(text ?? ''))) : all[0];
}
