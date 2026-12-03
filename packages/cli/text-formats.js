// SPDX-License-Identifier: Apache-2.0
// The output formats @portable-doc/text writes as one text file, rows of formats.js's table kept
// here because they read no file and import nothing of Node: the playground bundles this file for
// its text tabs, Copy and Download, so a row added here is a tab there with no other edit.
import { toAsciiDoc, toConfluence, toEmailHtml, toLatex, toMan, toMarkdown, toOrg, toPlainText, toRst, toWikitext } from '@portable-doc/text';

/**
 * Rows as formats.js describes them, each with `label` (its playground tab) and `file`
 * ([extension, media type], what a download of it is saved as).
 */
export const TEXT_FORMATS = [
  {
    name: 'markdown', writer: '@portable-doc/text toMarkdown', about: 'Markdown', key: 'markdown', mcp: true, options: ['mode', 'links', 'heading_offset', 'omit_types', 'callouts'],
    flags: ['--links', '--images', '--front-matter', '--callouts', '--flavor', '--round-trip', '--wikilinks'], write: (doc) => toMarkdown(doc),
    label: 'Markdown', file: ['md', 'text/markdown;charset=utf-8'],
  },
  {
    name: 'text', writer: '@portable-doc/text toPlainText', about: 'plain text', key: 'text', mcp: true, options: ['width', 'links', 'omit_types'], flags: ['--width', '--links', '--images'], write: (doc) => toPlainText(doc),
    label: 'Text', file: ['txt', 'text/plain;charset=utf-8'],
  },
  {
    name: 'email', writer: '@portable-doc/text toEmailHtml', about: 'an email body, HTML styled inline for mail apps', key: 'html', mcp: true, options: [], flags: [], write: (doc) => toEmailHtml(doc),
    label: 'Email', file: ['html', 'text/html;charset=utf-8'],
  },
  {
    name: 'latex', writer: '@portable-doc/text toLatex', about: 'a LaTeX article; build one you did not write with pdflatex -no-shell-escape, openin_any=p and openout_any=p, in an empty folder, never lualatex',
    key: 'latex', mcp: true, options: ['omit_types', 'body'], flags: [], write: (doc, o) => toLatex(doc, o?.bibliography ? { bibliography: o.bibliography } : undefined),
    label: 'LaTeX', file: ['tex', 'application/x-tex;charset=utf-8'],
  },
  {
    name: 'confluence', writer: '@portable-doc/text toConfluence', about: 'Confluence storage format', key: 'confluence', mcp: true, options: ['omit_types'], flags: [], write: (doc) => toConfluence(doc),
    label: 'Confluence', file: ['xml', 'application/xml;charset=utf-8'],
  },
  {
    name: 'man', writer: '@portable-doc/text toMan', about: 'a roff man page', key: 'man', mcp: true, options: [], flags: ['--man-section', '--name'], write: (doc, o = {}) => toMan(doc, { name: o.name, section: o.manSection }),
    label: 'Man page', file: ['1', 'text/troff;charset=utf-8'],
  },
  {
    name: 'wikitext', writer: '@portable-doc/text toWikitext', about: 'MediaWiki markup', key: 'wikitext', mcp: true, options: [], flags: [], write: (doc) => toWikitext(doc),
    label: 'Wikitext', file: ['wiki', 'text/x-wiki;charset=utf-8'],
  },
  {
    name: 'rst', writer: '@portable-doc/text toRst', about: 'reStructuredText for Sphinx', key: 'rst', mcp: true, options: [], flags: [], write: (doc) => toRst(doc),
    label: 'reStructuredText', file: ['rst', 'text/x-rst;charset=utf-8'],
  },
  {
    name: 'org', writer: '@portable-doc/text toOrg', about: 'an Emacs Org file', key: 'org', mcp: true, options: [], flags: [], write: (doc) => toOrg(doc),
    label: 'Org', file: ['org', 'text/org;charset=utf-8'],
  },
  {
    name: 'asciidoc', writer: '@portable-doc/text toAsciiDoc', about: 'AsciiDoc for Asciidoctor and Antora', key: 'asciidoc', mcp: true, options: [], flags: [], write: (doc) => toAsciiDoc(doc),
    label: 'AsciiDoc', file: ['adoc', 'text/asciidoc;charset=utf-8'],
  },
];
