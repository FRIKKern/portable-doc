// SPDX-License-Identifier: Apache-2.0
// render --format xwiki: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toXWiki } from '../xwiki.js';

// Reached through this file, @portable-doc/text/writers/xwiki, not the package root.
export { toXWiki };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'xwiki', writer: '@portable-doc/text toXWiki', about: 'XWiki 2.1 syntax, to paste or import into a page of an XWiki space', key: 'xwiki', ending: 'xwiki', mcp: true, options: [], flags: [],
    write: (doc) => toXWiki(doc),
  },
  registry: [
    // XWiki 2.1: its ~ escapes part markup, never words; {{ in doc text never opens a macro.
    { order: 209, name: 'XWiki', package: '@portable-doc/text', export: 'toXWiki', writes: 'xwiki', write: (blocks) => ({ output: toXWiki(blocks) }) },
  ],
};

// Where no writers-keep test has an XWiki reader yet, it is unread and packages/text/xwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no XWiki reader here yet: packages/text/xwiki-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  XWiki: {
    anchors: { noAnchors: "XWiki gives each heading an id of its own (H and its words): a #link is written as [[words>>||anchor=\"id\"]] with the doc's id, which no heading carries" },
    'block-ids': { noAnchors: 'XWiki 2.1 as written here sets no id on a block: a link names a page or an XWiki heading id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{code language="x"}} … {{/code}}; source holding {{/ is written as escaped text)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its {{code}} block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a {{code}} block or as its plain text') },
    embeds: { unread: PINNED('links ([[words>>https://…]] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, written here with no macro: a displayed equation's TeX in a {{code}} block, an inline one's in ## ##") },
    escape: { unread: PINNED('escapes (a ~ before each character XWiki would read as markup, so {{ never opens a macro)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a 1. list at the end)') },
    images: { unread: PINNED('images ([[image:src||alt="alt"]], the address with spaces, | and brackets encoded)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[words>>target]], with no title") },
    lists: { unread: PINNED('lists (* and 1. nested by repeat, ☐ and ☒ boxes, ; and : for bold terms; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (** // __ -- ^^ ,, and ##code##)') },
    meta: { noPlace: "an XWiki page's history holds who wrote it and when; its syntax has no header" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> before each line, the source on the last after a dash)') },
    spans: { unread: 'an XWiki 2.1 table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^1+\. /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in {{code}})') },
    title: { unread: PINNED('title (a bold lead line, unless the first heading says it; the page title is set in XWiki); XWiki syntax has no place for a language') },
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
