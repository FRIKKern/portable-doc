// SPDX-License-Identifier: Apache-2.0
// render --format muse: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toMuse } from '../muse.js';

// Reached through this file, @portable-doc/text/writers/muse, not the package root.
export { toMuse };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'muse', writer: '@portable-doc/text toMuse', about: 'Emacs Muse text, directives and all, for Amusewiki to publish as a book', key: 'muse', ending: 'muse', mcp: true, options: [], flags: [],
    write: (doc) => toMuse(doc),
  },
  registry: [
    // Muse: its <verbatim> runs hold no letter, so they part markup, never words. The text without its
    // directives, whose names are no words of the doc's, as Zim's row writes its body.
    { order: 209, name: 'Muse', package: '@portable-doc/text', export: 'toMuse', writes: 'muse', write: (blocks) => ({ output: toMuse(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a Muse reader yet, it is unread and packages/text/muse-writer.test.mjs pins the form.
const PINNED = (what) => `no Muse reader here yet: packages/text/muse-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Muse: {
    anchors: { noAnchors: 'Muse text written here has no anchor for a heading: a #link to a section of the doc is its words alone' },
    'block-ids': { noAnchors: 'Muse text written here has no anchor for a block: a #link is its words alone' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (<src lang="x"> with a language, <example> without)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its <src> block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in <src> or <example>, or as its plain text') },
    embeds: { unread: PINNED('links ([[address][words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which Muse has none of: a displayed equation's TeX in <example>, an inline one's in =code=") },
    escape: { unread: PINNED('escapes (each run of markup characters in <verbatim>, a typed [1] note marker kept)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as [1] lines at the end)') },
    images: { unread: PINNED('images ([[src][alt]], the address with spaces, brackets and quotes encoded)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[address][words]], brackets as parentheses, with no title") },
    lists: { unread: PINNED('lists (- and 1. nested by indent, ☐ and ☒ boxes, term :: definition for bold terms; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (* ** _ =code= and <del> <sup> <sub>)') },
    meta: { unread: PINNED('directives (#title, #author, #date and #lang); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (<quote> blocks, the source on the last line)') },
    spans: { unread: 'a Muse table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^ +\d+\. /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in <src> or <example>)') },
    title: { unread: PINNED('title (the #title directive); the registry writes the body alone, and #lang is written only from meta.lang') },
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
