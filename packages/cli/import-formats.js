// SPDX-License-Identifier: Apache-2.0
// Every format portable-doc import reads, one row each, and the one place that lists them: import tells
// a file by this table, convert's --from names come from it, the MCP import tool offers each row it can
// read from text, and the playground opens each browser-safe row. A row added here is in all four.
// Nothing here imports a node: module, so the playground bundles it; a row whose importer needs Node
// names its module and functions instead, and import loads them only when a file needs them.
import { fromAsciiDoc, fromBBCode, fromBibtex, fromCanvas, fromConfluence, fromDita, fromDocBook, fromDokuWiki, fromGemtext, fromJira, fromLatex, fromOpenApi, fromOpml, fromOrg, fromOutliner, fromPlainText, fromQuarto, fromRst, fromRtf, fromTypst, fromWikitext, fromZim, htmlMeta, importMeta, isOutliner, readHtml, readMarkdown, readMdx } from '@portable-doc/text';
import { csvDoc } from './csv-read.js';
import { readNotebook } from './notebook-read.js';

/** A .xml file whose root element, past any prolog, is <rss> or <feed>: a feed. */
export const FEED_ROOT = /^﻿?\s*(?:(?:<\?[^<>]*\?>|<!--(?:(?!-->)[^])*-->|<!DOCTYPE[^<>[]*(?:\[[^\]]*\])?\s*>)\s*)*<(rss|feed)[\s/>]/i;
// Confluence storage format holds ac: or ri: elements.
const CONFLUENCE = /<(?:ac|ri):[a-z]/i;
// A Zim wiki page opens with its Content-Type header line; any other .txt is a plain text note.
const ZIM = /^\uFEFF?Content-Type:[ \t]*text\/x-zim-wiki[ \t]*(?:\r?\n|\r|$)/i;
// A file name without its folder and last ending, as a CSV doc's title.
/** A .txt file under a data/pages/ folder is a DokuWiki page: its id, the path below that folder (ns/page.txt as ns:page); else undefined. */
export const dokuPage = (name) => /(?:^|[/\\])data[/\\]pages[/\\](.+)\.txt$/i.exec(String(name ?? ''))?.[1].split(/[/\\]/).join(':');
/**
 * An OpenAPI 3 description: JSON whose root object has an openapi key starting 3. A nested openapi key,
 * or any other JSON (a doc, an export another importer reads), is not one.
 */
export function isOpenApi(text) {
  const s = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  if (!/^\s*\{/.test(s) || !/"openapi"\s*:\s*"3\./.test(s)) return false;
  try {
    const root = JSON.parse(s);
    return typeof root?.openapi === 'string' && root.openapi.startsWith('3.');
  } catch {
    return false;
  }
}
const stem = (name) => String(name ?? '').replace(/^.*[/\\]/, '').replace(/(.)\.[^.]*$/, '$1');

/**
 * A Markdown (with `mdx`, MDX) note as { doc, notices }: its front matter's title and meta on the doc.
 * A Logseq or Roam page (isOutliner, or any with `outliner`) reads as fromOutliner reads it.
 */
export function markdownDoc(text, { mdx = false, outliner = false, limits } = {}) {
  if (!mdx && (outliner || isOutliner(text))) return fromOutliner(text, limits);
  const { blocks, notices, front } = (mdx ? readMdx : readMarkdown)(text, limits);
  if (front && !front.keys) notices.unshift({ code: 'front_matter_kept', path: '/blocks/0', line: 1, lines: front.lines, fix: 'write each key as key: plain text' });
  const { title, ...meta } = front?.keys ?? {};
  return { doc: importMeta({ ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks }), notices };
}

/** An HTML page as { doc, notices }: readHtml (all of the page with `wholePage`, on `limits`, readHtml's or a meter), its <title> the title, its head's lang, author, date and keywords the meta. */
export function htmlDoc(text, { wholePage = false, limits } = {}) {
  const { blocks, notices, title } = readHtml(text, { wholePage, limits });
  const meta = htmlMeta(text);
  return { doc: importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks }), notices };
}

/**
 * The table. Each row: `id` (the MCP import tool's format name, and convert's --from name unless `from`
 * says another), `name`, `ends` (lowercase, no dot; the first is the row's own, shared only with a row that
 * has a root rule),
 * `text` when import tells it by the name alone (TEXT_ENDINGS), and one of:
 * - `read(text, { name, wholePage, allCells, outliner, images, limits })`, giving { doc, notices } (a
 *   notebook's with `images`) or { failure }; `browser` says it needs no Node, so the playground opens it;
 * - `module`, `is` and `run`: the file in packages/cli and its two functions, for a file Node must read
 *   (a zip, a feed it streams) or, with `folder`, a folder of notes; `owns`, the flags only it takes.
 * `root(text, end)`, when there, must hold for a file to be this row: how a shared ending (.xml for a
 * feed, Confluence or DocBook, .txt for a Zim page) is told apart; a row whose root rule takes the text wins
 * its ending over one with none. A file no row takes imports as Markdown.
 */
