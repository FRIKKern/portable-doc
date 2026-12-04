// SPDX-License-Identifier: Apache-2.0
// render --format dokuwiki: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toDokuWiki } from '../dokuwiki.js';

// Reached through this file, @portable-doc/text/writers/dokuwiki, not the package root.
export { toDokuWiki };

export const writer = {
  order: 175,
  format: {
    // Not a playground tab yet.
    name: 'dokuwiki', writer: '@portable-doc/text toDokuWiki', about: 'DokuWiki markup, the text of a DokuWiki page', key: 'dokuwiki', ending: 'txt', mcp: true, options: [], flags: [],
    write: (doc) => toDokuWiki(doc),
  },
  registry: [
    // DokuWiki: its %% %% runs part markup, never words.
    { order: 155, name: 'DokuWiki', package: '@portable-doc/text', export: 'toDokuWiki', writes: 'dokuwiki', write: (blocks) => ({ output: toDokuWiki(blocks) }) },
  ],
};

// Where no writers-keep test has a DokuWiki reader yet, it is unread and packages/text/dokuwiki.test.mjs pins the form.
const PINNED = (what) => `no DokuWiki reader here yet: packages/text/dokuwiki.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  DokuWiki: {
    anchors: { noAnchors: "DokuWiki names each section from its heading's words itself: its markup has no anchor for a heading" },
    'block-ids': { noAnchors: 'DokuWiki markup has no anchor for a block: only a heading gets a section id, from its words' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (<code lang>, <file> when the source holds </code>, the source as written)') },
    'code-tabs': { unread: PINNED('code tabs (each label in bold over its <code lang>)') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a <code> block or as its plain text') },
    embeds: { unread: PINNED('links ([[https://…|words]] for a web address, the words only for another)') },
    equations: { unread: PINNED("math, which DokuWiki has none of: a displayed equation's TeX in <code>, an inline one's in ''%%TeX%%''") },
    escape: { unread: PINNED('escapes (%% %% round markup, <nowiki> round a %%), read back by fromDokuWiki') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (each note as ((note)) at its marker, a note no marker names as a numbered line)') },
    images: { unread: PINNED('images ({{img:a.png?200|alt}}: a relative path as a media id, so the address is not written as given)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown as written inside [[ ]], with no title") },
    lists: { unread: PINNED('lists (* and - by two spaces a level, ☐ and ☑ boxes; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (** // __ <del> and \'\'%%code%%\'\')') },
    meta: { noPlace: "a DokuWiki page's history holds who wrote it and when; its markup has no header" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> lines, the source after a — on the last)') },
    spans: { unread: 'DokuWiki can merge cells (::: and an empty cell), but this writer writes a table with spans in the plain-text form, as a paragraph, for now' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^ {2,}- /m,
    },
    terminal: { unread: PINNED("terminal blocks (the title in bold, each code block as <file lang>)") },
    title: { unread: PINNED("title (the page's level 1 heading, ====== title ======); DokuWiki has no place for a language") },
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
        ['href', "an address in a heading: DokuWiki shows a heading's words as written, so a link in one is its words"],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
