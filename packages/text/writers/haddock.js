// SPDX-License-Identifier: Apache-2.0
// render --format haddock: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toHaddock } from '../haddock.js';

// Reached through this file, @portable-doc/text/writers/haddock, not the package root.
export { toHaddock };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'haddock', writer: '@portable-doc/text toHaddock', about: 'Haddock markup, the doc comments Hackage shows for a Haskell package', key: 'haddock', ending: 'haddock', mcp: true, options: [], flags: [],
    write: (doc) => toHaddock(doc),
  },
  registry: [
    // Haddock: its \ escapes part markup, never words.
    { order: 209, name: 'Haddock', package: '@portable-doc/text', export: 'toHaddock', writes: 'haddock', write: (blocks) => ({ output: toHaddock(blocks) }) },
  ],
};

// Where no writers-keep test has a Haddock reader yet, it is unread and packages/text/haddock-writer.test.mjs pins the form.
const PINNED = (what) => `no Haddock reader here yet: packages/text/haddock-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Haddock: {
    anchors: { noAnchors: 'no Haddock anchor reader here yet: a heading gets #id# only when it has its own id, and a #link is words then "#id"; packages/text/haddock-writer.test.mjs pins both' },
    'block-ids': { noAnchors: 'no Haddock anchor reader here yet: a block with an id gets #id# on the line before it; packages/text/haddock-writer.test.mjs pins it' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (> bird tracks, each line as written; Haddock code has no language, so it is dropped)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in __strong__ over its > bird tracks') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in > bird tracks or as its plain text') },
    embeds: { unread: PINNED('links (<https://… words> for a safe address, the words only for another)') },
    equations: { unread: PINNED('math (\\( \\) inline, \\[ \\] displayed)') },
    escape: { unread: PINNED('escapes (a \\ before each character Haddock would read as markup, and before a mark opening a line)') },
    expandables: { marks: { mark: /^__(.+)__$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a (1) list at the end)') },
    images: { unread: PINNED('images (<<src alt>>, the address with spaces and < > encoded)') },
    'item-blocks': { unread: PINNED('lists, where an item\'s other blocks follow it four spaces in') },
    'link-words': { unread: PINNED("links: a link's words are shown inside <address words>, with no title") },
    lists: { unread: PINNED('lists (* and (1) items and [term]: definitions, nested four spaces in, ☐ and ☒ boxes)') },
    marks: { unread: PINNED('marks (/emphasis/, __strong__ and @code@; Haddock has no underline, strike, sup or sub)') },
    meta: { noPlace: "a package's cabal file and module header hold who wrote it and when; Haddock markup has no header" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words as a paragraph four spaces in, the source after a dash)') },
    spans: { unread: 'a Haddock grid table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\(\d+\) /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in __strong__, each code block in > bird tracks)') },
    title: { unread: PINNED('title (a __strong__ lead line, unless the first heading says it); Haddock has no place for a language') },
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
