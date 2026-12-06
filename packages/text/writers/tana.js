// SPDX-License-Identifier: Apache-2.0
// render --format tana: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toTana } from '../tana.js';

// Reached through this file, @portable-doc/text/writers/tana, not the package root.
export { toTana };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'tana', writer: '@portable-doc/text toTana', about: 'Tana Paste, to paste into Tana as a tree of nodes', key: 'tana', ending: 'txt', mcp: true, options: [], flags: [],
    write: (doc) => toTana(doc),
  },
  registry: [
    // Tana Paste: its bullets, marks and fields part markup, never words. The blocks without the
    // %%tana%% line and the root node of the title and tags, as TiddlyWiki's row writes its body.
    { order: 209, name: 'Tana Paste', package: '@portable-doc/text', export: 'toTana', writes: 'tana', write: (blocks) => ({ output: toTana(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a Tana Paste reader yet, it is unread and packages/text/tana-writer.test.mjs pins the form.
const PINNED = (what) => `no Tana Paste reader here yet: packages/text/tana-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'Tana Paste': {
    anchors: { noAnchors: 'Tana Paste has no anchor for a heading: a [[reference]] names a node, and a #link is its words alone' },
    'block-ids': { noAnchors: 'Tana Paste has no anchor for a block: a [[reference]] names a node by its words' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (a node holding a ``` fence with the language, a line of only ``` one space in)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its ``` fence node') },
    diagrams: { unread: PINNED('code, where a diagram is written as its plain text, a node a line') },
    embeds: { unread: PINNED('links ([words](https://…) for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which Tana Paste has no form for: a displayed equation's TeX in a ``` fence, an inline one's in ` `") },
    escape: { unread: PINNED('escapes (a backslash before each character Tana Paste reads as markup)') },
    expandables: { marks: { mark: /^[ \t]*- \*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as numbered nodes at the end)') },
    images: { unread: PINNED('images (![alt](src), the caption a child node)') },
    'item-blocks': { unread: PINNED('lists, where an item is a node and a block under it its child') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [words](url), with no title") },
    lists: { unread: PINNED('lists (a node an item nested by indent, [ ] and [x] boxes, term:: definition fields for bold terms; no numbers)') },
    marks: { unread: PINNED('marks (** __ ~~ ^^ and `code`; underline, superscript and subscript as plain text)') },
    meta: { unread: PINNED('root node (the title and meta.tags as #tags); the registry writes the blocks alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the paste; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (a node opening with Quote in bold, the source a child node)') },
    spans: { unread: 'a Tana Paste table written here has no merged cells: a table with spans is written in the plain-text form, a node a line' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text, a node a line') },
    steps: { form: /^[ \t]*- \d+\. /m },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block a ``` fence node under it)') },
    title: { unread: PINNED("root node (the title); the registry writes the blocks alone, and Tana Paste has no place for a language") },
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
