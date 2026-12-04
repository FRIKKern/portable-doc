// SPDX-License-Identifier: Apache-2.0
// The output formats: one row each, read by `portable-doc render --format` (its check, usage and
// completion) and by the MCP render tool (its enum, check and description), so a writer added
// here is in both with no other edit; one written as text by @portable-doc/text goes in
// text-formats.js, which the playground's tabs read too. formats-table.test.mjs holds every registered writer to a row.
import { toBBCode, toChatMessages, toChunks, toDita, toDocBook, toJira, toMjml, toOpml, toRevealJs, toRtf, toSlackBlocks, toSsml, toTextile, toTypst } from '@portable-doc/text';
import { toDocx } from './docx.js';
import { toIpynb } from './notebook-export.js';
import { toOdt } from './odt.js';
import { toPptx } from './pptx.js';
import { TEXT_FORMATS } from './text-formats.js';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * Each row: `name` (the --format and MCP format value), `writer` (the package and export it runs), `about` (what it is, for both helps), `key`
 * (the MCP reply's key for it), `ending` (its file ending; a text row's is its `file`), `binary` (a file: the CLI needs -o, MCP gives it as base64 with its
 * bytes), `mcp` (it may run in the MCP server: it reads no file and fetches nothing), `options` (the
 * MCP render arguments it takes besides doc, format and section), `flags` (the render flags it
 * takes besides --format, --section, -o and --force), `write(doc, o)` (the value under `key`;
 * docx gives { data, notes }; o holds name, manSection, language, maxWords, bbcodeFlavor and base from the CLI) and
 * `print` (that value as the CLI prints it, when it is not the value itself). html, markdown and
 * text are written where their many options are read: commands/render.js and mcp/local.js; slides by
 * commands/render.js through slides.js.
 */
