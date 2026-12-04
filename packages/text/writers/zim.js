// SPDX-License-Identifier: Apache-2.0
// render --format zim: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toZim } from '../zim.js';

// Reached through this file, @portable-doc/text/writers/zim, not the package root.
export { toZim };

export const writer = {
  order: 179,
  format: {
    // Not a playground tab yet.
    name: 'zim', writer: '@portable-doc/text toZim', about: 'a Zim desktop wiki page, header and all, to open and edit in a Zim notebook', key: 'zim', ending: 'txt', mcp: true, options: [], flags: [],
    write: (doc) => toZim(doc),
  },
  registry: [
    // Zim: its word joiners and ''verbatim'' runs part markup, never words. The page's text without its
    // header, whose words (text/x-zim-wiki) are the file's, not the doc's; render writes it whole.
    { order: 159, name: 'Zim', package: '@portable-doc/text', export: 'toZim', writes: 'zim', write: (blocks) => ({ output: toZim(blocks, { header: false }) }) },
  ],
};

// Where no writers-keep test has a Zim reader yet, it is unread and packages/text/zim.test.mjs pins the form.
const PINNED = (what) => `no Zim reader here yet: packages/text/zim.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Zim: {
    anchors: { noAnchors: "Zim finds a section by its heading's words: its markup has no anchor for a heading" },
    'block-ids': { noAnchors: 'Zim markup has no anchor for a block: only a heading is found, by its words' },
    callouts: { shows: 'label' },
    code: { unread: PINNED("code (''' … ''', {{{code: lang=\"x\" … }}} for a language or a source holding a ''' line)") },
    'code-tabs': { unread: PINNED("code tabs (each label in bold over its ''' block)") },
    diagrams: { unread: PINNED("code, where a diagram is written as its source in a ''' block or as its plain text") },
    embeds: { unread: PINNED('links ([[https://…|words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which Zim has none of: a displayed equation's TeX in a ''' block, an inline one's in ''verbatim''") },
    escape: { unread: PINNED("escapes (a word joiner in ** // __ ~~ '', ''verbatim'' round [[ {{ ^{ _{ and @tags), read back by fromZim") },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (the markers as typed, the notes as a numbered list at the end)') },
    images: { unread: PINNED('images ({{./src?width=N}}: a relative path led by ./, the alt not written)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown as written inside [[ ]], with no title") },
    lists: { unread: PINNED('lists (* and 1. nested by tab, [ ] and [*] boxes; a start other than 1 is not kept)') },
    marks: { unread: PINNED("marks (** // __ ~~ ^{} _{} and ''code''; Zim has no underline)") },
    meta: { unread: PINNED("header (Creation-Date from meta.date; a Zim page's header has no place for an author or a description)") },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (each line a tab in, the source after a — on the last)') },
    spans: { unread: "a Zim table has no merged cells: a table with spans is written in the plain-text form, as a paragraph" },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\t*\d+\. /m,
    },
    terminal: { unread: PINNED("terminal blocks (the title in bold, each code block in ''' … ''')") },
    title: { unread: PINNED("title (the page's level 1 heading, ====== title ======); a Zim page has no place for a language") },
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
        ['href', "an address in a heading: a Zim heading holds no link, so a link in one is its words"],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