export const INPUT_FORMATS = Object.freeze([
  { id: 'markdown', name: 'Markdown (GFM)', ends: ['md', 'markdown'], text: true, browser: true, read: (text, { outliner, limits } = {}) => markdownDoc(text, { outliner, limits }) },
  { id: 'html', name: 'HTML page', ends: ['html', 'htm'], text: true, browser: true, read: (text, { wholePage } = {}) => htmlDoc(text, { wholePage }) },
  { id: 'notebook', from: 'ipynb', name: 'Jupyter notebook', ends: ['ipynb'], text: true, browser: true, read: (text, { images, allCells } = {}) => readNotebook(text, { images, allCells }) },
  { id: 'asciidoc', name: 'AsciiDoc', ends: ['adoc', 'asciidoc'], text: true, browser: true, read: (text) => fromAsciiDoc(text) },
  { id: 'rst', name: 'reStructuredText', ends: ['rst'], text: true, browser: true, read: (text) => fromRst(text) },
  { id: 'mdx', name: 'MDX', ends: ['mdx'], text: true, browser: true, read: (text, { limits } = {}) => markdownDoc(text, { mdx: true, limits }) },
  { id: 'csv', name: 'CSV table', ends: ['csv'], text: true, browser: true, read: (text, { name } = {}) => csvDoc(text, stem(name)) },
  { id: 'tsv', name: 'TSV table', ends: ['tsv'], text: true, browser: true, read: (text, { name } = {}) => csvDoc(text, stem(name), true) },
  { id: 'org', name: 'Emacs Org', ends: ['org'], text: true, browser: true, read: (text) => fromOrg(text) },
  { id: 'latex', name: 'LaTeX article', ends: ['tex'], text: true, browser: true, read: (text) => fromLatex(text) },
  { id: 'feed', name: 'RSS or Atom feed', ends: ['rss', 'atom', 'xml'], root: (text, end) => end !== 'xml' || FEED_ROOT.test(text), module: 'feed-import.js', is: 'isFeed', run: 'runFeed' },
  { id: 'confluence', name: 'Confluence storage format', ends: ['confluence', 'xml'], root: (text) => CONFLUENCE.test(text), browser: true, read: (text) => fromConfluence(text) },
  { id: 'wikitext', name: 'MediaWiki page', ends: ['wiki', 'mediawiki'], text: true, browser: true, read: (text) => fromWikitext(text) },
  { id: 'opml', name: 'OPML outline', ends: ['opml'], text: true, browser: true, read: (text) => fromOpml(text) },
  { id: 'quarto', name: 'Quarto document', ends: ['qmd'], text: true, browser: true, read: (text) => fromQuarto(text) },
  // A .xml file whose root is not DocBook's is another row's, or Markdown; a .dbk file that is not DocBook fails.
  { id: 'docbook', name: 'DocBook 5', ends: ['dbk', 'xml'], root: (text, end) => end === 'dbk' || !fromDocBook(text).failure, browser: true, read: (text) => fromDocBook(text) },
  { id: 'text', name: 'Plain text note', ends: ['txt'], browser: true, read: (text, { name } = {}) => (dokuPage(name) ? fromDokuWiki(text, undefined, { page: dokuPage(name) }) : fromPlainText(text)) },
  { id: 'zim', name: 'Zim wiki page', ends: ['txt'], root: (text) => ZIM.test(text), browser: true, read: (text, { name, limits } = {}) => fromZim(text, limits, { page: name === undefined ? undefined : stem(name) }) },
  { id: 'rtf', name: 'RTF document', ends: ['rtf'], text: true, browser: true, read: (text, { limits } = {}) => fromRtf(text, limits) },
  { id: 'bibtex', name: 'BibTeX references', ends: ['bib'], text: true, browser: true, read: (text, { limits } = {}) => fromBibtex(text, limits) },
  { id: 'bbcode', name: 'BBCode forum post', ends: ['bbcode', 'bb'], text: true, browser: true, read: (text, { limits } = {}) => fromBBCode(text, limits) },
  { id: 'jira', name: 'Jira wiki markup', ends: ['jira'], text: true, browser: true, read: (text, { limits } = {}) => fromJira(text, limits) },
  { id: 'gemtext', name: 'Gemini gemtext page', ends: ['gmi', 'gemini'], text: true, browser: true, read: (text, { limits } = {}) => fromGemtext(text, limits) },
  { id: 'canvas', name: 'Obsidian JSON Canvas', ends: ['canvas'], text: true, browser: true, read: (text, { name, limits } = {}) => fromCanvas(text, limits, { title: stem(name) }) },
  // Only a .json file whose root is OpenAPI 3; any other .json is a doc or another importer's. Not `text`:
  // diff and a folder convert would take every doc's .json.
  { id: 'openapi', name: 'OpenAPI 3 description', ends: ['json'], root: (text) => isOpenApi(text), browser: true, read: (text, { limits } = {}) => fromOpenApi(text, limits) },
  { id: 'typst', name: 'Typst document', ends: ['typ'], text: true, browser: true, read: (text, { limits } = {}) => fromTypst(text, limits) },
  { id: 'dita', name: 'DITA topic', ends: ['dita'], text: true, browser: true, read: (text, { limits } = {}) => fromDita(text, limits) },
  { id: 'epub', name: 'EPUB book', ends: ['epub'], module: 'epub-import.js', is: 'isEpub', run: 'runEpub', owns: { flags: ['split'], said: '--split goes with an EPUB book' } },
  { id: 'docx', name: 'Word file', ends: ['docx'], module: 'docx-import.js', is: 'isDocx', run: 'runDocx' },
  { id: 'odt', name: 'OpenDocument text', ends: ['odt'], module: 'odt-import.js', is: 'isOdt', run: 'runOdt' },
  { id: 'xlsx', name: 'Excel workbook', ends: ['xlsx'], module: 'xlsx-import.js', is: 'isXlsx', run: 'runXlsx', owns: { flags: ['sheet', 'allSheets', 'noHead'], said: '--sheet, --all-sheets and --no-head go with an Excel .xlsx workbook' } },
  { id: 'pptx', name: 'PowerPoint deck', ends: ['pptx'], module: 'pptx-import.js', is: 'isPptx', run: 'runPptx', owns: { flags: ['hidden'], said: '--hidden goes with a PowerPoint .pptx deck' } },
  { id: 'mhtml', name: 'MHTML web archive', ends: ['mhtml', 'mht'], module: 'mhtml-import.js', is: 'isMhtml', run: 'runMhtml' },
  { id: 'enex', name: 'Evernote export', ends: ['enex'], module: 'enex-import.js', is: 'isEnex', run: 'runEnex' },
  { id: 'bear', name: 'Bear backup', ends: ['bear2bk'], module: 'bear-import.js', is: 'isBear', run: 'runBear' },
  { id: 'textbundle', name: 'TextBundle or TextPack', ends: ['textbundle', 'textpack'], module: 'textbundle-import.js', is: 'isTextBundle', run: 'runTextBundle' },
  { id: 'scrivener', name: 'Scrivener project (.scriv)', ends: [], folder: true, module: 'scrivener-import.js', is: 'isScrivener', run: 'runScrivener', owns: { flags: ['research'], said: '--research goes with a Scrivener .scriv project' } },
  { id: 'sidebar-site', name: 'Docsify or VuePress site', ends: [], folder: true, module: 'sidebar-site-import.js', is: 'isSidebarSite', run: 'runSidebarSite' },
  { id: 'github-wiki', name: 'GitHub or GitLab wiki clone', ends: [], folder: true, module: 'github-wiki-import.js', is: 'isWiki', run: 'runWiki' },
  { id: 'joplin', name: 'Joplin export folder', ends: [], folder: true, module: 'joplin-import.js', is: 'isJoplin', run: 'runJoplin' },
  { id: 'keep', name: 'Google Keep export folder', ends: [], folder: true, module: 'keep-import.js', is: 'isKeep', run: 'runKeep' },
  { id: 'zettel', name: 'Zettelkasten folder', ends: [], folder: true, module: 'zettel-import.js', is: 'isZettel', run: 'runZettel', owns: { flags: ['keepIds', 'keepWikilinks'], said: '--keep-ids and --keep-wikilinks go with a Zettelkasten folder' } },
  { id: 'medium', name: 'Medium export folder', ends: [], folder: true, module: 'medium-import.js', is: 'isMedium', run: 'runMedium', owns: { flags: ['drafts'], said: '--drafts goes with a Medium export folder' } },
  // A Notion export is a folder of notes; import's folder walk reads it (import-notion.js).
  { id: 'notion', name: 'Notion export folder', ends: [], folder: true },
]);

/** The rows read from text alone: what MCP import offers and import's importText reads. */
export const TEXT_READS = INPUT_FORMATS.filter((row) => row.read);

/** A file name's last ending, lowercase with no dot ('' for none); a folder's trailing slash is passed over. */
export const endingOf = (name) => /\.([^./\\]+)[/\\]?$/.exec(String(name ?? ''))?.[1].toLowerCase() ?? '';

/** The first row of `rows` (no folder row) that has `name`'s ending and a root rule that takes `text`, else the first with that ending and no root rule; undefined when none. */
export function formatOf(name, text = '', rows = INPUT_FORMATS) {
  const end = endingOf(name);
  const fits = rows.filter((row) => !row.folder && row.ends.includes(end));
  return fits.find((row) => row.root && row.root(text, end)) ?? fits.find((row) => !row.root);
}