export const FORMATS = [
  {
    name: 'html', writer: '@portable-doc/react renderPortableDocument', about: "the reader's HTML", key: 'html', ending: 'html', mcp: true, options: ['standalone'],
    flags: ['--standalone', '--template', '--social', '--base-url', '--heading-ids', '--wikilinks'],
    write: null, print: (html) => `<div class="bp-paper-surface">${html}</div>\n`,
  },
  // markdown, text, email, latex, confluence, man, wikitext, rst, org and asciidoc: text-formats.js.
  ...TEXT_FORMATS,
  {
    // Not a playground tab yet, so its row is here rather than in text-formats.js.
    name: 'docbook', writer: '@portable-doc/text toDocBook', about: 'a DocBook 5 article for DocBook XSL, Oxygen and publishing pipelines', key: 'docbook', ending: 'xml', mcp: true, options: [], flags: [],
    write: (doc) => toDocBook(doc),
  },
  {
    // For outliners: headings, lists, notes, links and checked items as nested outlines.
    name: 'opml', writer: '@portable-doc/text toOpml', about: 'an OPML outline for Workflowy, Dynalist, OmniOutliner and other outliners', key: 'opml', ending: 'opml', mcp: true, options: [], flags: [],
    write: (doc) => toOpml(doc),
  },
  {
    // Not a playground tab yet.
    name: 'jira', writer: '@portable-doc/text toJira', about: 'Jira wiki markup to paste into an issue or a comment', key: 'jira', ending: 'txt', mcp: true, options: [], flags: [],
    write: (doc) => toJira(doc),
  },
  {
    // Not a playground tab yet. An image is a path Typst reads beside the .typ file; nothing is read here.
    name: 'typst', writer: '@portable-doc/text toTypst', about: 'Typst markup for papers and reports, to compile with typst compile', key: 'typst', ending: 'typ', mcp: true, options: [], flags: [],
    write: (doc) => toTypst(doc),
  },
  {
    // A topic for DITA-OT; not a playground tab yet.
    name: 'dita', writer: '@portable-doc/text toDita', about: 'a DITA topic for DITA-OT and other DITA publishing tools', key: 'dita', ending: 'dita', mcp: true, options: [], flags: [],
    write: (doc) => toDita(doc),
  },
  {
    // Not a playground tab yet.
    name: 'textile', writer: '@portable-doc/text toTextile', about: 'Textile for Redmine issues and wikis and other Textile wikis', key: 'textile', ending: 'textile', mcp: true, options: [], flags: [],
    write: (doc) => toTextile(doc),
  },
  {
    // Not a playground tab yet. MCP writes the default flavour, phpBB's.
    name: 'bbcode', writer: '@portable-doc/text toBBCode', about: 'BBCode for phpBB, vBulletin, Steam and game forums', key: 'bbcode', ending: 'txt', mcp: true, options: [], flags: ['--bbcode-flavor'],
    write: (doc, o = {}) => toBBCode(doc, { flavor: o.bbcodeFlavor ?? 'phpbb' }),
  },
  {
    // Not a playground tab yet. Text, not a zip: no picture is embedded, so it reads no file.
    name: 'rtf', writer: '@portable-doc/text toRtf', about: 'Rich Text Format for WordPad, TextEdit and any word processor', key: 'rtf', ending: 'rtf', mcp: true, options: [], flags: [],
    write: (doc) => toRtf(doc),
  },
  {
    // For text-to-speech; not a playground tab yet.
    name: 'ssml', writer: '@portable-doc/text toSsml', about: 'SSML for text-to-speech services such as Azure, Google and Polly', key: 'ssml', ending: 'ssml', mcp: true, options: [], flags: [],
    write: (doc) => toSsml(doc),
  },
  {
    // Not a playground tab yet. Nothing is fetched: an image keeps its address for the mail app to load.
    name: 'mjml', writer: '@portable-doc/text toMjml', about: 'MJML for newsletters, which mjml and email platforms compile to responsive email', key: 'mjml', ending: 'mjml', mcp: true, options: [], flags: [],
    write: (doc) => toMjml(doc),
  },
  {
    // Not a playground tab yet. MCP writes the <div class="slides"> fragment; nothing is fetched.
    name: 'revealjs', writer: '@portable-doc/text toRevealJs', about: 'reveal.js slides, a section per top-level section and vertical slides for subsections, with speaker notes', key: 'html', ending: 'html', mcp: true, options: [], flags: ['--standalone', '--fragments'],
    write: (doc, o = {}) => toRevealJs(doc, { standalone: o.standalone === true, fragments: o.fragments === true }),
  },
  {
    // With no base folder nothing is read: a local image is its alt text, named in notes.
    name: 'docx', writer: '@portable-doc/cli toDocx', about: 'a Word file', key: 'docx', ending: 'docx', binary: true, mcp: true, options: ['omit_types'], flags: [],
    write: (doc, o = {}) => toDocx(doc, o.base === undefined ? { files: false } : { base: o.base }),
  },
  {
    // The OpenDocument schema, not the Word one; with no base folder nothing is read: a local image is its alt text.
    name: 'odt', writer: '@portable-doc/cli toOdt', about: 'an OpenDocument Text file for LibreOffice', key: 'odt', ending: 'odt', binary: true, mcp: true, options: [], flags: [],
    write: (doc, o = {}) => toOdt(doc, o.base === undefined ? { files: false } : { base: o.base }),
  },
  { name: 'ipynb', writer: '@portable-doc/cli toIpynb', about: 'a Jupyter notebook', key: 'ipynb', ending: 'ipynb', mcp: true, options: [], flags: ['--language'], write: (doc, o = {}) => toIpynb(doc, { language: o.language }) },
  {
    name: 'slack-blocks', writer: '@portable-doc/text toSlackBlocks', about: 'Slack Block Kit messages as JSON, for a bot to send; nothing is sent', key: 'slack_blocks', ending: 'json', mcp: true, options: [], flags: [],
    write: (doc) => toSlackBlocks(doc), print: json,
  },
  {
    name: 'slack', writer: '@portable-doc/text toChatMessages', about: 'Slack mrkdwn chat messages, each under 4000 characters, as a JSON list', key: 'messages', ending: 'json', mcp: true, options: [], flags: [],
    write: (doc) => toChatMessages(doc, { flavor: 'slack' }), print: json,
  },
  {
    name: 'discord', writer: '@portable-doc/text toChatMessages', about: 'Discord Markdown chat messages, each under 2000 characters, as a JSON list', key: 'messages', ending: 'json', mcp: true, options: [], flags: [],
    write: (doc) => toChatMessages(doc, { flavor: 'discord' }), print: json,
  },
  {
    // One JSON line per section, each string JSON-escaped, so no word of the doc can end a line or a field.
    name: 'chunks', writer: '@portable-doc/text toChunks', about: 'JSON lines for a search or embedding index, one a section with its heading path, anchor, plain text, words and links', key: 'chunks', ending: 'jsonl', mcp: true, options: [], flags: ['--max-words'],
    write: (doc, o = {}) => toChunks(doc, { maxWords: o.maxWords }),
  },
  {
    // A whole page, written by commands/render.js through slides.js; not in MCP yet.
    name: 'slides', writer: '@portable-doc/cli deck', about: 'one offline HTML page, a slide per top-level section, keys to move and a slide per printed page', key: 'html', ending: 'html', mcp: false, options: [], flags: ['--heading-level'], write: null,
  },
  {
    // The slides cut as a PowerPoint file; not in MCP yet. With no base folder nothing is read: a local image is its alt text.
    name: 'pptx', writer: '@portable-doc/cli toPptx', about: 'a PowerPoint deck, a slide per top-level section as slides cuts them, for PowerPoint and Keynote', key: 'pptx', ending: 'pptx', binary: true, mcp: false, options: [], flags: [],
    write: (doc, o = {}) => toPptx(doc, o.base === undefined ? { files: false } : { base: o.base }),
  },
];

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
