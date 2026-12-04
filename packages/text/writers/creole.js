// SPDX-License-Identifier: Apache-2.0
// render --format creole: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toCreole } from '../creole.js';

// Reached through this file, @portable-doc/text/writers/creole, not the package root.
export { toCreole };

export const writer = {
  order: 178,
  format: {
    // Not a playground tab yet.
    name: 'creole', writer: '@portable-doc/text toCreole', about: 'WikiCreole 1.0, the common markup many wikis take', key: 'creole', ending: 'creole', mcp: true, options: [], flags: [],
    write: (doc) => toCreole(doc),
  },
  registry: [
    // WikiCreole 1.0: its ~ escapes part markup, never words.
    { order: 158, name: 'Creole', package: '@portable-doc/text', export: 'toCreole', writes: 'creole', write: (blocks) => ({ output: toCreole(blocks) }) },
  ],
};

// Where no writers-keep test has a Creole reader yet, it is unread and packages/text/creole.test.mjs pins the form.
const PINNED = (what) => `no Creole reader here yet: packages/text/creole.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Creole: {
    anchors: { noAnchors: 'WikiCreole 1.0 has no anchors: a heading gets no id, and a #link is its words alone' },
    'block-ids': { noAnchors: 'WikiCreole 1.0 has no anchors: no block can carry an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{{ }}} on lines of their own, a line opening with }}} one space in)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its {{{ }}} block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a {{{ }}} block or as its plain text') },
    embeds: { unread: PINNED('links ([[https://…|words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which Creole has none of: a displayed equation's TeX in a {{{ }}} block, an inline one's in {{{ }}}") },
    escape: { unread: PINNED('escapes (a ~ before each character Creole would read as markup)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a # list at the end)') },
    images: { unread: PINNED('images ({{src|alt}}, the address with spaces and | encoded)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[address|words]], with no title") },
    lists: { unread: PINNED('lists (* and # nested by repeat, ☐ and ☒ boxes; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (** // __ ^^ ,, and {{{code}}}; Creole 1.0 has no strike)') },
    meta: { noPlace: "a wiki page's history holds who wrote it and when; WikiCreole has no header" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words in quotation marks, the source after a dash, as plain text writes them)') },
    spans: { unread: 'a WikiCreole 1.0 table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^#+ /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in {{{ }}})') },
    title: { unread: PINNED('title (a bold lead line, unless the first heading says it); Creole has no place for a language') },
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
