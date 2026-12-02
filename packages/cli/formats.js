// SPDX-License-Identifier: Apache-2.0
// The output formats: one row each, read by `portable-doc render --format` (its check, usage and
// completion) and by the MCP render tool (its enum, check and description), so a writer added
// here is in both with no other edit. formats-table.test.mjs holds every registered writer to a row.
import { toAsciiDoc, toChatMessages, toConfluence, toEmailHtml, toLatex, toMan, toMarkdown, toOrg, toPlainText, toRst, toSlackBlocks, toWikitext } from '@portable-doc/text';
import { toDocx } from './docx.js';
import { toIpynb } from './notebook-export.js';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * Each row: `name` (the --format and MCP format value), `writer` (the package and export it runs), `about` (what it is, for both helps), `key`
 * (the MCP reply's key for it), `binary` (a file: the CLI needs -o, MCP gives it as base64 with its
 * bytes), `mcp` (it may run in the MCP server: it reads no file and fetches nothing), `options` (the
 * MCP render arguments it takes besides doc, format and section), `flags` (the render flags it
 * takes besides --format, --section, -o and --force), `write(doc, o)` (the value under `key`;
 * docx gives { data, notes }; o holds name, manSection, language and base from the CLI) and
 * `print` (that value as the CLI prints it, when it is not the value itself). html, markdown and
 * text are written where their many options are read: commands/render.js and mcp/local.js; slides by
 * commands/render.js through slides.js.
 */
export const FORMATS = [
  {
    name: 'html', writer: '@portable-doc/react renderPortableDocument', about: "the reader's HTML", key: 'html', mcp: true, options: ['standalone'],
    flags: ['--standalone', '--template', '--social', '--base-url', '--heading-ids', '--wikilinks'],
    write: null, print: (html) => `<div class="bp-paper-surface">${html}</div>\n`,
  },
  {
    name: 'markdown', writer: '@portable-doc/text toMarkdown', about: 'Markdown', key: 'markdown', mcp: true, options: ['mode', 'links', 'heading_offset', 'omit_types', 'callouts'],
    flags: ['--links', '--images', '--front-matter', '--callouts', '--flavor', '--round-trip', '--wikilinks'], write: (doc) => toMarkdown(doc),
  },
  { name: 'text', writer: '@portable-doc/text toPlainText', about: 'plain text', key: 'text', mcp: true, options: ['width', 'links', 'omit_types'], flags: ['--width', '--links', '--images'], write: (doc) => toPlainText(doc) },
  { name: 'email', writer: '@portable-doc/text toEmailHtml', about: 'an email body, HTML styled inline for mail apps', key: 'html', mcp: true, options: [], flags: [], write: (doc) => toEmailHtml(doc) },
  {
    name: 'latex', writer: '@portable-doc/text toLatex', about: 'a LaTeX article; build one you did not write with pdflatex -no-shell-escape, openin_any=p and openout_any=p, in an empty folder, never lualatex',
    key: 'latex', mcp: true, options: ['omit_types', 'body'], flags: [], write: (doc) => toLatex(doc),
  },
  { name: 'confluence', writer: '@portable-doc/text toConfluence', about: 'Confluence storage format', key: 'confluence', mcp: true, options: ['omit_types'], flags: [], write: (doc) => toConfluence(doc) },
  { name: 'man', writer: '@portable-doc/text toMan', about: 'a roff man page', key: 'man', mcp: true, options: [], flags: ['--man-section', '--name'], write: (doc, o = {}) => toMan(doc, { name: o.name, section: o.manSection }) },
  { name: 'wikitext', writer: '@portable-doc/text toWikitext', about: 'MediaWiki markup', key: 'wikitext', mcp: true, options: [], flags: [], write: (doc) => toWikitext(doc) },
  { name: 'rst', writer: '@portable-doc/text toRst', about: 'reStructuredText for Sphinx', key: 'rst', mcp: true, options: [], flags: [], write: (doc) => toRst(doc) },
  { name: 'org', writer: '@portable-doc/text toOrg', about: 'an Emacs Org file', key: 'org', mcp: true, options: [], flags: [], write: (doc) => toOrg(doc) },
  { name: 'asciidoc', writer: '@portable-doc/text toAsciiDoc', about: 'AsciiDoc for Asciidoctor and Antora', key: 'asciidoc', mcp: true, options: [], flags: [], write: (doc) => toAsciiDoc(doc) },
  {
    // With no base folder nothing is read: a local image is its alt text, named in notes.
    name: 'docx', writer: '@portable-doc/cli toDocx', about: 'a Word file', key: 'docx', binary: true, mcp: true, options: ['omit_types'], flags: [],
    write: (doc, o = {}) => toDocx(doc, o.base === undefined ? { files: false } : { base: o.base }),
  },
  { name: 'ipynb', writer: '@portable-doc/cli toIpynb', about: 'a Jupyter notebook', key: 'ipynb', mcp: true, options: [], flags: ['--language'], write: (doc, o = {}) => toIpynb(doc, { language: o.language }) },
  {
    name: 'slack-blocks', writer: '@portable-doc/text toSlackBlocks', about: 'Slack Block Kit messages as JSON, for a bot to send; nothing is sent', key: 'slack_blocks', mcp: true, options: [], flags: [],
    write: (doc) => toSlackBlocks(doc), print: json,
  },
  {
    name: 'slack', writer: '@portable-doc/text toChatMessages', about: 'Slack mrkdwn chat messages, each under 4000 characters, as a JSON list', key: 'messages', mcp: true, options: [], flags: [],
    write: (doc) => toChatMessages(doc, { flavor: 'slack' }), print: json,
  },
  {
    name: 'discord', writer: '@portable-doc/text toChatMessages', about: 'Discord Markdown chat messages, each under 2000 characters, as a JSON list', key: 'messages', mcp: true, options: [], flags: [],
    write: (doc) => toChatMessages(doc, { flavor: 'discord' }), print: json,
  },
  {
    // A whole page, written by commands/render.js through slides.js; not in MCP yet.
    name: 'slides', writer: '@portable-doc/cli deck', about: 'one offline HTML page, a slide per top-level section, keys to move and a slide per printed page', key: 'html', mcp: false, options: [], flags: ['--heading-level'], write: null,
  },
];

/** The row named `name`, or undefined. */
export const formatRow = (name) => FORMATS.find((row) => row.name === name);

/** The names, in the table's order; with mcp, only those the MCP server may run. */
export const formatNames = ({ mcp = false } = {}) => FORMATS.filter((row) => !mcp || row.mcp).map((row) => row.name);

/** words as "a, b or c". */
export const orList = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`);
