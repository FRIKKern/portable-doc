// SPDX-License-Identifier: Apache-2.0
// render --format rdoc: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toRdoc } from '../rdoc.js';

// Reached through this file, @portable-doc/text/writers/rdoc, not the package root.
export { toRdoc };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'rdoc', writer: '@portable-doc/text toRdoc', about: "RDoc markup, for a Ruby gem's README.rdoc", key: 'rdoc', ending: 'rdoc', mcp: true, options: [], flags: [],
    write: (doc) => toRdoc(doc),
  },
  registry: [
    // RDoc: a backslash before each markup character of doc text parts no word.
    { order: 209, name: 'RDoc', package: '@portable-doc/text', export: 'toRdoc', writes: 'rdoc', write: (blocks) => ({ output: toRdoc(blocks) }) },
  ],
};

// Where no writers-keep test has an RDoc reader yet, it is unread and packages/text/rdoc-writer.test.mjs pins the form.
const PINNED = (what) => `no RDoc reader here yet: packages/text/rdoc-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  RDoc: {
    anchors: { noAnchors: 'this writer writes no rdoc-label yet: a heading gets no id, and a #link is its words alone' },
    'block-ids': { noAnchors: 'this writer writes no rdoc-label yet: a block id is left out, so nothing can link to a block' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (verbatim, each line two spaces in; RDoc has no place for the language)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its verbatim lines') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in verbatim lines or as its plain text') },
    embeds: { unread: PINNED('links ({words}[https://…] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which RDoc has none of: a displayed equation's TeX in verbatim lines, an inline one's in +tt+") },
    escape: { unread: PINNED('escapes (a backslash before \\ * + { } [ ] <, an _ not inside a word and an = that opens a line)') },
    // The summary a bold line, *word* or <b>words</b>, indented to its item's words in a list.
    expandables: { marks: { mark: /^[ \t]*(?:<b>|\*(?=[^\s*]))(.+?)(?:<\/b>|\*)$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a numbered list where the footnote block stands)') },
    images: { unread: PINNED('images (the address on a line of its own, the alt text and caption under it)') },
    'item-blocks': { unread: PINNED("lists, where a block under an item is indented to its words") },
    'link-words': { unread: PINNED("links: a link's words are shown inside {words}[address], with no title") },
    lists: { unread: PINNED('lists (* and 1. items nested by indent, ☐ and ☒ boxes, [term] for bold terms)') },
    marks: { unread: PINNED('marks (*b* _i_ +c+ on one word, <b> <em> <tt> round a run; no strike, underline, sup or sub)') },
    meta: { noPlace: "a gem's gemspec holds its authors, date and summary; a README.rdoc has no header" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (>>> then the words indented, the source after a dash)') },
    spans: { unread: 'this writer writes a table as plain text\'s grid in verbatim lines: a table with spans is written in the plain-text form' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text in paragraphs') },
    // Steps are plain text's numbered lines, which RDoc reads as a numbered list.
    steps: { form: null },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in verbatim lines)') },
    title: { unread: PINNED('title (a = heading, unless the first heading says it); RDoc has no place for a language') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, which RDoc's verbatim lines have no place for; the schema types it as a plain string, so the test cannot tell its kind"],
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
