// SPDX-License-Identifier: Apache-2.0
// render --format vimwiki: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toVimwiki } from '../vimwiki.js';

// Reached through this file, @portable-doc/text/writers/vimwiki, not the package root.
export { toVimwiki };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'vimwiki', writer: '@portable-doc/text toVimwiki', about: 'a VimWiki page, %title and tags and all, to browse and edit inside Vim', key: 'vimwiki', ending: 'wiki', mcp: true, options: [], flags: [],
    write: (doc) => toVimwiki(doc),
  },
  registry: [
    // VimWiki: its ` ` and {{{ }}} verbatim runs part markup, never words. The page without its
    // %title and tag lines, as TiddlyWiki's row writes its body.
    { order: 209, name: 'VimWiki', package: '@portable-doc/text', export: 'toVimwiki', writes: 'vimwiki', write: (blocks) => ({ output: toVimwiki(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a VimWiki reader yet, it is unread and packages/text/vimwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no VimWiki reader here yet: packages/text/vimwiki-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  VimWiki: {
    anchors: { noAnchors: "VimWiki finds a section by its heading's words itself: its markup has no anchor for a heading" },
    'block-ids': { noAnchors: 'VimWiki markup has no anchor for a block: a link names a page, or a heading by its words' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{{lang }}} blocks, a line VimWiki would read as the closer led by a zero-width space)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its {{{ }}} block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a {{{ }}} block or as its plain text') },
    embeds: { unread: PINNED('links ([[https://…|words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which VimWiki's markup has none of: a displayed equation's TeX in a {{{ }}} block, an inline one's in ` `") },
    escape: { unread: PINNED('escapes (each run VimWiki would read as markup in ` ` or {{{ }}}, which show it as written)') },
    expandables: { marks: { mark: /^\*(.+)\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a 1. list at the end)') },
    images: { unread: PINNED('images ({{src|alt}}, the address with spaces, | and brackets encoded)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows on the next line or after the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[address|words]], with no title") },
    lists: { unread: PINNED('lists (- and 1. nested by two spaces, [ ] and [X] boxes, term:: definition for bold terms; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (* _ ~~ ^ ,, and `code`; VimWiki has no underline)') },
    meta: { unread: PINNED('header (%title, %date from meta.date and a :tag: line); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (lines four spaces in, the source after a — on the last)') },
    spans: { unread: 'a VimWiki table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^ *\d+\. /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in {{{ }}})') },
    title: { unread: PINNED("title (the %title line); the registry writes the body alone, and VimWiki has no place for a language") },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
