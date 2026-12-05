// SPDX-License-Identifier: Apache-2.0
// render --format tid: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toTid } from '../tid.js';

// Reached through this file, @portable-doc/text/writers/tid, not the package root.
export { toTid };

export const writer = {
  order: 228,
  format: {
    // Not a playground tab yet.
    name: 'tid', writer: '@portable-doc/text toTid', about: 'a TiddlyWiki .tid tiddler, header and all, to drag into a wiki', key: 'tid', ending: 'tid', mcp: true, options: [], flags: [],
    write: (doc) => toTid(doc),
  },
  registry: [
    // TiddlyWiki: its entities part markup, never words. The tiddler without its header, whose
    // text/vnd.tiddlywiki is no word of the doc's, as Zim's row writes its body.
    { order: 208, name: 'TiddlyWiki', package: '@portable-doc/text', export: 'toTid', writes: 'tid', write: (blocks) => ({ output: toTid(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a TiddlyWiki reader yet, it is unread and packages/text/tid-writer.test.mjs pins the form.
const PINNED = (what) => `no TiddlyWiki reader here yet: packages/text/tid-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  TiddlyWiki: {
    anchors: { noAnchors: "TiddlyWiki has no anchor for a heading: a link names a tiddler, and a #link is its words alone" },
    'block-ids': { noAnchors: 'TiddlyWiki wikitext has no anchor for a block: a link names a tiddler' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (``` fences with the language, a line of only ``` one space in)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its ``` fence') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a ``` fence or as its plain text') },
    embeds: { unread: PINNED('links ([[words|https://…]] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which TiddlyWiki's core has none of: a displayed equation's TeX in a ``` fence, an inline one's in ` `") },
    escape: { unread: PINNED('escapes (a numeric entity for each character TiddlyWiki would read as markup, a ~ before a WikiWord)') },
    expandables: { marks: { mark: /^''(.+)''$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a # list at the end)') },
    images: { unread: PINNED('images ([img[alt|src]], the address with spaces, | and brackets encoded)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[words|target]], with no title") },
    lists: { unread: PINNED('lists (* and # nested by repeat, ☐ and ☒ boxes, ; and : for bold terms; a start other than 1 is not kept)') },
    marks: { unread: PINNED("marks ('' // __ ~~ ^^ ,, and `code`)") },
    meta: { unread: PINNED('header (title, tags, created from meta.date and modified from meta.updated); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the tiddler; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (<<< blocks, the source on the closing line)') },
    spans: { unread: 'a TiddlyWiki table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^#+ /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in a ``` fence)') },
    title: { unread: PINNED("title (the header's title: field); the registry writes the body alone, and TiddlyWiki has no place for a language") },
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
